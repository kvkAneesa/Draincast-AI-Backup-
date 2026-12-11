import { Router, Request, Response, NextFunction } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { requireAuth, requireRoles } from '../middleware/auth';
import { assistantLimiter } from '../middleware/rateLimit';
import { imageUpload, safeUnlinkUploadedFile, validateImageMagicBytes } from '../middleware/upload';
import { ImageInspection } from '../models/ImageInspection';
import { Drain } from '../models/Drain';
import { Alert } from '../models/Alert';
import { InspectionTask } from '../models/InspectionTask';
import { Device } from '../models/Device';
import { SensorReading } from '../models/SensorReading';
import { CitizenReport } from '../models/CitizenReport';
import { IMAGE_LABELS } from '../types/common';
import { sendError, sendSuccess } from '../utils/apiResponse';
import { generateNextSequentialId } from '../utils/idGenerator';
import { inspectDrainImageViaAI, queryAIAssistant } from '../services/aiClientService';
import { getWeatherForecast } from '../services/weatherService';
import { triggerDeduplicatedAlert } from '../services/alertService';
import { recordAudit } from '../services/auditService';

const router = Router();

router.get('/image-inspection', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const filter: Record<string, unknown> = {};
    const dataMode = typeof req.query.dataMode === 'string' ? req.query.dataMode : 'all';
    const drainCode = typeof req.query.drainCode === 'string' ? req.query.drainCode : undefined;
    if (dataMode === 'production') filter.isDemo = false;
    if (dataMode === 'demo') filter.isDemo = true;
    if (drainCode) filter.drainCode = drainCode.toUpperCase();

    const inspections = await ImageInspection.find(filter)
      .populate('uploadedByRef', 'name role')
      .populate('verifiedByRef', 'name role')
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();

    return sendSuccess(res, inspections);
  } catch (err) {
    return next(err);
  }
});

router.post(
  '/image-inspection',
  requireAuth,
  imageUpload.single('image'),
  validateImageMagicBytes,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.file) {
        return sendError(res, 'An image file (JPEG, PNG, or WEBP) is required', 400, 'IMAGE_REQUIRED');
      }

      const drainCode = typeof req.body?.drainCode === 'string' ? req.body.drainCode.toUpperCase().trim() : '';
      const drain = drainCode ? await Drain.findOne({ drainId: drainCode }) : null;
      if (drainCode && !drain) {
        safeUnlinkUploadedFile(req.file.path);
        return sendError(res, `Drain asset ${drainCode} not found`, 400, 'DRAIN_NOT_FOUND');
      }

      const inference = await inspectDrainImageViaAI(
        req.file.path,
        req.file.originalname,
        req.file.mimetype
      );

      const count = await ImageInspection.countDocuments();
      const inspectionId = await generateNextSequentialId('IMG', 'image_inspection', count);

      const record = await ImageInspection.create({
        inspectionId,
        drainRef: drain?._id,
        drainCode: drain?.drainId || undefined,
        uploadedByRef: req.user!.userId,
        imageUrl: `/uploads/${req.file.filename}`,
        originalFilename: req.file.originalname,
        mimeType: req.file.mimetype,
        fileSizeBytes: req.file.size,
        predictedLabel: inference.predictedLabel,
        confidence: inference.confidence,
        isSimulatedInference: inference.isSimulatedInference,
        inferenceModeLabel: inference.inferenceModeLabel,
        explanation: inference.explanation,
        caveat: inference.caveat,
        preprocessingMetrics: inference.preprocessingMetrics,
        manualVerificationStatus: 'PENDING',
        provenance: 'AI_ANALYSIS',
        isDemo: false,
      });

      if (
        drain &&
        (inference.predictedLabel === 'Visible Overflow Indicator' ||
          inference.predictedLabel === 'Visible Garbage or Debris' ||
          inference.predictedLabel === 'Visible Standing Water')
      ) {
        await triggerDeduplicatedAlert({
          drainRef: drain._id as any,
          drainCode: drain.drainId,
          source: 'IMAGE_INSPECTION',
          severity: inference.predictedLabel === 'Visible Overflow Indicator' ? 'HIGH' : 'WARNING',
          title: `Image Inspection Flag (${inference.predictedLabel}) at ${drain.drainId}`,
          explanation: `${inference.inferenceModeLabel}: ${inference.explanation} Requires manual field verification.`,
          conditionKey: `IMAGE:${drain.drainId}:${inference.predictedLabel}`,
          provenance: 'AI_ANALYSIS',
          isDemo: false,
        });
      }

      await recordAudit({
        action: 'IMAGE_INSPECTION_RUN',
        actorId: req.user!.userId,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        targetType: 'IMAGE_INSPECTION',
        targetId: record.inspectionId,
        summary: `Inspected drainage image (${record.predictedLabel}, simulated=${record.isSimulatedInference})`,
        ipAddress: req.ip,
      });

      return sendSuccess(res, record, 'Image inspection completed', 201);
    } catch (err) {
      return next(err);
    }
  }
);

