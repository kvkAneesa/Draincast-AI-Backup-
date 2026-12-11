import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { Drain } from '../models/Drain';
import { Device } from '../models/Device';
import { SensorReading } from '../models/SensorReading';
import { RiskAssessment } from '../models/RiskAssessment';
import { InspectionTask } from '../models/InspectionTask';
import { CitizenReport } from '../models/CitizenReport';
import { ImageInspection } from '../models/ImageInspection';
import { Alert } from '../models/Alert';
import { requireAuth, requireRoles } from '../middleware/auth';
import { sendError, sendSuccess } from '../utils/apiResponse';
import { recordAudit } from '../services/auditService';

const router = Router();

const createDrainSchema = z.object({
  drainId: z.string().min(3).max(40),
  name: z.string().min(3).max(140),
  zone: z.string().min(2).max(80),
  ward: z.string().min(1).max(60),
  address: z.string().min(3).max(240),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  coordinateProvenance: z.enum(['DEMO_COORDINATES', 'CONFIGURED_FIELD_COORDINATES']).default('CONFIGURED_FIELD_COORDINATES'),
  depthCm: z.number().min(20).max(1000).default(150),
  warningLevelCm: z.number().min(5).max(950).default(95),
  criticalLevelCm: z.number().min(10).max(990).default(125),
  historicalVulnerabilityScore: z.number().min(0).max(100).nullable().optional(),
  description: z.string().max(500).optional(),
  isDemo: z.boolean().optional(),
});

router.get('/', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const filter: Record<string, unknown> = {};
    const dataMode = typeof req.query.dataMode === 'string' ? req.query.dataMode : 'all';
    const riskCategory = typeof req.query.riskCategory === 'string' ? req.query.riskCategory : undefined;
    const zone = typeof req.query.zone === 'string' ? req.query.zone : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const connectivityFilter = typeof req.query.connectivity === 'string' ? req.query.connectivity : undefined;

    if (dataMode === 'production') filter.isDemo = false;
    if (dataMode === 'demo') filter.isDemo = true;
    if (riskCategory && riskCategory !== 'ALL') {
      filter.latestRiskCategory = riskCategory;
    }
    if (zone && zone !== 'ALL') {
      filter.zone = zone;
    }
    if (search) {
      const rx = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [{ drainId: rx }, { name: rx }, { zone: rx }, { ward: rx }];
    }

    const drains = await Drain.find(filter).sort({ latestRiskScore: -1, drainId: 1 }).lean();
    const devices = await Device.find({ drainCode: { $in: drains.map((d) => d.drainId) } }).lean();
    const deviceByDrain = new Map(devices.map((dev) => [dev.drainCode, dev]));

    const nowMs = Date.now();
    const enriched = drains.map((d) => {
      const dev = deviceByDrain.get(d.drainId);
      const isStale =
        !dev ||
        !dev.lastSeenAt ||
        nowMs - new Date(dev.lastSeenAt).getTime() > dev.offlineThresholdSec * 1000;
      const connectivity = !dev
        ? 'UNASSIGNED'
        : dev.status === 'MAINTENANCE'
          ? 'MAINTENANCE'
          : isStale
            ? 'OFFLINE'
            : 'ONLINE';

      return {
        ...d,
        id: String(d._id),
        device: dev
          ? {
              id: String(dev._id),
              deviceId: dev.deviceId,
              hardwareType: dev.hardwareType,
              status: connectivity,
              lastSeenAt: dev.lastSeenAt,
              offlineThresholdSec: dev.offlineThresholdSec,
              calibration: dev.calibration,
            }
          : null,
        connectivity,
      };
    });

    const filteredByConn =
      connectivityFilter && connectivityFilter !== 'ALL'
        ? enriched.filter((e) => e.connectivity === connectivityFilter)
        : enriched;

    return sendSuccess(res, filteredByConn);
  } catch (err) {
    return next(err);
  }
});

router.get('/:drainId', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const code = String(req.params.drainId).toUpperCase();
    const drain = await Drain.findOne({ drainId: code }).lean();
    if (!drain) return sendError(res, `Drain asset ${code} not found`, 404, 'NOT_FOUND');

    const [device, readings, latestRisk, tasks, reports, inspections, alerts] = await Promise.all([
      Device.findOne({ drainCode: code }).lean(),
      SensorReading.find({ drainCode: code }).sort({ recordedAt: -1 }).limit(30).lean(),
      RiskAssessment.findOne({ drainCode: code }).sort({ assessedAt: -1 }).lean(),
      InspectionTask.find({ drainCode: code })
        .populate('assignedOfficerRef', 'name email department')
        .sort({ createdAt: -1 })
        .limit(10)
        .lean(),
      CitizenReport.find({ drainCode: code })
        .select('-reporterRef -reporterContactPrivate')
        .sort({ createdAt: -1 })
        .limit(10)
        .lean(),
      ImageInspection.find({ drainCode: code }).sort({ createdAt: -1 }).limit(10).lean(),
      Alert.find({ drainCode: code }).sort({ createdAt: -1 }).limit(10).lean(),
    ]);

    const nowMs = Date.now();
    const isStale =
      !device ||
      !device.lastSeenAt ||
      nowMs - new Date(device.lastSeenAt).getTime() > device.offlineThresholdSec * 1000;
    const connectivity = !device
      ? 'UNASSIGNED'
      : device.status === 'MAINTENANCE'
        ? 'MAINTENANCE'
        : isStale
          ? 'OFFLINE'
          : 'ONLINE';

    return sendSuccess(res, {
      drain: { ...drain, id: String(drain._id) },
      device: device ? { ...device, id: String(device._id), computedStatus: connectivity } : null,
      connectivity,
      offlineBanner:
        connectivity === 'OFFLINE' && device?.lastSeenAt
          ? `DEVICE OFFLINE – LAST DATA RECEIVED AT ${new Date(device.lastSeenAt).toISOString()}`
          : connectivity === 'OFFLINE'
            ? 'DEVICE OFFLINE – NO TELEMETRY RECEIVED YET'
            : null,
      recentReadings: readings.reverse(),
      latestRiskAssessment: latestRisk,
      inspectionTasks: tasks,
      citizenReports: reports,
      imageInspections: inspections,
      alerts,
    });
  } catch (err) {
    return next(err);
  }
});

