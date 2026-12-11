import { Router, Request, Response, NextFunction } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { InspectionTask } from '../models/InspectionTask';
import { Drain } from '../models/Drain';
import { Alert } from '../models/Alert';
import { CitizenReport } from '../models/CitizenReport';
import { User } from '../models/User';
import { Notification } from '../models/Notification';
import { requireAuth, requireRoles } from '../middleware/auth';
import { imageUpload, safeUnlinkUploadedFile, validateImageMagicBytes } from '../middleware/upload';
import { TASK_STATUSES, TaskStatus } from '../types/common';
import { sendError, sendSuccess } from '../utils/apiResponse';
import { generateNextSequentialId } from '../utils/idGenerator';
import { recordAudit } from '../services/auditService';
import { emitRealtimeEvent } from '../sockets/socketServer';

const router = Router();

const ALLOWED_TRANSITIONS: Record<TaskStatus, TaskStatus[]> = {
  OPEN: ['ASSIGNED', 'IN_PROGRESS', 'CLOSED'],
  ASSIGNED: ['IN_PROGRESS', 'OPEN', 'CLOSED'],
  IN_PROGRESS: ['FIELD_VERIFIED', 'RESOLVED', 'ASSIGNED'],
  FIELD_VERIFIED: ['RESOLVED', 'IN_PROGRESS', 'CLOSED'],
  RESOLVED: ['CLOSED', 'IN_PROGRESS'],
  CLOSED: ['OPEN'],
};

const createTaskSchema = z.object({
  title: z.string().trim().min(4).max(180),
  description: z.string().trim().min(8).max(1500),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).default('MEDIUM'),
  drainCode: z.string().optional(),
  relatedAlertRef: z.string().optional(),
  relatedReportRef: z.string().optional(),
  assignedOfficerRef: z.string().optional(),
});

router.get(
  '/',
  requireAuth,
  requireRoles('SUPER_ADMIN', 'MUNICIPAL_ADMIN', 'FIELD_OFFICER', 'TECHNICAL_OPERATOR'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const filter: Record<string, unknown> = {};
      const dataMode = typeof req.query.dataMode === 'string' ? req.query.dataMode : 'all';
      const status = typeof req.query.status === 'string' ? req.query.status : undefined;
      const priority = typeof req.query.priority === 'string' ? req.query.priority : undefined;
      const mine = typeof req.query.mine === 'string' ? req.query.mine : undefined;

      if (dataMode === 'production') filter.isDemo = false;
      if (dataMode === 'demo') filter.isDemo = true;
      if (status && status !== 'ALL') filter.status = status;
      if (priority && priority !== 'ALL') filter.priority = priority;
      if (mine === 'true') filter.assignedOfficerRef = req.user!.userId;

      const tasks = await InspectionTask.find(filter)
        .populate('assignedOfficerRef', 'name email role department')
        .populate('createdByRef', 'name role')
        .populate('relatedAlertRef', 'alertId severity title')
        .populate('relatedReportRef', 'reportId title category')
        .sort({ createdAt: -1 })
        .limit(100)
        .lean();

      return sendSuccess(res, tasks);
    } catch (err) {
      return next(err);
    }
  }
);

