import { Router, Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { Types } from 'mongoose';
import { z } from 'zod';
import { Device } from '../models/Device';
import { Drain } from '../models/Drain';
import { hashDeviceApiKey, requireAuth, requireRoles } from '../middleware/auth';
import { sendError, sendSuccess } from '../utils/apiResponse';
import { recordAudit } from '../services/auditService';

const router = Router();

const createDeviceSchema = z.object({
  deviceId: z.string().min(3).max(60),
  name: z.string().min(3).max(120),
  hardwareType: z.enum(['ESP32_DEVKIT_V1', 'ESP32_S3']).default('ESP32_DEVKIT_V1'),
  drainCode: z.string().optional(),
  firmwareVersion: z.string().max(40).default('1.0.0-esp32'),
  heartbeatIntervalSec: z.number().min(10).max(3600).default(60),
  offlineThresholdSec: z.number().min(30).max(86400).default(300),
  calibration: z
    .object({
      sensorMountHeightCm: z.number().min(20).max(1000).default(150),
      invertUltrasonicDistance: z.boolean().default(true),
      rainDryBaseline: z.number().min(0).max(4095).default(4095),
      rainWetBaseline: z.number().min(0).max(4095).default(800),
      measurementMethodNote: z.string().max(500).optional(),
    })
    .optional(),
  isDemo: z.boolean().optional(),
});

router.get('/', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const filter: Record<string, unknown> = {};
    const dataMode = typeof req.query.dataMode === 'string' ? req.query.dataMode : 'all';
    if (dataMode === 'production') filter.isDemo = false;
    if (dataMode === 'demo') filter.isDemo = true;

    const devices = await Device.find(filter).sort({ createdAt: -1 }).lean();
    const nowMs = Date.now();
    const enriched = devices.map((d) => {
      const isStale =
        !d.lastSeenAt || nowMs - new Date(d.lastSeenAt).getTime() > d.offlineThresholdSec * 1000;
      const computedStatus = d.status === 'MAINTENANCE' ? 'MAINTENANCE' : isStale ? 'OFFLINE' : 'ONLINE';
      return {
        ...d,
        id: String(d._id),
        computedStatus,
        offlineBanner:
          computedStatus === 'OFFLINE'
            ? `DEVICE OFFLINE – LAST DATA RECEIVED AT ${
                d.lastSeenAt ? new Date(d.lastSeenAt).toISOString() : 'NEVER'
              }`
            : null,
      };
    });

    return sendSuccess(res, enriched);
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
      const parsed = createDeviceSchema.parse(req.body);
      const normalizedDrainCode = parsed.drainCode?.trim().toUpperCase();
      const drain = normalizedDrainCode ? await Drain.findOne({ drainId: normalizedDrainCode }) : null;
      if (normalizedDrainCode && !drain) {
        return sendError(res, `Linked drain ${normalizedDrainCode} not found`, 400, 'DRAIN_NOT_FOUND');
      }

      const dryBase = parsed.calibration?.rainDryBaseline ?? 4095;
      const wetBase = parsed.calibration?.rainWetBaseline ?? 800;
      if (dryBase === wetBase) {
        return sendError(res, 'rainDryBaseline and rainWetBaseline cannot be identical', 400, 'INVALID_CALIBRATION');
      }

      // Generate secure device-specific API key; return plaintext ONLY once upon registration
      const rawApiKey = `dc_dev_${crypto.randomBytes(24).toString('hex')}`;
      const apiKeyHash = hashDeviceApiKey(rawApiKey);

      const device = await Device.create({
        deviceId: parsed.deviceId.toUpperCase().trim(),
        name: parsed.name,
        hardwareType: parsed.hardwareType,
        drainRef: drain?._id,
        drainCode: drain?.drainId || parsed.drainCode?.toUpperCase(),
        apiKeyHash,
        apiKeyPrefix: rawApiKey.slice(0, 12),
        calibration: {
          sensorMountHeightCm: parsed.calibration?.sensorMountHeightCm ?? drain?.depthCm ?? 150,
          invertUltrasonicDistance: parsed.calibration?.invertUltrasonicDistance ?? true,
          rainDryBaseline: parsed.calibration?.rainDryBaseline ?? 4095,
          rainWetBaseline: parsed.calibration?.rainWetBaseline ?? 800,
          measurementMethodNote:
            parsed.calibration?.measurementMethodNote ||
            'JSN-SR04T mounted top-down; water depth = mountHeightCm - ultrasonicDistanceCm. Rain ADC is an uncalibrated wetness indicator.',
        },
        firmwareVersion: parsed.firmwareVersion,
        heartbeatIntervalSec: parsed.heartbeatIntervalSec,
        offlineThresholdSec: parsed.offlineThresholdSec,
        provenance: parsed.isDemo ? 'DEMO_SIMULATED' : 'IOT_DEVICE',
        isDemo: Boolean(parsed.isDemo),
      });

      await recordAudit({
        action: 'DEVICE_REGISTERED',
        actorId: req.user!.userId,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        targetType: 'DEVICE',
        targetId: device.deviceId,
        summary: `Registered ${device.hardwareType} sensor node ${device.deviceId}`,
        ipAddress: req.ip,
      });

      return sendSuccess(
        res,
        {
          id: String(device._id),
          deviceId: device.deviceId,
          name: device.name,
          hardwareType: device.hardwareType,
          drainCode: device.drainCode,
          apiKeyPrefix: device.apiKeyPrefix,
          calibration: device.calibration,
          oneTimeApiKey: rawApiKey,
          securityNote: 'Store this device API key securely in your ESP32 firmware secrets. It will not be shown again.',
        },
        'Sensor device registered',
        201
      );
    } catch (err) {
      return next(err);
    }
  }
);

