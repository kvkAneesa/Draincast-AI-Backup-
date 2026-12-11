import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { SystemSetting } from '../models/SystemSetting';
import { requireAuth, requireRoles } from '../middleware/auth';
import { sendError, sendSuccess } from '../utils/apiResponse';
import { validateWeights } from '../services/riskService';
import { seedDemoData } from '../services/demoSeedService';
import { recordAudit } from '../services/auditService';
import { env } from '../config/env';
import { getDatabaseMode } from '../config/database';

const router = Router();

router.get('/', requireAuth, async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const settings = await SystemSetting.find().sort({ category: 1 }).lean();
    return sendSuccess(res, {
      settings,
      systemInfo: {
        platformName: 'DRAINCAST AI',
        teamName: 'AQUA KAVACHA AI',
        version: '1.0.0',
        nodeEnv: env.nodeEnv,
        databaseMode: getDatabaseMode(),
        demoModeEnabled: env.enableDemoMode,
        aiServiceUrlConfigured: Boolean(env.aiServiceUrl),
        weatherApiConfigured: Boolean(env.weatherApiKey),
        weatherProvider: env.weatherApiKey ? 'WeatherAPI.com' : 'UNCONFIGURED',
      },
    });
  } catch (err) {
    return next(err);
  }
});

const updateSettingSchema = z.object({
  value: z.record(z.unknown()),
});

router.patch(
  '/:key',
  requireAuth,
  requireRoles('SUPER_ADMIN', 'MUNICIPAL_ADMIN'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = updateSettingSchema.parse(req.body);
      const key = String(req.params.key);

      if (key === 'risk_weights') {
        const w = parsed.value as Record<string, unknown>;
        const normalizedWeights = {
          W: Number(w.W),
          D: Number(w.D),
          Rf: Number(w.Rf),
          H: Number(w.H),
          C: Number(w.C),
        };
        if (!validateWeights(normalizedWeights)) {
          return sendError(res, 'Risk weights must be valid numbers between 0 and 1 summing to 1.0', 400, 'INVALID_WEIGHTS');
        }
        parsed.value = normalizedWeights;
      }

      if (key === 'risk_thresholds') {
        const t = parsed.value as Record<string, unknown>;
        const lowMax = Number(t.lowMax);
        const mediumMax = Number(t.mediumMax);
        const highMax = Number(t.highMax);
        if (
          !Number.isFinite(lowMax) ||
          !Number.isFinite(mediumMax) ||
          !Number.isFinite(highMax) ||
          lowMax < 1 ||
          lowMax >= mediumMax ||
          mediumMax >= highMax ||
          highMax >= 100
        ) {
          return sendError(
            res,
            'Thresholds must satisfy 1 <= lowMax < mediumMax < highMax < 100',
            400,
            'INVALID_THRESHOLDS'
          );
        }
        parsed.value = { lowMax, mediumMax, highMax };
      }

      if (key === 'alert_rules') {
        parsed.value = z
          .object({
            highWaterPercent: z.number().min(10).max(95),
            criticalWaterPercent: z.number().min(20).max(100),
            offlineThresholdSec: z.number().min(30).max(86400),
            deduplicationEnabled: z.boolean(),
            externalChannelsConfigured: z.boolean().optional(),
            channelsNote: z.string().max(300).optional(),
          })
          .refine((d) => d.highWaterPercent < d.criticalWaterPercent, {
            message: 'highWaterPercent must be less than criticalWaterPercent',
          })
          .parse(parsed.value);
      } else if (key === 'data_retention') {
        parsed.value = z
          .object({
            sensorReadingDays: z.number().int().min(7).max(3650),
            auditLogDays: z.number().int().min(30).max(3650),
            imageInspectionDays: z.number().int().min(7).max(3650),
          })
          .parse(parsed.value);
      } else if (key === 'ai_service') {
        parsed.value = z
          .object({
            visionAdapterMode: z.enum(['SIMULATED_CLASSIFICATION', 'CONFIGURED_MODEL']),
            assistantAdapterMode: z.enum(['RULE_BASED_DEMO_ADAPTER', 'EXTERNAL_AI']),
            anomalyBaseline: z.string().min(2).max(100),
            externalProviderConfigured: z.boolean(),
          })
          .parse(parsed.value);
      } else if (key !== 'risk_weights' && key !== 'risk_thresholds') {
        return sendError(res, `Setting '${key}' cannot be modified via this endpoint`, 400, 'INVALID_SETTING_KEY');
      }

      const updated = await SystemSetting.findOneAndUpdate(
        { key },
        { value: parsed.value, updatedByRef: req.user!.userId },
        { new: true }
      );
      if (!updated) return sendError(res, `Setting '${key}' not found`, 404, 'NOT_FOUND');

      await recordAudit({
        action: 'SYSTEM_SETTING_UPDATED',
        actorId: req.user!.userId,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        targetType: 'SETTING',
        targetId: key,
        summary: `Updated system setting '${key}'`,
        ipAddress: req.ip,
      });

      return sendSuccess(res, updated, 'Setting updated');
    } catch (err) {
      return next(err);
    }
  }
);

router.post(
  '/reset-demo',
  requireAuth,
  requireRoles('SUPER_ADMIN', 'MUNICIPAL_ADMIN'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!env.enableDemoMode) {
        return sendError(
          res,
          'Demo data reset is disabled when ENABLE_DEMO_MODE=false',
          403,
          'DEMO_MODE_DISABLED'
        );
      }
      const result = await seedDemoData(true);

      await recordAudit({
        action: 'DEMO_DATA_RESET_BY_ADMIN',
        actorId: req.user!.userId,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        targetType: 'SYSTEM',
        summary: `Admin ${req.user!.email} reset demonstration dataset (production records preserved)`,
        ipAddress: req.ip,
      });

      return sendSuccess(
        res,
        { reset: result.seeded, note: 'Only DEMO_SIMULATED records were refreshed; production records remain untouched.' },
        'Demo data reset successfully'
      );
    } catch (err) {
      return next(err);
    }
  }
);

export default router;
