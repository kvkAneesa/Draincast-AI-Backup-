import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth';
import { Drain } from '../models/Drain';
import { RiskAssessment } from '../models/RiskAssessment';
import { SensorReading } from '../models/SensorReading';
import { sendError, sendSuccess } from '../utils/apiResponse';
import {
  calculateExplainableRisk,
  loadActiveRiskConfig,
  validateWeights,
} from '../services/riskService';

const router = Router();

const calcRiskSchema = z.object({
  waterLevelRisk: z.number().min(0).max(100).nullable().optional(),
  drainageAbnormality: z.number().min(0).max(100).nullable().optional(),
  rainfallRisk: z.number().min(0).max(100).nullable().optional(),
  historicalVulnerability: z.number().min(0).max(100).nullable().optional(),
  citizenEvidence: z.number().min(0).max(100).nullable().optional(),
  weights: z
    .object({
      W: z.number().min(0).max(1),
      D: z.number().min(0).max(1),
      Rf: z.number().min(0).max(1),
      H: z.number().min(0).max(1),
      C: z.number().min(0).max(1),
    })
    .optional(),
});

router.post('/calculate-risk', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = calcRiskSchema.parse(req.body);
    const active = await loadActiveRiskConfig();

    if (parsed.weights && !validateWeights(parsed.weights)) {
      return sendError(res, 'Custom risk weights must each be between 0 and 1 and sum to 1.0', 400, 'INVALID_WEIGHTS');
    }

    const result = calculateExplainableRisk({
      waterLevelRisk: parsed.waterLevelRisk,
      drainageAbnormality: parsed.drainageAbnormality,
      rainfallRisk: parsed.rainfallRisk,
      historicalVulnerability: parsed.historicalVulnerability,
      citizenEvidence: parsed.citizenEvidence,
      weights: parsed.weights || active.weights,
      thresholds: active.thresholds,
      provenance: 'AI_ANALYSIS',
    });

    return sendSuccess(res, result, 'Explainable risk assessment computed');
  } catch (err) {
    return next(err);
  }
});

router.get('/overview', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const dataMode = typeof req.query.dataMode === 'string' ? req.query.dataMode : 'all';
    const filter: Record<string, unknown> = {};
    if (dataMode === 'production') filter.isDemo = false;
    if (dataMode === 'demo') filter.isDemo = true;

    const [drains, latestAssessments, recentAssessments, readings, activeConfig] = await Promise.all([
      Drain.find(filter).sort({ latestRiskScore: -1 }).lean(),
      RiskAssessment.aggregate([
        { $match: filter },
        { $sort: { assessedAt: -1 } },
        { $group: { _id: '$drainCode', doc: { $first: '$$ROOT' } } },
      ]),
      RiskAssessment.find(filter).sort({ assessedAt: -1 }).limit(40).lean(),
      SensorReading.find(filter).sort({ recordedAt: -1 }).limit(300).lean(),
      loadActiveRiskConfig(),
    ]);

    const latestByDrain = new Map<string, any>();
    for (const entry of latestAssessments) {
      if (entry._id && entry.doc) {
        latestByDrain.set(entry._id, entry.doc);
      }
    }

    const locationComparison = drains.map((d) => {
      const latest = latestByDrain.get(d.drainId);
      return {
        drainId: d.drainId,
        name: d.name,
        zone: d.zone,
        riskScore: d.latestRiskScore,
        riskCategory: d.latestRiskCategory,
        waterDepthCm: d.latestWaterDepthCm,
        depthCm: d.depthCm,
        fillPercent:
          d.latestWaterDepthCm !== null ? Math.round((d.latestWaterDepthCm / d.depthCm) * 1000) / 10 : null,
        contributions: latest?.contributions || null,
        components: latest?.components || null,
        missingInputs: latest?.missingInputs || [],
        explanation: latest?.explanation || 'INSUFFICIENT DATA FOR RISK ASSESSMENT',
        provenance: d.provenance,
        isDemo: d.isDemo,
      };
    });

    // Rainfall vs Water-level scatter/correlation points
    const rainfallVsWater = readings.slice(0, 80).map((r) => ({
      drainCode: r.drainCode,
      recordedAt: r.recordedAt,
      waterFillPercent: r.waterFillPercent,
      rainMoistureIndex: Math.round(
        Math.max(0, Math.min(100, ((4095 - r.rainSensorRaw) / (4095 - 800)) * 100)) * 10
      ) / 10,
      anomalyFlag: r.anomalyFlag,
      provenance: r.provenance,
    }));

    const abnormalEvents = readings
      .filter((r) => r.anomalyFlag)
      .slice(0, 25)
      .map((r) => ({
        id: String(r._id),
        drainCode: r.drainCode,
        deviceId: r.deviceId,
        waterFillPercent: r.waterFillPercent,
        rainIndicatorLevel: r.rainIndicatorLevel,
        anomalyReason: r.anomalyReason,
        recordedAt: r.recordedAt,
        provenance: r.provenance,
      }));

    const w = activeConfig.weights;
    return sendSuccess(res, {
      modelConfig: {
        formula: `R = ${w.W.toFixed(2)}W + ${w.D.toFixed(2)}D + ${w.Rf.toFixed(2)}Rf + ${w.H.toFixed(2)}H + ${w.C.toFixed(2)}C`,
        weights: activeConfig.weights,
        thresholds: activeConfig.thresholds,
        disclaimer:
          'Prototype explainable weighted risk model using initial engineering assumptions. Not a scientifically validated flood-prediction model.',
      },
      locationComparison,
      rainfallVsWater,
      abnormalEvents,
      riskHistory: recentAssessments,
    });
  } catch (err) {
    return next(err);
  }
});

