import { RiskCategory, DataProvenance } from '../types/common';
import { RainIndicatorLevel } from '../models/SensorReading';
import { IDeviceCalibration } from '../models/Device';
import { SystemSetting } from '../models/SystemSetting';

export interface RiskWeights {
  W: number;
  D: number;
  Rf: number;
  H: number;
  C: number;
}

export interface RiskThresholds {
  lowMax: number;
  mediumMax: number;
  highMax: number;
}

export const DEFAULT_RISK_WEIGHTS: RiskWeights = {
  W: 0.3,
  D: 0.25,
  Rf: 0.2,
  H: 0.15,
  C: 0.1,
};

export const DEFAULT_RISK_THRESHOLDS: RiskThresholds = {
  lowMax: 24,
  mediumMax: 49,
  highMax: 74,
};

export interface RiskInput {
  waterLevelRisk: number | null | undefined; // W (0-100) - Essential
  drainageAbnormality: number | null | undefined; // D (0-100) - Essential
  rainfallRisk: number | null | undefined; // Rf (0-100) - Essential
  historicalVulnerability: number | null | undefined; // H (0-100)
  citizenEvidence: number | null | undefined; // C (0-100)
  weights?: RiskWeights;
  thresholds?: RiskThresholds;
  provenance?: DataProvenance;
}

export interface RiskCalculationResult {
  score: number | null;
  category: RiskCategory;
  weights: RiskWeights;
  components: {
    W: number | null;
    D: number | null;
    Rf: number | null;
    H: number | null;
    C: number | null;
  };
  contributions: {
    W: number | null;
    D: number | null;
    Rf: number | null;
    H: number | null;
    C: number | null;
  };
  missingInputs: string[];
  explanation: string;
  methodologyNote: string;
  provenance: DataProvenance;
  assessedAt: string;
}

function clamp0to100(val: number): number {
  return Math.round(Math.max(0, Math.min(100, val)) * 100) / 100;
}

function isValidNumber(v: number | null | undefined): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

export function validateWeights(weights: RiskWeights): boolean {
  const values = [weights.W, weights.D, weights.Rf, weights.H, weights.C];
  if (values.some((v) => !Number.isFinite(v) || v < 0 || v > 1)) return false;
  const sum = values.reduce((a, b) => a + b, 0);
  return Math.abs(sum - 1) <= 0.001;
}

export function classifyRiskScore(score: number, thresholds = DEFAULT_RISK_THRESHOLDS): RiskCategory {
  if (score <= thresholds.lowMax) return 'LOW';
  if (score <= thresholds.mediumMax) return 'MEDIUM';
  if (score <= thresholds.highMax) return 'HIGH';
  return 'CRITICAL';
}

/**
 * Explainable prototype risk scoring engine:
 *   R = 0.30W + 0.25D + 0.20Rf + 0.15H + 0.10C
 * Essential inputs (W, D, Rf) must be present; otherwise returns INSUFFICIENT_DATA
 * instead of silently treating missing data as zero.
 */
