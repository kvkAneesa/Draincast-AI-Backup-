import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { requireAuth, requireDeviceAuth } from '../middleware/auth';
import { iotLimiter } from '../middleware/rateLimit';
import { SensorReading } from '../models/SensorReading';
import { Drain } from '../models/Drain';
import { Device } from '../models/Device';
import { RiskAssessment } from '../models/RiskAssessment';
import { CitizenReport } from '../models/CitizenReport';
import { sendError, sendSuccess } from '../utils/apiResponse';
import {
  calculateExplainableRisk,
  deriveRainIndicator,
  deriveWaterMetrics,
  detectDrainageAbnormality,
  loadActiveRiskConfig,
} from '../services/riskService';
import { triggerDeduplicatedAlert } from '../services/alertService';
import { emitRealtimeEvent } from '../sockets/socketServer';

const router = Router();

const readingPayloadSchema = z.object({
  deviceId: z.string().min(3).max(60),
  expectedFieldDrain: z.string().min(3).max(40).optional(),
  waterLevelDistanceCm: z.number().min(0).max(1500),
  rainSensorRaw: z.number().min(0).max(4095),
  batteryVoltage: z.number().min(0).max(24).optional(),
  rssiDbm: z.number().min(-130).max(0).optional(),
  timestamp: z
    .string()
    .datetime({ offset: true })
    .optional(),
});

/**
 * ESP32 Authenticated Ingestion Endpoint
 * Header: x-device-api-key: <device_secret>
 * Body: { deviceId, waterLevelDistanceCm, rainSensorRaw, timestamp? }
 */