const verifySchema = z.object({
  manualVerificationStatus: z.enum(['CONFIRMED', 'OVERRIDDEN', 'REJECTED']),
  manualVerificationLabel: z.enum(IMAGE_LABELS).optional(),
  verificationNote: z.string().trim().max(500).optional(),
});

router.patch(
  '/image-inspection/:id/verify',
  requireAuth,
  requireRoles('SUPER_ADMIN', 'MUNICIPAL_ADMIN', 'FIELD_OFFICER', 'TECHNICAL_OPERATOR'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = String(req.params.id);
      if (!Types.ObjectId.isValid(id)) {
        return sendError(res, 'Invalid inspection identifier format', 400, 'INVALID_ID');
      }

      const parsed = verifySchema.parse(req.body);
      if (parsed.manualVerificationStatus === 'OVERRIDDEN' && !parsed.manualVerificationLabel) {
        return sendError(
          res,
          'manualVerificationLabel is required when overriding a classification',
          400,
          'VERIFICATION_LABEL_REQUIRED'
        );
      }

      const updated = await ImageInspection.findByIdAndUpdate(
        id,
        {
          manualVerificationStatus: parsed.manualVerificationStatus,
          manualVerificationLabel: parsed.manualVerificationLabel,
          verificationNote: parsed.verificationNote,
          verifiedByRef: req.user!.userId,
          verifiedAt: new Date(),
        },
        { new: true }
      );
      if (!updated) return sendError(res, 'Image inspection record not found', 404, 'NOT_FOUND');

      await recordAudit({
        action: 'IMAGE_INSPECTION_VERIFIED',
        actorId: req.user!.userId,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        targetType: 'IMAGE_INSPECTION',
        targetId: updated.inspectionId,
        summary: `Manual verification set to ${parsed.manualVerificationStatus} for ${updated.inspectionId}`,
        ipAddress: req.ip,
      });

      return sendSuccess(res, updated, 'Manual verification saved');
    } catch (err) {
      return next(err);
    }
  }
);

const assistantSchema = z.object({
  question: z.string().trim().min(2).max(1000),
  drainCode: z.string().trim().max(40).optional(),
  dataMode: z.enum(['all', 'demo', 'production']).optional(),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        text: z.string().trim().min(1).max(800),
      })
    )
    .max(8)
    .optional(),
});

const STAFF_ROLES = new Set(['SUPER_ADMIN', 'MUNICIPAL_ADMIN', 'FIELD_OFFICER', 'TECHNICAL_OPERATOR']);

const PURE_CONVERSATIONAL_OR_GREETING =
  /^\s*(?:hello+|hi+|hey+|helo+|greetings|howdy|good\s+(?:morning|afternoon|evening|day)|morning|afternoon|evening|what'?s\s+up|sup|how\s+are\s+you(?:\s+doing)?|how\s+is\s+it\s+going|thanks?(?:\s+(?:you|so\s+much|a\s+lot|very\s+much))?|thank\s+you(?:\s+(?:so\s+much|very\s+much))?|thx|ty|great|awesome|cool|nice|ok(?:ay)?|alright|got\s+it|understood|makes\s+sense|sounds\s+good|that'?s\s+(?:helpful|great|clear)|helpful|perfect|cheers|bye|goodbye|see\s+ya)(?:[\s,!.\-]+(?:there|team|draincast|assistant|bot|ai|thanks?|thank\s+you|got\s+it|ok(?:ay)?|how\s+are\s+you(?:\s+doing)?))*[!?. \t]*$/i;

