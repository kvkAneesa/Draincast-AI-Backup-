import { describe, it, expect } from 'vitest';
import {
  calculateExplainableRisk,
  deriveRainIndicator,
  deriveWaterMetrics,
  detectDrainageAbnormality,
  validateWeights,
} from '../services/riskService';

describe('Explainable Risk Assessment Engine', () => {
  it('calculates exact prototype weighted risk R = 0.30W + 0.25D + 0.20Rf + 0.15H + 0.10C', () => {
    const result = calculateExplainableRisk({
      waterLevelRisk: 80, // 24
      drainageAbnormality: 60, // 15
      rainfallRisk: 50, // 10
      historicalVulnerability: 40, // 6
      citizenEvidence: 100, // 10
    });

    expect(result.score).toBe(65);
    expect(result.category).toBe('HIGH');
    expect(result.contributions.W).toBe(24);
    expect(result.contributions.D).toBe(15);
    expect(result.contributions.Rf).toBe(10);
    expect(result.contributions.H).toBe(6);
    expect(result.contributions.C).toBe(10);
    expect(result.missingInputs).toHaveLength(0);
    expect(result.explanation).toContain('HIGH');
  });

  it('classifies LOW, MEDIUM, HIGH, and CRITICAL bands accurately', () => {
    expect(
      calculateExplainableRisk({
        waterLevelRisk: 10,
        drainageAbnormality: 10,
        rainfallRisk: 10,
        historicalVulnerability: 10,
        citizenEvidence: 0,
      }).category
    ).toBe('LOW');

    expect(
      calculateExplainableRisk({
        waterLevelRisk: 35,
        drainageAbnormality: 35,
        rainfallRisk: 35,
        historicalVulnerability: 35,
        citizenEvidence: 35,
      }).category
    ).toBe('MEDIUM');

    expect(
      calculateExplainableRisk({
        waterLevelRisk: 90,
        drainageAbnormality: 85,
        rainfallRisk: 80,
        historicalVulnerability: 80,
        citizenEvidence: 70,
      }).category
    ).toBe('CRITICAL');
  });

  it('returns INSUFFICIENT_DATA when essential inputs are missing instead of substituting zero', () => {
    const result = calculateExplainableRisk({
      waterLevelRisk: null,
      drainageAbnormality: 40,
      rainfallRisk: 50,
      historicalVulnerability: 60,
      citizenEvidence: 20,
    });

    expect(result.category).toBe('INSUFFICIENT_DATA');
    expect(result.score).toBeNull();
    expect(result.missingInputs).toContain('W (Water-level risk)');
    expect(result.explanation).toContain('INSUFFICIENT DATA FOR RISK ASSESSMENT');
  });

  it('proportionally normalises weights when optional H or C is missing rather than treating as zero', () => {
    const result = calculateExplainableRisk({
      waterLevelRisk: 80,
      drainageAbnormality: 80,
      rainfallRisk: 80,
      historicalVulnerability: null,
      citizenEvidence: null,
    });

    expect(result.score).toBe(80);
    expect(result.category).toBe('CRITICAL');
    expect(result.missingInputs).toContain('H (Historical/location vulnerability)');
    expect(result.missingInputs).toContain('C (Citizen-report evidence)');
  });

  it('validates custom risk weights must sum to 1.0', () => {
    expect(validateWeights({ W: 0.3, D: 0.25, Rf: 0.2, H: 0.15, C: 0.1 })).toBe(true);
    expect(validateWeights({ W: 0.5, D: 0.5, Rf: 0.5, H: 0, C: 0 })).toBe(false);
    expect(validateWeights({ W: -0.1, D: 0.4, Rf: 0.3, H: 0.2, C: 0.2 })).toBe(false);
  });

  it('derives calibrated water depth from ultrasonic distance and moisture indicator from rain ADC', () => {
    const metrics = deriveWaterMetrics(
      30,
      { sensorMountHeightCm: 150, invertUltrasonicDistance: true },
      150
    );
    expect(metrics.derivedWaterDepthCm).toBe(120);
    expect(metrics.waterFillPercent).toBe(80);

    const dry = deriveRainIndicator(4050, { rainDryBaseline: 4095, rainWetBaseline: 800 });
    expect(dry.level).toBe('DRY');
    const heavy = deriveRainIndicator(950, { rainDryBaseline: 4095, rainWetBaseline: 800 });
    expect(heavy.level).toBe('HEAVY_WET');
  });

  it('flags sustained high water during dry conditions as abnormal drainage behaviour', () => {
    const anomaly = detectDrainageAbnormality(72, 10, [70, 68, 66]);
    expect(anomaly.anomalyFlag).toBe(true);
    expect(anomaly.abnormalityScore).toBeGreaterThanOrEqual(40);
    expect(anomaly.anomalyReason).toContain('slow recession');
  });
});