router.post(
  '/readings',
  iotLimiter,
  requireDeviceAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = readingPayloadSchema.parse(req.body);
      const device = req.device!;

      if (parsed.deviceId.toUpperCase() !== device.deviceId) {
        return sendError(res, 'Payload deviceId does not match authenticated device', 400, 'DEVICE_MISMATCH');
      }

      const recordedAt = parsed.timestamp ? new Date(parsed.timestamp) : new Date();
      if (Number.isNaN(recordedAt.getTime())) {
        return sendError(res, 'Invalid timestamp format', 400, 'INVALID_TIMESTAMP');
      }

      // Reject timestamps far in the future (> 15 minutes clock skew)
      if (recordedAt.getTime() - Date.now() > 15 * 60 * 1000) {
        return sendError(res, 'Timestamp cannot be far in the future', 400, 'FUTURE_TIMESTAMP');
      }

      const drain = device.drainRef ? await Drain.findById(device.drainRef) : null;
      if (parsed.expectedFieldDrain && (
        device.isDemo || !drain || drain.isDemo || drain.drainId !== parsed.expectedFieldDrain
      )) {
        return sendError(res, 'Check the USB device assignment.', 409, 'FIELD_DRAIN_MISMATCH');
      }
      const drainDepthCm = drain?.depthCm || device.calibration.sensorMountHeightCm || 150;

      const { derivedWaterDepthCm, waterFillPercent } = deriveWaterMetrics(
        parsed.waterLevelDistanceCm,
        device.calibration,
        drainDepthCm
      );
      const { level: rainIndicatorLevel, rainfallRisk } = deriveRainIndicator(
        parsed.rainSensorRaw,
        device.calibration
      );

      // Fetch recent readings for abnormality detection
      const previousReadings = await SensorReading.find({ deviceId: device.deviceId })
        .sort({ recordedAt: -1 })
        .limit(6)
        .lean();
      const recentFills = previousReadings
        .map((r) => r.waterFillPercent)
        .filter((v): v is number => typeof v === 'number');

      const abnormality = detectDrainageAbnormality(waterFillPercent, rainfallRisk, recentFills);

      const provenance = device.isDemo ? 'DEMO_SIMULATED' : 'IOT_DEVICE';

      const reading = await SensorReading.create({
        deviceId: device.deviceId,
        deviceRef: device._id,
        drainRef: drain?._id,
        drainCode: drain?.drainId || device.drainCode,
        waterLevelDistanceCm: parsed.waterLevelDistanceCm,
        derivedWaterDepthCm,
        waterFillPercent,
        rainSensorRaw: parsed.rainSensorRaw,
        rainIndicatorLevel,
        batteryVoltage: parsed.batteryVoltage,
        rssiDbm: parsed.rssiDbm,
        anomalyFlag: abnormality.anomalyFlag,
        anomalyReason: abnormality.anomalyReason,
        provenance,
        isDemo: device.isDemo,
        recordedAt,
      });

      // Update device online status and lastSeenAt (preserve explicit MAINTENANCE flag)
      device.lastSeenAt = new Date();
      if (device.status !== 'MAINTENANCE') {
        device.status = 'ONLINE';
      }
      await device.save();

      let riskResult = null;
      const triggeredAlerts: string[] = [];

      if (drain) {
        const recentReportsCount = await CitizenReport.countDocuments({
          drainCode: drain.drainId,
          isDemo: device.isDemo,
          status: { $in: ['SUBMITTED', 'UNDER_REVIEW', 'TASK_CREATED'] },
          createdAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
        });
        const citizenEvidence = Math.min(100, recentReportsCount * 35);

        const { weights, thresholds } = await loadActiveRiskConfig();
        riskResult = calculateExplainableRisk({
          waterLevelRisk: waterFillPercent,
          drainageAbnormality: abnormality.abnormalityScore,
          rainfallRisk,
          historicalVulnerability: drain.historicalVulnerabilityScore,
          citizenEvidence,
          weights,
          thresholds,
          provenance,
        });

        await RiskAssessment.create({
          drainRef: drain._id,
          drainCode: drain.drainId,
          score: riskResult.score,
          category: riskResult.category,
          weights: riskResult.weights,
          components: riskResult.components,
          contributions: riskResult.contributions,
          missingInputs: riskResult.missingInputs,
          explanation: riskResult.explanation,
          methodologyNote: riskResult.methodologyNote,
          provenance,
          isDemo: device.isDemo,
          assessedAt: recordedAt,
        });

        drain.latestWaterDepthCm = derivedWaterDepthCm;
        drain.latestWaterDistanceCm = parsed.waterLevelDistanceCm;
        drain.latestRainRaw = parsed.rainSensorRaw;
        drain.latestRiskCategory = riskResult.category;
        drain.latestRiskScore = riskResult.score;
        drain.lastReadingAt = recordedAt;
        drain.provenance = provenance;
        await drain.save();

        // Trigger deduplicated alerts when thresholds are crossed
        if (derivedWaterDepthCm >= drain.criticalLevelCm) {
          const { alert } = await triggerDeduplicatedAlert({
            drainRef: drain._id as import('mongoose').Types.ObjectId,
            drainCode: drain.drainId,
            deviceId: device.deviceId,
            source: 'HIGH_WATER_LEVEL',
            severity: 'CRITICAL',
            title: `Critical Water Depth at ${drain.drainId}`,
            explanation: `Derived water depth reached ${derivedWaterDepthCm} cm (${waterFillPercent}% fill), exceeding critical threshold of ${drain.criticalLevelCm} cm. Note: high water alone is not proof of underground blockage.`,
            conditionKey: `WATER_CRITICAL:${drain.drainId}`,
            provenance,
            isDemo: device.isDemo,
          });
          triggeredAlerts.push(alert.alertId);
        } else if (derivedWaterDepthCm >= drain.warningLevelCm) {
          const { alert } = await triggerDeduplicatedAlert({
            drainRef: drain._id as import('mongoose').Types.ObjectId,
            drainCode: drain.drainId,
            deviceId: device.deviceId,
            source: 'HIGH_WATER_LEVEL',
            severity: 'WARNING',
            title: `Elevated Water Depth at ${drain.drainId}`,
            explanation: `Derived water depth reached ${derivedWaterDepthCm} cm (${waterFillPercent}% fill), exceeding warning threshold of ${drain.warningLevelCm} cm.`,
            conditionKey: `WATER_WARNING:${drain.drainId}`,
            provenance,
            isDemo: device.isDemo,
          });
          triggeredAlerts.push(alert.alertId);
        }

        if (abnormality.anomalyFlag) {
          const { alert } = await triggerDeduplicatedAlert({
            drainRef: drain._id as import('mongoose').Types.ObjectId,
            drainCode: drain.drainId,
            deviceId: device.deviceId,
            source: 'ABNORMAL_DRAINAGE',
            severity: abnormality.abnormalityScore >= 70 ? 'HIGH' : 'WARNING',
            title: `Abnormal Drainage Behaviour Detected at ${drain.drainId}`,
            explanation: abnormality.anomalyReason || 'Abnormal water-level dynamics detected.',
            conditionKey: `ABNORMAL:${drain.drainId}`,
            provenance,
            isDemo: device.isDemo,
          });
          triggeredAlerts.push(alert.alertId);
        }

        if (riskResult.category === 'CRITICAL' || riskResult.category === 'HIGH') {
          const { alert } = await triggerDeduplicatedAlert({
            drainRef: drain._id as import('mongoose').Types.ObjectId,
            drainCode: drain.drainId,
            deviceId: device.deviceId,
            source: 'HIGH_RISK_ASSESSMENT',
            severity: riskResult.category === 'CRITICAL' ? 'CRITICAL' : 'HIGH',
            title: `${riskResult.category} Prototype Waterlogging Risk at ${drain.drainId}`,
            explanation: riskResult.explanation,
            conditionKey: `RISK:${riskResult.category}:${drain.drainId}`,
            provenance,
            isDemo: device.isDemo,
          });
          triggeredAlerts.push(alert.alertId);
        }
      }

      emitRealtimeEvent(
        'sensor:reading',
        {
          reading,
          risk: riskResult,
          deviceStatus: 'ONLINE',
          drainCode: drain?.drainId || device.drainCode,
        },
        drain?.drainId
      );

      return sendSuccess(
        res,
        {
          readingId: String(reading._id),
          deviceId: device.deviceId,
          drainCode: drain?.drainId || null,
          derivedWaterDepthCm,
          waterFillPercent,
          rainIndicatorLevel,
          anomalyFlag: abnormality.anomalyFlag,
          riskAssessment: riskResult,
          triggeredAlerts,
          provenance,
        },
        'Sensor reading ingested successfully',
        201
      );
    } catch (err) {
      return next(err);
    }
  }
);