router.post(
  '/',
  requireAuth,
  requireRoles('SUPER_ADMIN', 'MUNICIPAL_ADMIN', 'FIELD_OFFICER', 'TECHNICAL_OPERATOR'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = createTaskSchema.parse(req.body);
      const cleanDrainCode = parsed.drainCode?.trim().toUpperCase();
      const drain = cleanDrainCode ? await Drain.findOne({ drainId: cleanDrainCode }) : null;
      if (cleanDrainCode && !drain) {
        return sendError(res, `Drain asset ${cleanDrainCode} not found`, 400, 'DRAIN_NOT_FOUND');
      }

      if (parsed.assignedOfficerRef) {
        if (!Types.ObjectId.isValid(parsed.assignedOfficerRef)) {
          return sendError(res, 'Invalid assigned officer ID format', 400, 'INVALID_ID');
        }
        const officer = await User.findById(parsed.assignedOfficerRef).lean();
        if (!officer || !officer.isActive || officer.role === 'CITIZEN') {
          return sendError(res, 'Assigned officer must be an active municipal staff member', 400, 'INVALID_OFFICER');
        }
      }

      if (parsed.relatedAlertRef) {
        if (!Types.ObjectId.isValid(parsed.relatedAlertRef)) {
          return sendError(res, 'Invalid relatedAlertRef ID format', 400, 'INVALID_ID');
        }
        const alertExists = await Alert.exists({ _id: parsed.relatedAlertRef });
        if (!alertExists) {
          return sendError(res, 'Referenced alert not found', 404, 'ALERT_NOT_FOUND');
        }
      }
      if (parsed.relatedReportRef) {
        if (!Types.ObjectId.isValid(parsed.relatedReportRef)) {
          return sendError(res, 'Invalid relatedReportRef ID format', 400, 'INVALID_ID');
        }
        const reportExists = await CitizenReport.exists({ _id: parsed.relatedReportRef });
        if (!reportExists) {
          return sendError(res, 'Referenced citizen report not found', 404, 'REPORT_NOT_FOUND');
        }
      }

      const count = await InspectionTask.countDocuments();
      const taskId = await generateNextSequentialId('TSK', 'inspection_task', count);
      const initialStatus: TaskStatus = parsed.assignedOfficerRef ? 'ASSIGNED' : 'OPEN';

      const task = await InspectionTask.create({
        taskId,
        title: parsed.title,
        description: parsed.description,
        priority: parsed.priority,
        status: initialStatus,
        drainRef: drain?._id,
        drainCode: drain?.drainId || undefined,
        relatedAlertRef: parsed.relatedAlertRef || undefined,
        relatedReportRef: parsed.relatedReportRef || undefined,
        assignedOfficerRef: parsed.assignedOfficerRef || undefined,
        createdByRef: req.user!.userId,
        statusHistory: [
          {
            from: 'CREATED',
            to: initialStatus,
            changedBy: req.user!.userId,
            changedByName: req.user!.name,
            reason: 'Inspection task created',
            timestamp: new Date(),
          },
        ],
        provenance: 'USER_SUBMITTED',
        isDemo: false,
      });

      if (parsed.relatedReportRef) {
        await CitizenReport.findByIdAndUpdate(parsed.relatedReportRef, {
          status: 'TASK_CREATED',
          linkedTaskRef: task._id,
        });
      }

      if (parsed.relatedAlertRef) {
        const alert = await Alert.findById(parsed.relatedAlertRef);
        if (alert && alert.status !== 'RESOLVED') {
          if (parsed.assignedOfficerRef) {
            alert.status = 'ASSIGNED';
            alert.assignedTo = parsed.assignedOfficerRef as any;
          } else if (alert.status === 'OPEN') {
            alert.status = 'ACKNOWLEDGED';
            alert.acknowledgedBy = req.user!.userId as any;
            alert.acknowledgedAt = new Date();
          }
          await alert.save();
          emitRealtimeEvent('alert:updated', alert, alert.drainCode);
        }
      }

      if (parsed.assignedOfficerRef) {
        await Notification.create({
          userRef: parsed.assignedOfficerRef,
          targetRoles: [],
          title: `Task Assigned: ${task.taskId} (${task.priority})`,
          message: task.title.slice(0, 300),
          type: 'TASK',
          severity: task.priority === 'CRITICAL' ? 'CRITICAL' : task.priority === 'HIGH' ? 'HIGH' : 'INFO',
          link: '/officer-workspace',
          isDemo: false,
        });
      }

      await recordAudit({
        action: 'INSPECTION_TASK_CREATED',
        actorId: req.user!.userId,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        targetType: 'INSPECTION_TASK',
        targetId: task.taskId,
        summary: `Created inspection task ${task.taskId} (${task.priority}) for ${task.drainCode || 'general location'}`,
        ipAddress: req.ip,
      });

      const populated = await InspectionTask.findById(task._id)
        .populate('assignedOfficerRef', 'name email role department')
        .populate('createdByRef', 'name role')
        .lean();

      return sendSuccess(res, populated, 'Inspection task created', 201);
    } catch (err) {
      return next(err);
    }
  }
);

const transitionSchema = z.object({
  status: z.enum(TASK_STATUSES),
  reason: z.string().trim().max(400).optional(),
  resolutionRemarks: z.string().trim().max(1000).optional(),
  assignedOfficerRef: z.string().optional(),
});