function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  // Prevent CSV formula injection in spreadsheet tools (=, +, -, @, tab, CR)
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

router.get('/export', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const format = typeof req.query.format === 'string' ? req.query.format : 'csv';
    const dataMode = typeof req.query.dataMode === 'string' ? req.query.dataMode : 'all';
    const filter: Record<string, unknown> = {};
    if (dataMode === 'production') filter.isDemo = false;
    if (dataMode === 'demo') filter.isDemo = true;

    const assessments = await RiskAssessment.find(filter).sort({ assessedAt: -1 }).limit(200).lean();

    if (format === 'json') {
      res.setHeader('Content-Disposition', 'attachment; filename="draincast-risk-report.json"');
      return res.json({
        generatedAt: new Date().toISOString(),
        methodologyDisclaimer:
          'Prototype explainable risk assessment export. Initial engineering assumptions, not validated flood forecasts.',
        records: assessments,
      });
    }

    const header = [
      'DrainID',
      'AssessedAt',
      'Category',
      'Score',
      'W_Water',
      'D_Abnormality',
      'Rf_Rain',
      'H_History',
      'C_Citizen',
      'Provenance',
      'MissingInputs',
    ].join(',');

    const rows = assessments.map((a) =>
      [
        escapeCsvCell(a.drainCode),
        escapeCsvCell(new Date(a.assessedAt).toISOString()),
        escapeCsvCell(a.category),
        escapeCsvCell(a.score ?? 'INSUFFICIENT_DATA'),
        escapeCsvCell(a.components.W ?? ''),
        escapeCsvCell(a.components.D ?? ''),
        escapeCsvCell(a.components.Rf ?? ''),
        escapeCsvCell(a.components.H ?? ''),
        escapeCsvCell(a.components.C ?? ''),
        escapeCsvCell(a.provenance),
        escapeCsvCell((a.missingInputs || []).join('; ')),
      ].join(',')
    );

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="draincast-risk-report.csv"');
    return res.send([header, ...rows].join('\n'));
  } catch (err) {
    return next(err);
  }
});

export default router;