router.post(
  '/heartbeat',
  iotLimiter,
  requireDeviceAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const device = req.device!;
      device.lastSeenAt = new Date();
      if (device.status !== 'MAINTENANCE') {
        device.status = 'ONLINE';
      }
      if (typeof req.body?.firmwareVersion === 'string') {
        device.firmwareVersion = req.body.firmwareVersion.slice(0, 40);
      }
      await device.save();

      emitRealtimeEvent(
        'device:heartbeat',
        {
          deviceId: device.deviceId,
          drainCode: device.drainCode,
          status: device.status,
          lastSeenAt: device.lastSeenAt,
        },
        device.drainCode,
        { staffOnly: true }
      );

      return sendSuccess(res, {
        deviceId: device.deviceId,
        status: device.status,
        lastSeenAt: device.lastSeenAt,
      });
    } catch (err) {
      return next(err);
    }
  }
);

router.get('/latest/:deviceId', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const deviceId = String(req.params.deviceId).toUpperCase();
    const device = await Device.findOne({ deviceId }).lean();
    if (!device) return sendError(res, `Device ${deviceId} not found`, 404, 'NOT_FOUND');

    const latest = await SensorReading.findOne({ deviceId }).sort({ recordedAt: -1 }).lean();
    const stale =
      !device.lastSeenAt ||
      Date.now() - new Date(device.lastSeenAt).getTime() > device.offlineThresholdSec * 1000;
    const computedStatus =
      device.status === 'MAINTENANCE' ? 'MAINTENANCE' : stale ? 'OFFLINE' : 'ONLINE';

    return sendSuccess(res, {
      device: {
        deviceId: device.deviceId,
        name: device.name,
        hardwareType: device.hardwareType,
        drainCode: device.drainCode,
        status: computedStatus,
        lastSeenAt: device.lastSeenAt,
        calibration: device.calibration,
        provenance: device.provenance,
        isDemo: device.isDemo,
      },
      offlineBanner:
        computedStatus === 'OFFLINE'
          ? `DEVICE OFFLINE – LAST DATA RECEIVED AT ${
              device.lastSeenAt ? new Date(device.lastSeenAt).toISOString() : 'NEVER'
            }`
          : null,
      latestReading: latest,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/history/:deviceId', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const deviceId = String(req.params.deviceId).toUpperCase();
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
    const hours = Math.min(720, Math.max(1, Number(req.query.hours) || 48));
    const since = new Date(Date.now() - hours * 60 * 60 * 1000);

    const readings = await SensorReading.find({
      deviceId,
      recordedAt: { $gte: since },
    })
      .sort({ recordedAt: -1 })
      .limit(limit)
      .lean();

    return sendSuccess(res, readings.reverse());
  } catch (err) {
    return next(err);
  }
});

export default router;