export function calculateExplainableRisk(input: RiskInput): RiskCalculationResult {
  const weights = input.weights && validateWeights(input.weights) ? input.weights : DEFAULT_RISK_WEIGHTS;
  const thresholds = input.thresholds || DEFAULT_RISK_THRESHOLDS;
  const provenance = input.provenance || 'AI_ANALYSIS';
  const assessedAt = new Date().toISOString();
  const methodologyNote =
    'Prototype explainable weighted score (R = 0.30W + 0.25D + 0.20Rf + 0.15H + 0.10C). Initial engineering assumptions for prioritisation support, not a scientifically validated flood-prediction model.';

  const missingInputs: string[] = [];
  if (!isValidNumber(input.waterLevelRisk)) missingInputs.push('W (Water-level risk)');
  if (!isValidNumber(input.drainageAbnormality)) missingInputs.push('D (Drainage abnormality score)');
  if (!isValidNumber(input.rainfallRisk)) missingInputs.push('Rf (Rainfall indicator risk)');

  const hasEssentialMissing = missingInputs.length > 0;

  if (!isValidNumber(input.historicalVulnerability)) {
    missingInputs.push('H (Historical/location vulnerability)');
  }
  if (!isValidNumber(input.citizenEvidence)) {
    missingInputs.push('C (Citizen-report evidence)');
  }

  if (hasEssentialMissing) {
    return {
      score: null,
      category: 'INSUFFICIENT_DATA',
      weights,
      components: {
        W: isValidNumber(input.waterLevelRisk) ? clamp0to100(input.waterLevelRisk) : null,
        D: isValidNumber(input.drainageAbnormality) ? clamp0to100(input.drainageAbnormality) : null,
        Rf: isValidNumber(input.rainfallRisk) ? clamp0to100(input.rainfallRisk) : null,
        H: isValidNumber(input.historicalVulnerability) ? clamp0to100(input.historicalVulnerability) : null,
        C: isValidNumber(input.citizenEvidence) ? clamp0to100(input.citizenEvidence) : null,
      },
      contributions: { W: null, D: null, Rf: null, H: null, C: null },
      missingInputs,
      explanation: `INSUFFICIENT DATA FOR RISK ASSESSMENT. Essential telemetry inputs unavailable: ${missingInputs.join(', ')}. Missing measurements are never silently substituted with zero.`,
      methodologyNote,
      provenance,
      assessedAt,
    };
  }

  const components = {
    W: clamp0to100(input.waterLevelRisk as number),
    D: clamp0to100(input.drainageAbnormality as number),
    Rf: clamp0to100(input.rainfallRisk as number),
    H: isValidNumber(input.historicalVulnerability) ? clamp0to100(input.historicalVulnerability) : null,
    C: isValidNumber(input.citizenEvidence) ? clamp0to100(input.citizenEvidence) : null,
  };

  // If optional H or C is unavailable, re-normalise weights across available inputs so missing values are NOT treated as 0
  const availableEntries: Array<{ key: keyof RiskWeights; val: number; baseWeight: number }> = [
    { key: 'W', val: components.W, baseWeight: weights.W },
    { key: 'D', val: components.D, baseWeight: weights.D },
    { key: 'Rf', val: components.Rf, baseWeight: weights.Rf },
  ];
  if (components.H !== null) availableEntries.push({ key: 'H', val: components.H, baseWeight: weights.H });
  if (components.C !== null) availableEntries.push({ key: 'C', val: components.C, baseWeight: weights.C });

  const availableWeightSum = availableEntries.reduce((acc, item) => acc + item.baseWeight, 0);

  const contributions: RiskCalculationResult['contributions'] = {
    W: null,
    D: null,
    Rf: null,
    H: null,
    C: null,
  };

  let totalScore = 0;
  for (const item of availableEntries) {
    const effectiveWeight = item.baseWeight / availableWeightSum;
    const contrib = Math.round(item.val * effectiveWeight * 100) / 100;
    contributions[item.key] = contrib;
    totalScore += contrib;
  }

  const score = clamp0to100(totalScore);
  const category = classifyRiskScore(score, thresholds);

  const rankedDrivers = availableEntries
    .map((e) => ({
      key: e.key,
      label:
        e.key === 'W'
          ? 'Water-level risk'
          : e.key === 'D'
            ? 'Drainage abnormality'
            : e.key === 'Rf'
              ? 'Rainfall indicator'
              : e.key === 'H'
                ? 'Location vulnerability'
                : 'Citizen evidence',
      contrib: contributions[e.key] || 0,
      raw: e.val,
    }))
    .sort((a, b) => b.contrib - a.contrib);

  const topTwo = rankedDrivers
    .slice(0, 2)
    .map((d) => `${d.label} (+${d.contrib.toFixed(1)} pts, factor=${d.raw.toFixed(0)}/100)`)
    .join(' and ');

  const optionalNote =
    missingInputs.length > 0
      ? ` Optional factors unavailable (${missingInputs.join(', ')}); weights were proportionally normalised across available inputs.`
      : '';

  const caveat =
    ' Elevated water level alone is not proof of underground blockage; correlate with drainage recession behaviour and field verification.';

  const explanation = `Prototype risk classified as ${category} (${score.toFixed(1)}/100). Primary drivers: ${topTwo}.${optionalNote}${caveat}`;

  return {
    score,
    category,
    weights,
    components,
    contributions,
    missingInputs,
    explanation,
    methodologyNote,
    provenance,
    assessedAt,
  };
}

/**
 * Convert ultrasonic distance (cm from sensor down to water surface) into water depth
 * using device calibration parameters. Never assumes raw ultrasonic distance equals water depth.
 */
export function deriveWaterMetrics(
  distanceCm: number,
  calibration: Pick<IDeviceCalibration, 'sensorMountHeightCm' | 'invertUltrasonicDistance'>,
  drainDepthCm: number
) {
  const effectiveDepth = Math.max(20, drainDepthCm || calibration.sensorMountHeightCm || 150);
  const derivedWaterDepthCm = calibration.invertUltrasonicDistance
    ? Math.max(0, Math.min(effectiveDepth, Math.round((calibration.sensorMountHeightCm - distanceCm) * 10) / 10))
    : Math.max(0, Math.min(effectiveDepth, Math.round(distanceCm * 10) / 10));

  const waterFillPercent = Math.round(Math.max(0, Math.min(100, (derivedWaterDepthCm / effectiveDepth) * 100)) * 10) / 10;

  return { derivedWaterDepthCm, waterFillPercent };
}