router.post(
  '/',
  requireAuth,
  requireRoles('SUPER_ADMIN', 'MUNICIPAL_ADMIN', 'TECHNICAL_OPERATOR'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = createDrainSchema.parse(req.body);
      if (parsed.warningLevelCm >= parsed.criticalLevelCm || parsed.criticalLevelCm > parsed.depthCm) {
        return sendError(
          res,
          'Thresholds must satisfy: warningLevelCm < criticalLevelCm <= depthCm',
          400,
          'INVALID_THRESHOLDS'
        );
      }
      const drain = await Drain.create({
        drainId: parsed.drainId.toUpperCase().trim(),
        name: parsed.name,
        zone: parsed.zone,
        ward: parsed.ward,
        address: parsed.address,
        location: { type: 'Point', coordinates: [parsed.longitude, parsed.latitude] },
        coordinateProvenance: parsed.coordinateProvenance,
        depthCm: parsed.depthCm,
        warningLevelCm: parsed.warningLevelCm,
        criticalLevelCm: parsed.criticalLevelCm,
        historicalVulnerabilityScore: parsed.historicalVulnerabilityScore ?? null,
        provenance: parsed.isDemo ? 'DEMO_SIMULATED' : 'USER_SUBMITTED',
        isDemo: Boolean(parsed.isDemo),
        description: parsed.description,
      });

      await recordAudit({
        action: 'DRAIN_CREATED',
        actorId: req.user!.userId,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        targetType: 'DRAIN',
        targetId: drain.drainId,
        summary: `Registered drainage asset ${drain.drainId} (${drain.name})`,
        ipAddress: req.ip,
      });

      return sendSuccess(res, drain, 'Drainage asset registered', 201);
    } catch (err) {
      return next(err);
    }
  }
);

router.patch(
  '/:drainId',
  requireAuth,
  requireRoles('SUPER_ADMIN', 'MUNICIPAL_ADMIN', 'TECHNICAL_OPERATOR'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const patchSchema = createDrainSchema.partial();
      const parsed = patchSchema.parse(req.body);
      const drainCode = String(req.params.drainId).toUpperCase();
      const existing = await Drain.findOne({ drainId: drainCode });
      if (!existing) return sendError(res, 'Drain asset not found', 404, 'NOT_FOUND');

      const nextDepth = parsed.depthCm ?? existing.depthCm;
      const nextWarn = parsed.warningLevelCm ?? existing.warningLevelCm;
      const nextCrit = parsed.criticalLevelCm ?? existing.criticalLevelCm;
      if (nextWarn >= nextCrit || nextCrit > nextDepth) {
        return sendError(
          res,
          'Thresholds must satisfy: warningLevelCm < criticalLevelCm <= depthCm',
          400,
          'INVALID_THRESHOLDS'
        );
      }

      const update: Record<string, unknown> = { ...parsed };
      if (typeof parsed.latitude === 'number' && typeof parsed.longitude === 'number') {
        update.location = { type: 'Point', coordinates: [parsed.longitude, parsed.latitude] };
      } else if (parsed.latitude !== undefined || parsed.longitude !== undefined) {
        return sendError(res, 'Both latitude and longitude must be provided together', 400, 'INVALID_COORDINATES');
      }
      delete update.latitude;
      delete update.longitude;
      delete update.drainId;

      const updated = await Drain.findOneAndUpdate({ drainId: drainCode }, update, { new: true });
      if (!updated) return sendError(res, 'Drain asset not found', 404, 'NOT_FOUND');

      await recordAudit({
        action: 'DRAIN_UPDATED',
        actorId: req.user!.userId,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        targetType: 'DRAIN',
        targetId: updated.drainId,
        summary: `Updated configuration for drain ${updated.drainId}`,
        ipAddress: req.ip,
      });

      return sendSuccess(res, updated, 'Drainage asset updated');
    } catch (err) {
      return next(err);
    }
  }
);

export default router;