function extractDrainCodeFromQuestion(question: string): string | undefined {
  const drnMatch = question.match(/\b(DRN-[A-Z0-9-]+)\b/i);
  if (drnMatch) return drnMatch[1].toUpperCase();

  // Match phrases like "drain A-101" or "drain #101" where identifier contains at least one digit
  const namedMatch = question.match(/\bdrain(?:\s+id|\s+code)?\s+#?([A-Z0-9-]*\d[A-Z0-9-]*)\b/i);
  if (namedMatch) return namedMatch[1].toUpperCase();

  return undefined;
}

router.post('/assistant', assistantLimiter, requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = assistantSchema.parse(req.body);
    const dataMode = parsed.dataMode || 'all';

    // Avoid unnecessary MongoDB / WeatherAPI queries for simple greetings and acknowledgments
    if (PURE_CONVERSATIONAL_OR_GREETING.test(parsed.question)) {
      const reply = await queryAIAssistant({
        question: parsed.question,
        role: req.user!.role,
        contextSummary: { dataMode, conversationalOnly: true },
        history: parsed.history,
      });
      return sendSuccess(res, reply);
    }

    const scopeFilter: Record<string, unknown> = {};
    if (dataMode === 'production') scopeFilter.isDemo = false;
    if (dataMode === 'demo') scopeFilter.isDemo = true;

    const followUp = /^(?:why|what about|and |its |how about|tell me more|explain that)|\b(?:its|this drain|that drain)\b/i.test(parsed.question);
    const previous = followUp ? [...(parsed.history || [])].reverse().find(turn => turn.role === 'user') : undefined;
    const normalizedDrainCode = extractDrainCodeFromQuestion(parsed.question)
      || parsed.drainCode?.toUpperCase().trim()
      || (previous && extractDrainCodeFromQuestion(previous.text));
    const assetFilter = normalizedDrainCode ? { ...scopeFilter, drainCode: normalizedDrainCode } : scopeFilter;
    const isStaff = STAFF_ROLES.has(req.user!.role);

    const readingQueryFilter: Record<string, unknown> = { ...scopeFilter };
    if (normalizedDrainCode) {
      readingQueryFilter.drainCode = normalizedDrainCode;
    }

    const [drains, openAlerts, devices, latestReading, activeTasks, pendingReportsCount, alertCount, taskCount] =
      await Promise.all([
        Drain.find(scopeFilter)
          .select('drainId name zone location latestRiskCategory latestRiskScore latestWaterDepthCm depthCm provenance')
          .lean(),
        Alert.find({ ...assetFilter, status: { $ne: 'RESOLVED' } })
          .select('alertId drainCode severity status title')
          .sort({ createdAt: -1 })
          .limit(10)
          .lean(),
        Device.find(assetFilter).select('deviceId drainCode lastSeenAt offlineThresholdSec status').lean(),
        SensorReading.findOne(readingQueryFilter)
          .select(
            'deviceId drainCode waterLevelDistanceCm derivedWaterDepthCm waterFillPercent rainIndicatorLevel anomalyFlag provenance recordedAt'
          )
          .sort({ recordedAt: -1 })
          .lean(),
        isStaff
          ? InspectionTask.find({ ...assetFilter, status: { $nin: ['RESOLVED', 'CLOSED'] } })
              .select('taskId title priority status drainCode')
              .sort({ createdAt: -1 })
              .limit(10)
              .lean()
          : Promise.resolve([]),
        isStaff
          ? CitizenReport.countDocuments({ ...scopeFilter, status: { $ne: 'RESOLVED' } })
          : Promise.resolve(null),
        Alert.countDocuments({ ...assetFilter, status: { $ne: 'RESOLVED' } }),
        isStaff ? InspectionTask.countDocuments({ ...assetFilter, status: { $nin: ['RESOLVED', 'CLOSED'] } }) : Promise.resolve(null),
      ]);

    const focusedDrain = normalizedDrainCode
      ? drains.find((d) => d.drainId === normalizedDrainCode)
      : undefined;

    const needsWeather =
      /\b(weather|rain|raining|forecast|precipitation|precip|rf|climate)\b/i.test(parsed.question);

    const weatherQuery =
      focusedDrain?.location?.coordinates && focusedDrain.location.coordinates.length === 2
        ? `${focusedDrain.location.coordinates[1]},${focusedDrain.location.coordinates[0]}`
        : undefined;
    const weatherData = needsWeather ? await getWeatherForecast(weatherQuery).catch(() => null) : null;

    const nowMs = Date.now();
    const offlineDevices = devices.filter(
      (d) =>
        d.status !== 'MAINTENANCE' &&
        (!d.lastSeenAt || nowMs - new Date(d.lastSeenAt).getTime() > d.offlineThresholdSec * 1000)
    );
    const onlineDevices = devices.filter(
      (d) =>
        d.status !== 'MAINTENANCE' &&
        Boolean(d.lastSeenAt) &&
        nowMs - new Date(d.lastSeenAt!).getTime() <= d.offlineThresholdSec * 1000
    );

    const contextSummary: Record<string, unknown> = {
      dataMode,
      requestedDrainCode: normalizedDrainCode || null,
      focusedDrainFound: normalizedDrainCode ? Boolean(focusedDrain) : null,
      telemetryStatus: latestReading ? 'RECORDED_AVAILABLE' : 'NO_SENSOR_READINGS_IN_SCOPE',
      weatherStatus: weatherData?.status || 'UNAVAILABLE',
      totalDrains: drains.length,
      criticalRiskCount: drains.filter((d) => d.latestRiskCategory === 'CRITICAL').length,
      highRiskCount: drains.filter((d) => d.latestRiskCategory === 'HIGH').length,
      mediumRiskCount: drains.filter(d => d.latestRiskCategory === 'MEDIUM').length,
      lowRiskCount: drains.filter(d => d.latestRiskCategory === 'LOW').length,
      insufficientDataCount: drains.filter((d) => d.latestRiskCategory === 'INSUFFICIENT_DATA').length,
      openAlertsCount: alertCount,
      offlineDevicesCount: offlineDevices.length,
      onlineDevicesCount: onlineDevices.length,
      staffOperationsRestricted: !isStaff,
      drainsOverview: drains.slice(0, 8).map((d) => ({
        drainId: d.drainId,
        zone: d.zone,
        riskCategory: d.latestRiskCategory,
        riskScore: d.latestRiskScore,
      })),
      latestReading: latestReading
        ? {
            deviceId: latestReading.deviceId,
            drainCode: latestReading.drainCode,
            waterLevelDistanceCm: latestReading.waterLevelDistanceCm,
            derivedWaterDepthCm: latestReading.derivedWaterDepthCm,
            waterFillPercent: latestReading.waterFillPercent,
            rainIndicatorLevel: latestReading.rainIndicatorLevel,
            anomalyFlag: latestReading.anomalyFlag,
            provenance: latestReading.provenance,
            recordedAt: latestReading.recordedAt,
          }
        : null,
      weatherSummary:
        weatherData?.status === 'LIVE' && weatherData.current
          ? {
              location: weatherData.location?.name,
              tempC: weatherData.current.tempC,
              condition: weatherData.current.conditionText,
              precipMm: weatherData.current.precipMm,
              chanceOfRain: weatherData.current.chanceOfRain,
              derivedRainfallRiskRf: weatherData.derivedRainfallRiskRf,
            }
          : null,
      topAlerts: openAlerts.slice(0, 5).map((a) => ({
        alertId: a.alertId,
        drainCode: a.drainCode,
        severity: a.severity,
        status: a.status,
        title: a.title,
      })),
      focusedDrain: focusedDrain
        ? {
            drainId: focusedDrain.drainId,
            name: focusedDrain.name,
            zone: focusedDrain.zone,
            riskCategory: focusedDrain.latestRiskCategory,
            riskScore: focusedDrain.latestRiskScore,
            waterDepthCm: focusedDrain.latestWaterDepthCm,
            depthCm: focusedDrain.depthCm,
            provenance: focusedDrain.provenance,
          }
        : null,
    };

    if (isStaff) {
      contextSummary.openTasksCount = taskCount;
      contextSummary.activeTasks = activeTasks.slice(0, 5).map((t) => ({
        taskId: t.taskId,
        priority: t.priority,
        status: t.status,
        drainCode: t.drainCode,
      }));
      contextSummary.offlineDeviceIds = offlineDevices.slice(0, 8).map((d) => d.deviceId);
      contextSummary.pendingCitizenReportsCount = pendingReportsCount;
    }

    const reply = await queryAIAssistant({
      question: parsed.question,
      role: req.user!.role,
      contextSummary,
      history: parsed.history,
    });

    return sendSuccess(res, reply);
  } catch (err) {
    return next(err);
  }
});

export default router;