/**
 * Convert raw ESP32 rain sensor ADC value (typically 4095 dry -> low value wet) into
 * an uncalibrated moisture indicator and normalised 0-100 risk input.
 * Does NOT claim calibrated rainfall in millimetres.
 */
export function deriveRainIndicator(
  rainSensorRaw: number,
  calibration: Pick<IDeviceCalibration, 'rainDryBaseline' | 'rainWetBaseline'>
): { level: RainIndicatorLevel; rainfallRisk: number } {
  const dry = calibration.rainDryBaseline ?? 4095;
  const wet = calibration.rainWetBaseline ?? 800;

  if (dry === wet) {
    return { level: 'UNCALIBRATED', rainfallRisk: 0 };
  }

  const ratio = (dry - rainSensorRaw) / (dry - wet);
  const clamped = Math.max(0, Math.min(1, ratio));
  const rainfallRisk = Math.round(clamped * 100 * 10) / 10;

  let level: RainIndicatorLevel = 'DRY';
  if (rainfallRisk >= 75) level = 'HEAVY_WET';
  else if (rainfallRisk >= 45) level = 'MODERATE_WET';
  else if (rainfallRisk >= 15) level = 'LIGHT_MOISTURE';

  return { level, rainfallRisk };
}

/**
 * Rule-based + statistical anomaly baseline for drainage behaviour.
 * Detects:
 *  1) Rapid water rise rate relative to recent readings
 *  2) Elevated water level persisting despite dry/low-rain sensor readings (possible slow drainage)
 *  3) Statistical Z-score outlier against trailing readings
 */
export function detectDrainageAbnormality(
  currentFillPercent: number,
  currentRainRisk: number,
  recentFillPercents: number[]
): { abnormalityScore: number; anomalyFlag: boolean; anomalyReason?: string } {
  let score = 0;
  const reasons: string[] = [];

  if (recentFillPercents.length >= 2) {
    const prev = recentFillPercents[0];
    const delta = currentFillPercent - prev;
    if (delta >= 15) {
      score += 45;
      reasons.push(`Rapid water-level surge (+${delta.toFixed(1)}% fill since prior reading)`);
    } else if (delta >= 8) {
      score += 22;
      reasons.push(`Notable upward water-level shift (+${delta.toFixed(1)}%)`);
    }

    const mean = recentFillPercents.reduce((a, b) => a + b, 0) / recentFillPercents.length;
    const variance =
      recentFillPercents.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / recentFillPercents.length;
    const std = Math.sqrt(variance);

    if (std > 1.5) {
      const z = (currentFillPercent - mean) / std;
      if (z >= 2.2) {
        score += 30;
        reasons.push(`Statistical outlier (z=${z.toFixed(2)} above trailing baseline)`);
      }
    }

    // Slow recession check: sustained high fill (>60%) across last 3 readings even with dry/light rain
    const sustainedHigh =
      recentFillPercents.slice(0, 3).length >= 3 &&
      recentFillPercents.slice(0, 3).every((v) => v >= 60) &&
      currentFillPercent >= 60;
    if (sustainedHigh && currentRainRisk < 25) {
      score += 40;
      reasons.push('Sustained elevated water depth during dry/low-moisture conditions (slow recession indicator)');
    }
  }

  // High fill with dry rain sensor even without long history
  if (currentFillPercent >= 70 && currentRainRisk < 20 && reasons.length === 0) {
    score += 35;
    reasons.push('Elevated water level recorded without corresponding local moisture signal');
  }

  const abnormalityScore = clamp0to100(score);
  const anomalyFlag = abnormalityScore >= 40;
  return {
    abnormalityScore,
    anomalyFlag,
    anomalyReason: reasons.length > 0 ? reasons.join('; ') : undefined,
  };
}

export async function loadActiveRiskConfig(): Promise<{
  weights: RiskWeights;
  thresholds: RiskThresholds;
}> {
  try {
    const [weightDoc, thresholdDoc] = await Promise.all([
      SystemSetting.findOne({ key: 'risk_weights' }).lean(),
      SystemSetting.findOne({ key: 'risk_thresholds' }).lean(),
    ]);

    const weights =
      weightDoc && validateWeights(weightDoc.value as unknown as RiskWeights)
        ? (weightDoc.value as unknown as RiskWeights)
        : DEFAULT_RISK_WEIGHTS;

    const thresholds =
      thresholdDoc &&
      typeof thresholdDoc.value?.lowMax === 'number' &&
      typeof thresholdDoc.value?.mediumMax === 'number' &&
      typeof thresholdDoc.value?.highMax === 'number'
        ? (thresholdDoc.value as unknown as RiskThresholds)
        : DEFAULT_RISK_THRESHOLDS;

    return { weights, thresholds };
  } catch {
    return { weights: DEFAULT_RISK_WEIGHTS, thresholds: DEFAULT_RISK_THRESHOLDS };
  }
}
