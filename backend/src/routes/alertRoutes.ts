import { Router, Request, Response, NextFunction } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { Alert } from '../models/Alert';
import { User } from '../models/User';
import { Notification } from '../models/Notification';
import { requireAuth, requireRoles } from '../middleware/auth';
import { sendError, sendSuccess } from '../utils/apiResponse';
import { recordAudit } from '../services/auditService';
import { emitRealtimeEvent } from '../sockets/socketServer';

const router = Router();

router.get('/', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const filter: Record<string, unknown> = {};
    const dataMode = typeof req.query.dataMode === 'string' ? req.query.dataMode : 'all';
    const severity = typeof req.query.severity === 'string' ? req.query.severity : undefined;
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const source = typeof req.query.source === 'string' ? req.query.source : undefined;
    const drainCode = typeof req.query.drainCode === 'string' ? req.query.drainCode : undefined;

    if (dataMode === 'production') filter.isDemo = false;
    if (dataMode === 'demo') filter.isDemo = true;
    if (severity && severity !== 'ALL') filter.severity = severity;
    if (status && status !== 'ALL') filter.status = status;
    if (source && source !== 'ALL') filter.source = source;
    if (drainCode) filter.drainCode = drainCode.toUpperCase();

    const alerts = await Alert.find(filter)
      .populate('acknowledgedBy', 'name role')
      .populate('assignedTo', 'name role department')
      .populate('resolvedBy', 'name role')
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    return sendSuccess(res, alerts);
  } catch (err) {
    return next(err);
  }
});

router.patch(
  '/:id/acknowledge',
  requireAuth,
  requireRoles('SUPER_ADMIN', 'MUNICIPAL_ADMIN', 'FIELD_OFFICER', 'TECHNICAL_OPERATOR'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = String(req.params.id);
      if (!Types.ObjectId.isValid(id)) {
        return sendError(res, 'Invalid alert identifier format', 400, 'INVALID_ID');
      }
      const alert = await Alert.findById(id);
      if (!alert) return sendError(res, 'Alert not found', 404, 'NOT_FOUND');

      alert.status = 'ACKNOWLEDGED';
      alert.acknowledgedBy = req.user!.userId as any;
      alert.acknowledgedAt = new Date();
      await alert.save();

      emitRealtimeEvent('alert:updated', alert, alert.drainCode, {
        citizenSummary: { drainCode: alert.drainCode, updated: true },
      });
      await recordAudit({
        action: 'ALERT_ACKNOWLEDGED',
        actorId: req.user!.userId,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        targetType: 'ALERT',
        targetId: alert.alertId,
        summary: `Acknowledged alert ${alert.alertId}`,
        ipAddress: req.ip,
      });

      return sendSuccess(res, alert, 'Alert acknowledged');
    } catch (err) {
      return next(err);
    }
  }
);

router.patch(
  '/:id/assign',
  requireAuth,
  requireRoles('SUPER_ADMIN', 'MUNICIPAL_ADMIN'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = String(req.params.id);
      if (!Types.ObjectId.isValid(id)) {
        return sendError(res, 'Invalid alert identifier format', 400, 'INVALID_ID');
      }

      const { assignedTo } = z.object({ assignedTo: z.string().min(1) }).parse(req.body);
      if (!Types.ObjectId.isValid(assignedTo)) {
        return sendError(res, 'Invalid assignee user identifier format', 400, 'INVALID_ID');
      }

      const assignee = await User.findById(assignedTo).lean();
      if (!assignee || !assignee.isActive || assignee.role === 'CITIZEN') {
        return sendError(res, 'Assignee must be an active municipal staff account', 400, 'INVALID_ASSIGNEE');
      }

      const alert = await Alert.findById(id);
      if (!alert) return sendError(res, 'Alert not found', 404, 'NOT_FOUND');

      alert.assignedTo = assignee._id as any;
      alert.status = 'ASSIGNED';
      await alert.save();

      await Notification.create({
        userRef: assignee._id,
        targetRoles: [],
        title: `Alert Assigned: ${alert.alertId}`,
        message: alert.title.slice(0, 300),
        type: 'ALERT',
        severity: alert.severity,
        link: '/alerts',
        isDemo: alert.isDemo,
      });

      emitRealtimeEvent('alert:updated', alert, alert.drainCode, { staffOnly: true });
      await recordAudit({
        action: 'ALERT_ASSIGNED',
        actorId: req.user!.userId,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        targetType: 'ALERT',
        targetId: alert.alertId,
        summary: `Assigned alert ${alert.alertId} to officer ${assignee.email}`,
        ipAddress: req.ip,
      });

      return sendSuccess(res, alert, 'Alert assigned');
    } catch (err) {
      return next(err);
    }
  }
);

router.patch(
  '/:id/resolve',
  requireAuth,
  requireRoles('SUPER_ADMIN', 'MUNICIPAL_ADMIN', 'FIELD_OFFICER', 'TECHNICAL_OPERATOR'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = String(req.params.id);
      if (!Types.ObjectId.isValid(id)) {
        return sendError(res, 'Invalid alert identifier format', 400, 'INVALID_ID');
      }

      const { resolutionNote } = z
        .object({ resolutionNote: z.string().trim().min(3).max(500).optional() })
        .parse(req.body || {});
      const alert = await Alert.findById(id);
      if (!alert) return sendError(res, 'Alert not found', 404, 'NOT_FOUND');

      alert.status = 'RESOLVED';
      alert.resolvedBy = req.user!.userId as any;
      alert.resolvedAt = new Date();
      alert.resolutionNote = resolutionNote || 'Resolved by authorised operator';
      await alert.save();

      emitRealtimeEvent('alert:updated', alert, alert.drainCode, {
        citizenSummary: { drainCode: alert.drainCode, updated: true },
      });
      await recordAudit({
        action: 'ALERT_RESOLVED',
        actorId: req.user!.userId,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        targetType: 'ALERT',
        targetId: alert.alertId,
        summary: `Resolved alert ${alert.alertId}`,
        ipAddress: req.ip,
      });

      return sendSuccess(res, alert, 'Alert resolved');
    } catch (err) {
      return next(err);
    }
  }
);

export default router;