router.patch(
  '/:id/status',
  requireAuth,
  requireRoles('SUPER_ADMIN', 'MUNICIPAL_ADMIN', 'FIELD_OFFICER', 'TECHNICAL_OPERATOR'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = String(req.params.id);
      if (!Types.ObjectId.isValid(id)) {
        return sendError(res, 'Invalid task identifier format', 400, 'INVALID_ID');
      }

      const parsed = transitionSchema.parse(req.body);
      const task = await InspectionTask.findById(id);
      if (!task) return sendError(res, 'Inspection task not found', 404, 'NOT_FOUND');

      if (parsed.assignedOfficerRef) {
        if (!Types.ObjectId.isValid(parsed.assignedOfficerRef)) {
          return sendError(res, 'Invalid assignedOfficerRef ID format', 400, 'INVALID_ID');
        }
        const officer = await User.findById(parsed.assignedOfficerRef).lean();
        if (!officer || !officer.isActive || officer.role === 'CITIZEN') {
          return sendError(res, 'Assigned officer must be an active municipal staff member', 400, 'INVALID_OFFICER');
        }
      }

      if (task.status !== parsed.status) {
        const allowed = ALLOWED_TRANSITIONS[task.status] || [];
        if (!allowed.includes(parsed.status)) {
          return sendError(
            res,
            `Invalid status transition from ${task.status} to ${parsed.status}. Allowed: ${allowed.join(', ')}`,
            400,
            'INVALID_STATUS_TRANSITION'
          );
        }

        task.statusHistory.push({
          from: task.status,
          to: parsed.status,
          changedBy: req.user!.userId as any,
          changedByName: req.user!.name,
          reason: parsed.reason,
          timestamp: new Date(),
        });
        task.status = parsed.status;
      }

      const prevOfficerId = task.assignedOfficerRef ? String(task.assignedOfficerRef) : null;
      if (parsed.assignedOfficerRef) {
        task.assignedOfficerRef = parsed.assignedOfficerRef as any;
      }
      if (parsed.resolutionRemarks) {
        task.resolutionRemarks = parsed.resolutionRemarks;
      }
      if (parsed.status === 'RESOLVED' || parsed.status === 'CLOSED') {
        task.completedAt = task.completedAt || new Date();
      } else {
        task.completedAt = undefined;
      }

      await task.save();

      if (parsed.assignedOfficerRef && parsed.assignedOfficerRef !== prevOfficerId) {
        await Notification.create({
          userRef: parsed.assignedOfficerRef,
          targetRoles: [],
          title: `Task Reassigned: ${task.taskId}`,
          message: task.title.slice(0, 300),
          type: 'TASK',
          severity: task.priority === 'CRITICAL' ? 'CRITICAL' : task.priority === 'HIGH' ? 'HIGH' : 'INFO',
          link: '/officer-workspace',
          isDemo: task.isDemo,
        });
      }

      if (parsed.assignedOfficerRef) {
        await Notification.create({
          userRef: parsed.assignedOfficerRef,
          targetRoles: [],
          title: `Task Assigned: ${task.taskId} (${task.priority})`,
          message: task.title.slice(0, 300),
          type: 'TASK',
          severity: task.priority === 'CRITICAL' ? 'CRITICAL' : task.priority === 'HIGH' ? 'HIGH' : 'INFO',
          link: '/officer-workspace',
          isDemo: false,
        });
      }

      await recordAudit({
        action: 'INSPECTION_TASK_TRANSITIONED',
        actorId: req.user!.userId,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        targetType: 'INSPECTION_TASK',
        targetId: task.taskId,
        summary: `Task ${task.taskId} updated to ${task.status}`,
        ipAddress: req.ip,
      });

      const populated = await InspectionTask.findById(task._id)
        .populate('assignedOfficerRef', 'name email role department')
        .populate('createdByRef', 'name role')
        .lean();

      return sendSuccess(res, populated, 'Task status updated');
    } catch (err) {
      return next(err);
    }
  }
);

router.post(
  '/:id/notes',
  requireAuth,
  requireRoles('SUPER_ADMIN', 'MUNICIPAL_ADMIN', 'FIELD_OFFICER', 'TECHNICAL_OPERATOR'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = String(req.params.id);
      if (!Types.ObjectId.isValid(id)) {
        return sendError(res, 'Invalid task identifier format', 400, 'INVALID_ID');
      }

      const { note } = z.object({ note: z.string().trim().min(2).max(1000) }).parse(req.body);
      const task = await InspectionTask.findById(id);
      if (!task) return sendError(res, 'Inspection task not found', 404, 'NOT_FOUND');

      task.inspectionNotes.push({
        note,
        authorId: req.user!.userId as any,
        authorName: req.user!.name,
        createdAt: new Date(),
      });
      await task.save();

      return sendSuccess(res, task, 'Field note added', 201);
    } catch (err) {
      return next(err);
    }
  }
);

router.post(
  '/:id/evidence',
  requireAuth,
  requireRoles('SUPER_ADMIN', 'MUNICIPAL_ADMIN', 'FIELD_OFFICER', 'TECHNICAL_OPERATOR'),
  imageUpload.single('photo'),
  validateImageMagicBytes,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = String(req.params.id);
      if (!Types.ObjectId.isValid(id)) {
        safeUnlinkUploadedFile(req.file?.path);
        return sendError(res, 'Invalid task identifier format', 400, 'INVALID_ID');
      }
      if (!req.file) return sendError(res, 'Verification photo file is required', 400, 'PHOTO_REQUIRED');
      const task = await InspectionTask.findById(id);
      if (!task) {
        safeUnlinkUploadedFile(req.file.path);
        return sendError(res, 'Inspection task not found', 404, 'NOT_FOUND');
      }

      task.verificationPhotos.push(`/uploads/${req.file.filename}`);
      await task.save();

      return sendSuccess(res, task, 'Verification photo attached', 201);
    } catch (err) {
      return next(err);
    }
  }
);

export default router;