const patchDeviceSchema = z.object({
  name: z.string().min(3).max(120).optional(),
  drainCode: z.string().optional(),
  status: z.enum(['ONLINE', 'OFFLINE', 'MAINTENANCE']).optional(),
  firmwareVersion: z.string().max(40).optional(),
  heartbeatIntervalSec: z.number().min(10).max(3600).optional(),
  offlineThresholdSec: z.number().min(30).max(86400).optional(),
  calibration: z
    .object({
      sensorMountHeightCm: z.number().min(20).max(1000).optional(),
      invertUltrasonicDistance: z.boolean().optional(),
      rainDryBaseline: z.number().min(0).max(4095).optional(),
      rainWetBaseline: z.number().min(0).max(4095).optional(),
      measurementMethodNote: z.string().max(500).optional(),
    })
    .optional(),
});

router.patch(
  '/:id',
  requireAuth,
  requireRoles('SUPER_ADMIN', 'MUNICIPAL_ADMIN', 'TECHNICAL_OPERATOR'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = String(req.params.id);
      if (!Types.ObjectId.isValid(id)) {
        return sendError(res, 'Invalid device identifier format', 400, 'INVALID_ID');
      }
      const parsed = patchDeviceSchema.parse(req.body);
      const device = await Device.findById(id);
      if (!device) return sendError(res, 'Device not found', 404, 'NOT_FOUND');

      if (parsed.name !== undefined) device.name = parsed.name;
      if (parsed.status !== undefined) device.status = parsed.status;
      if (parsed.firmwareVersion !== undefined) device.firmwareVersion = parsed.firmwareVersion;
      if (parsed.heartbeatIntervalSec !== undefined) device.heartbeatIntervalSec = parsed.heartbeatIntervalSec;
      if (parsed.offlineThresholdSec !== undefined) device.offlineThresholdSec = parsed.offlineThresholdSec;
      if (parsed.drainCode !== undefined) {
        const cleanDrainCode = parsed.drainCode.trim().toUpperCase();
        if (!cleanDrainCode) {
          device.drainRef = undefined;
          device.drainCode = undefined;
        } else {
          const drain = await Drain.findOne({ drainId: cleanDrainCode });
          if (!drain) {
            return sendError(res, `Linked drain ${cleanDrainCode} not found`, 400, 'DRAIN_NOT_FOUND');
          }
          device.drainRef = drain._id as any;
          device.drainCode = drain.drainId;
        }
      }
      if (parsed.calibration) {
        const nextDry = parsed.calibration.rainDryBaseline ?? device.calibration.rainDryBaseline;
        const nextWet = parsed.calibration.rainWetBaseline ?? device.calibration.rainWetBaseline;
        if (nextDry === nextWet) {
          return sendError(
            res,
            'rainDryBaseline and rainWetBaseline cannot be identical',
            400,
            'INVALID_CALIBRATION'
          );
        }
        if (parsed.calibration.sensorMountHeightCm !== undefined) {
          device.calibration.sensorMountHeightCm = parsed.calibration.sensorMountHeightCm;
        }
        if (parsed.calibration.invertUltrasonicDistance !== undefined) {
          device.calibration.invertUltrasonicDistance = parsed.calibration.invertUltrasonicDistance;
        }
        if (parsed.calibration.rainDryBaseline !== undefined) {
          device.calibration.rainDryBaseline = parsed.calibration.rainDryBaseline;
        }
        if (parsed.calibration.rainWetBaseline !== undefined) {
          device.calibration.rainWetBaseline = parsed.calibration.rainWetBaseline;
        }
        if (parsed.calibration.measurementMethodNote !== undefined) {
          device.calibration.measurementMethodNote = parsed.calibration.measurementMethodNote;
        }
      }

      await device.save();

      await recordAudit({
        action: 'DEVICE_UPDATED',
        actorId: req.user!.userId,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        targetType: 'DEVICE',
        targetId: device.deviceId,
        summary: `Updated calibration or configuration for ${device.deviceId}`,
        ipAddress: req.ip,
      });

      return sendSuccess(res, device, 'Device updated');
    } catch (err) {
      return next(err);
    }
  }
);

export default router;
