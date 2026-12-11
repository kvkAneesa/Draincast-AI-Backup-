import { Router, Request, Response, NextFunction } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { optionalAuth, requireAuth, requireRoles } from '../middleware/auth';
import { imageUpload, safeUnlinkUploadedFile, validateImageMagicBytes } from '../middleware/upload';
import { CitizenReport } from '../models/CitizenReport';
import { Drain } from '../models/Drain';
import { REPORT_CATEGORIES } from '../types/common';
import { sendError, sendSuccess } from '../utils/apiResponse';
import { generateNextSequentialId } from '../utils/idGenerator';
import { triggerDeduplicatedAlert } from '../services/alertService';
import { recordAudit } from '../services/auditService';

const router = Router();

const submitReportSchema = z.object({
  title: z.string().trim().min(4).max(160),
  description: z.string().trim().min(10).max(1500),
  category: z.enum(REPORT_CATEGORIES),
  drainCode: z.string().optional(),
  locationText: z.string().trim().min(3).max(240),
  latitude: z.coerce.number().min(-90).max(90),
  longitude: z.coerce.number().min(-180).max(180),
  gpsConsentGranted: z.union([z.boolean(), z.string()]).transform((v) => v === true || v === 'true'),
  reporterContactPrivate: z.string().trim().max(120).optional(),
});

// Public / Citizen-safe report listing — NEVER exposes private reporter contact or userId
router.get('/', optionalAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const filter: Record<string, unknown> = {};
    const dataMode = typeof req.query.dataMode === 'string' ? req.query.dataMode : 'all';
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const category = typeof req.query.category === 'string' ? req.query.category : undefined;
    const reportId = typeof req.query.reportId === 'string' ? req.query.reportId : undefined;

    if (dataMode === 'production') filter.isDemo = false;
    if (dataMode === 'demo') filter.isDemo = true;
    if (status && status !== 'ALL') filter.status = status;
    if (category && category !== 'ALL') filter.category = category;
    if (reportId) filter.reportId = reportId.toUpperCase().trim();

    const reports = await CitizenReport.find(filter)
      .select('-reporterRef -reporterContactPrivate')
      .sort({ createdAt: -1 })
      .limit(80)
      .lean();

    return sendSuccess(res, reports);
  } catch (err) {
    return next(err);
  }
});

router.get('/track/:reportId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const report = await CitizenReport.findOne({
      reportId: String(req.params.reportId).toUpperCase().trim(),
    })
      .select('-reporterRef -reporterContactPrivate')
      .lean();

    if (!report) return sendError(res, 'Citizen report not found', 404, 'NOT_FOUND');
    return sendSuccess(res, report);
  } catch (err) {
    return next(err);
  }
});

router.post(
  '/',
  optionalAuth,
  imageUpload.single('photo'),
  validateImageMagicBytes,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = submitReportSchema.parse(req.body);
      const cleanDrainCode = parsed.drainCode?.trim().toUpperCase();
      const drain = cleanDrainCode ? await Drain.findOne({ drainId: cleanDrainCode }) : null;
      if (cleanDrainCode && !drain) {
        safeUnlinkUploadedFile(req.file?.path);
        return sendError(res, `Drain asset ${cleanDrainCode} not found`, 400, 'DRAIN_NOT_FOUND');
      }

      const count = await CitizenReport.countDocuments();
      const reportId = await generateNextSequentialId('REP', 'citizen_report', count);

      const report = await CitizenReport.create({
        reportId,
        title: parsed.title,
        description: parsed.description,
        category: parsed.category,
        drainRef: drain?._id,
        drainCode: drain?.drainId || undefined,
        location: { type: 'Point', coordinates: [parsed.longitude, parsed.latitude] },
        locationText: parsed.locationText,
        gpsConsentGranted: parsed.gpsConsentGranted,
        photoUrl: req.file ? `/uploads/${req.file.filename}` : undefined,
        status: 'SUBMITTED',
        reporterRef: req.user?.userId,
        reporterAlias: req.user ? 'Verified Community Reporter' : 'Anonymous Community Member',
        reporterContactPrivate: parsed.reporterContactPrivate,
        provenance: 'USER_SUBMITTED',
        isDemo: false,
      });

      await triggerDeduplicatedAlert({
        drainRef: drain?._id as any,
        drainCode: drain?.drainId || report.drainCode,
        source: 'CITIZEN_REPORT',
        severity:
          parsed.category === 'VISIBLE_OVERFLOW' || parsed.category === 'WATERLOGGING'
            ? 'HIGH'
            : 'WARNING',
        title: `Citizen Report (${parsed.category}): ${parsed.title}`,
        explanation: `Report ${report.reportId} submitted at ${parsed.locationText}: ${parsed.description.slice(0, 220)}`,
        conditionKey: `CITIZEN:${drain?.drainId || parsed.locationText.slice(0, 30)}:${parsed.category}`,
        provenance: 'USER_SUBMITTED',
        isDemo: false,
      });

      await recordAudit({
        action: 'CITIZEN_REPORT_SUBMITTED',
        actorId: req.user?.userId,
        actorEmail: req.user?.email || 'anonymous@citizen.local',
        actorRole: req.user?.role || 'CITIZEN',
        targetType: 'CITIZEN_REPORT',
        targetId: report.reportId,
        summary: `Submitted citizen report ${report.reportId} (${report.category})`,
        ipAddress: req.ip,
      });

      return sendSuccess(
        res,
        {
          id: String(report._id),
          reportId: report.reportId,
          title: report.title,
          category: report.category,
          status: report.status,
          locationText: report.locationText,
          drainCode: report.drainCode,
          photoUrl: report.photoUrl,
          provenance: report.provenance,
          createdAt: report.createdAt,
        },
        'Citizen report submitted successfully',
        201
      );
    } catch (err) {
      return next(err);
    }
  }
);

const updateStatusSchema = z.object({
  status: z.enum(['SUBMITTED', 'UNDER_REVIEW', 'TASK_CREATED', 'RESOLVED', 'DISMISSED']),
});

router.patch(
  '/:id/status',
  requireAuth,
  requireRoles('SUPER_ADMIN', 'MUNICIPAL_ADMIN', 'FIELD_OFFICER'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = String(req.params.id);
      if (!Types.ObjectId.isValid(id)) {
        return sendError(res, 'Invalid report identifier format', 400, 'INVALID_ID');
      }

      const parsed = updateStatusSchema.parse(req.body);
      const updated = await CitizenReport.findByIdAndUpdate(
        id,
        { status: parsed.status },
        { new: true }
      ).select('-reporterRef -reporterContactPrivate');
      if (!updated) return sendError(res, 'Report not found', 404, 'NOT_FOUND');

      await recordAudit({
        action: 'CITIZEN_REPORT_STATUS_UPDATED',
        actorId: req.user!.userId,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        targetType: 'CITIZEN_REPORT',
        targetId: updated.reportId,
        summary: `Updated report ${updated.reportId} status to ${parsed.status}`,
        ipAddress: req.ip,
      });

      return sendSuccess(res, updated, 'Report status updated');
    } catch (err) {
      return next(err);
    }
  }
);

export default router;
