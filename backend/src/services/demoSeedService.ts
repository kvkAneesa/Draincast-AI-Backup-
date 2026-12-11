import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { User } from '../models/User';
import { Drain } from '../models/Drain';
import { Device } from '../models/Device';
import { SensorReading } from '../models/SensorReading';
import { RiskAssessment } from '../models/RiskAssessment';
import { Alert } from '../models/Alert';
import { CitizenReport } from '../models/CitizenReport';
import { InspectionTask } from '../models/InspectionTask';
import { ImageInspection } from '../models/ImageInspection';
import { AuditLog } from '../models/AuditLog';
import { Notification } from '../models/Notification';
import { SystemSetting } from '../models/SystemSetting';
import { env } from '../config/env';
import { hashDeviceApiKey } from '../middleware/auth';
import {
  calculateExplainableRisk,
  DEFAULT_RISK_THRESHOLDS,
  DEFAULT_RISK_WEIGHTS,
  deriveRainIndicator,
  deriveWaterMetrics,
} from './riskService';

// Development/Demo accounts seeded ONLY when ENABLE_DEMO_MODE=true.
// Never use these credentials in production deployments.
export const DEMO_ACCOUNTS_METADATA = [
  {
    name: 'Dr. Kavya Rao',
    email: 'superadmin@draincast.demo',
    role: 'SUPER_ADMIN' as const,
    department: 'Smart City Disaster Command',
  },
  {
    name: 'Rajesh Nair',
    email: 'admin@draincast.demo',
    role: 'MUNICIPAL_ADMIN' as const,
    department: 'Stormwater Infrastructure Division',
  },
  {
    name: 'Arjun Menon',
    email: 'officer@draincast.demo',
    role: 'FIELD_OFFICER' as const,
    department: 'Zone East Rapid Inspection Unit',
  },
  {
    name: 'Sneha Kulkarni',
    email: 'operator@draincast.demo',
    role: 'TECHNICAL_OPERATOR' as const,
    department: 'AIoT Telemetry & Sensor Ops',
  },
  {
    name: 'Ananya Sharma',
    email: 'citizen@draincast.demo',
    role: 'CITIZEN' as const,
    department: 'Community Reporter',
  },
];

export async function ensureSystemSettings(): Promise<void> {
  const defaults = [
    {
      key: 'risk_weights',
      category: 'RISK_WEIGHTS' as const,
      value: DEFAULT_RISK_WEIGHTS,
      description: 'Prototype explainable risk formula weights: R = 0.30W + 0.25D + 0.20Rf + 0.15H + 0.10C',
    },
    {
      key: 'risk_thresholds',
      category: 'RISK_THRESHOLDS' as const,
      value: DEFAULT_RISK_THRESHOLDS,
      description: 'Initial engineering risk classification bands: LOW 0-24, MEDIUM 25-49, HIGH 50-74, CRITICAL 75-100',
    },
    {
      key: 'alert_rules',
      category: 'ALERT_RULES' as const,
      value: {
        highWaterPercent: 70,
        criticalWaterPercent: 85,
        offlineThresholdSec: 300,
        deduplicationEnabled: true,
        externalChannelsConfigured: false,
        channelsNote: 'In-app dashboard alerts only. No SMS, WhatsApp, Telegram, or email provider connected.',
      },
      description: 'Configurable alert triggering and deduplication rules',
    },
    {
      key: 'data_retention',
      category: 'DATA_RETENTION' as const,
      value: {
        sensorReadingDays: 180,
        auditLogDays: 365,
        imageInspectionDays: 90,
      },
      description: 'Retention policies for operational telemetry, audit logs, and inspection imagery',
    },
    {
      key: 'ai_service',
      category: 'AI_SERVICE' as const,
      value: {
        visionAdapterMode: 'SIMULATED_CLASSIFICATION',
        assistantAdapterMode: 'RULE_BASED_DEMO_ADAPTER',
        anomalyBaseline: 'RULE_PLUS_ZSCORE_V1',
        externalProviderConfigured: false,
      },
      description: 'Modular AI/ML service configuration and inference provenance transparency',
    },
  ];

  for (const item of defaults) {
    await SystemSetting.updateOne({ key: item.key }, { $setOnInsert: item }, { upsert: true });
  }
}

export async function seedDemoData(forceReset = false): Promise<{
  seeded: boolean;
  demoDeviceApiKeys?: Record<string, string>;
}> {
  await ensureSystemSettings();

  if (!env.enableDemoMode && !forceReset) {
    return { seeded: false };
  }

  const existingDemoDrains = await Drain.countDocuments({ isDemo: true });
  if (existingDemoDrains > 0 && !forceReset) {
    return { seeded: false };
  }

  if (forceReset) {
    // Strictly delete ONLY demo records; production records (isDemo: false) remain untouched
    await Promise.all([
      Drain.deleteMany({ isDemo: true }),
      Device.deleteMany({ isDemo: true }),
      SensorReading.deleteMany({ isDemo: true }),
      RiskAssessment.deleteMany({ isDemo: true }),
      Alert.deleteMany({ isDemo: true }),
      CitizenReport.deleteMany({ isDemo: true }),
      InspectionTask.deleteMany({ isDemo: true }),
      ImageInspection.deleteMany({ isDemo: true }),
      Notification.deleteMany({ isDemo: true }),
    ]);
  }

  // Seed demo users (dev password configurable via env, random if unset)
  const demoPass = process.env.DEMO_ADMIN_PASSWORD && process.env.DEMO_ADMIN_PASSWORD !== 'CHANGE_ME_DEMO_ADMIN_PASS'
    ? process.env.DEMO_ADMIN_PASSWORD
    : crypto.randomBytes(32).toString('hex');
  const passwordHash = await bcrypt.hash(demoPass, env.bcryptRounds);

  const userMap: Record<string, any> = {};
  for (const acct of DEMO_ACCOUNTS_METADATA) {
    let user = await User.findOne({ email: acct.email });
    if (!user) {
      user = await User.create({
        ...acct,
        passwordHash,
        isActive: true,
        isDemo: true,
      });
    }
    userMap[acct.role] = user;
  }

  // Clearly labelled DEMONSTRATION coordinates (illustrative urban points, NOT real municipal drainage survey data)
  const drainConfigs = [
    {
      drainId: 'DRN-DEMO-001',
      name: 'Demo Corridor A - Outer Ring Underpass Culvert',
      zone: 'Zone East (Demo)',
      ward: 'Demo Ward 14',
      address: 'Illustrative Demo Node 01 - East Arterial Underpass',
      coords: [77.6412, 12.9718] as [number, number],
      depthCm: 160,
      warningLevelCm: 105,
      criticalLevelCm: 135,
      historicalVulnerabilityScore: 84,
      deviceId: 'DRAIN-ESP32-001',
      hardwareType: 'ESP32_DEVKIT_V1' as const,
      scenario: 'CRITICAL' as const,
      description: 'Low-lying roadway culvert demonstration node experiencing rapid accumulation and slow recession.',
    },
    {
      drainId: 'DRN-DEMO-002',
      name: 'Demo Corridor B - Market Junction Storm Drain',
      zone: 'Zone Central (Demo)',
      ward: 'Demo Ward 08',
      address: 'Illustrative Demo Node 02 - Commercial Market Junction',
      coords: [77.5946, 12.9716] as [number, number],
      depthCm: 150,
      warningLevelCm: 95,
      criticalLevelCm: 125,
      historicalVulnerabilityScore: 68,
      deviceId: 'DRAIN-ESP32-002',
      hardwareType: 'ESP32_DEVKIT_V1' as const,
      scenario: 'HIGH' as const,
      description: 'High-footfall commercial junction demonstration node prone to surface litter near inlet grates.',
    },
    {
      drainId: 'DRN-DEMO-003',
      name: 'Demo Corridor C - Tech Park Collector Channel',
      zone: 'Zone South (Demo)',
      ward: 'Demo Ward 22',
      address: 'Illustrative Demo Node 03 - South Collector Channel',
      coords: [77.6101, 12.9352] as [number, number],
      depthCm: 180,
      warningLevelCm: 115,
      criticalLevelCm: 145,
      historicalVulnerabilityScore: 46,
      deviceId: 'DRAIN-ESP32-003',
      hardwareType: 'ESP32_S3' as const,
      scenario: 'MEDIUM' as const,
      description: 'Secondary urban collector channel demonstration node with moderate storm runoff.',
    },
    {
      drainId: 'DRN-DEMO-004',
      name: 'Demo Corridor D - Civic Park Outfall Basin',
      zone: 'Zone North (Demo)',
      ward: 'Demo Ward 04',
      address: 'Illustrative Demo Node 04 - North Civic Outfall',
      coords: [77.5806, 13.0068] as [number, number],
      depthCm: 150,
      warningLevelCm: 95,
      criticalLevelCm: 125,
      historicalVulnerabilityScore: 22,
      deviceId: 'DRAIN-ESP32-004',
      hardwareType: 'ESP32_DEVKIT_V1' as const,
      scenario: 'LOW' as const,
      description: 'Well-maintained perimeter outfall demonstration node showing normal drainage flow.',
    },
    {
      drainId: 'DRN-DEMO-005',
      name: 'Demo Corridor E - West Depot Feeder Drain',
      zone: 'Zone West (Demo)',
      ward: 'Demo Ward 19',
      address: 'Illustrative Demo Node 05 - West Transit Depot',
      coords: [77.5514, 12.9612] as [number, number],
      depthCm: 140,
      warningLevelCm: 90,
      criticalLevelCm: 118,
      historicalVulnerabilityScore: 55,
      deviceId: 'DRAIN-ESP32-005',
      hardwareType: 'ESP32_DEVKIT_V1' as const,
      scenario: 'OFFLINE' as const,
      description: 'Demonstration node illustrating offline sensor handling when ESP32 heartbeat expires.',
    },
    {
      drainId: 'DRN-DEMO-006',
      name: 'Demo Corridor F - Newly Commissioned Sector Drain',
      zone: 'Zone South (Demo)',
      ward: 'Demo Ward 25',
      address: 'Illustrative Demo Node 06 - Uninstrumented Commissioning Node',
      coords: [77.6245, 12.9121] as [number, number],
      depthCm: 150,
      warningLevelCm: 95,
      criticalLevelCm: 125,
      historicalVulnerabilityScore: null,
      deviceId: 'DRAIN-ESP32-006',
      hardwareType: 'ESP32_S3' as const,
      scenario: 'INSUFFICIENT_DATA' as const,
      description: 'Commissioning demonstration node with missing sensor telemetry to verify INSUFFICIENT DATA safeguards.',
    },
  ];

  const now = Date.now();
  const createdDrains: Record<string, any> = {};
  const demoDeviceApiKeys: Record<string, string> = {};

  for (const cfg of drainConfigs) {
    const drain = await Drain.create({
      drainId: cfg.drainId,
      name: cfg.name,
      zone: cfg.zone,
      ward: cfg.ward,
      address: cfg.address,
      location: { type: 'Point', coordinates: cfg.coords },
      coordinateProvenance: 'DEMO_COORDINATES',
      depthCm: cfg.depthCm,
      warningLevelCm: cfg.warningLevelCm,
      criticalLevelCm: cfg.criticalLevelCm,
      historicalVulnerabilityScore: cfg.historicalVulnerabilityScore,
      latestRiskCategory: 'INSUFFICIENT_DATA',
      latestRiskScore: null,
      provenance: 'DEMO_SIMULATED',
      isDemo: true,
      description: cfg.description,
    });

    const rawApiKey = `dc_demo_${crypto.createHash('sha256').update(cfg.deviceId).digest('hex').slice(0, 24)}`;
    demoDeviceApiKeys[cfg.deviceId] = rawApiKey;

    const isOffline = cfg.scenario === 'OFFLINE';
    const isInsufficient = cfg.scenario === 'INSUFFICIENT_DATA';
    const lastSeenAt = isInsufficient
      ? null
      : isOffline
        ? new Date(now - 3 * 60 * 60 * 1000) // 3 hours ago
        : new Date(now - 45 * 1000); // 45s ago

    const device = await Device.create({
      deviceId: cfg.deviceId,
      name: `${cfg.deviceId} (${cfg.zone})`,
      hardwareType: cfg.hardwareType,
      drainRef: drain._id,
      drainCode: drain.drainId,
      apiKeyHash: hashDeviceApiKey(rawApiKey),
      apiKeyPrefix: rawApiKey.slice(0, 12),
      calibration: {
        sensorMountHeightCm: cfg.depthCm,
        invertUltrasonicDistance: true,
        rainDryBaseline: 4095,
        rainWetBaseline: 800,
        measurementMethodNote:
          'JSN-SR04T mounted at drain crown. Water depth = mountHeightCm - ultrasonicDistanceCm. Rain ADC is an uncalibrated wetness proxy (not mm).',
      },
      firmwareVersion: '1.2.0-esp32',
      status: isOffline || isInsufficient ? 'OFFLINE' : 'ONLINE',
      lastSeenAt,
      heartbeatIntervalSec: 60,
      offlineThresholdSec: 300,
      provenance: 'DEMO_SIMULATED',
      isDemo: true,
    });

    createdDrains[cfg.drainId] = { drain, device, cfg };

    // Generate 12 historical points (every 2 hours over past 24h) for nodes with data
    if (!isInsufficient) {
      const readingsToInsert = [];
      let latestReading: any = null;

      for (let i = 11; i >= 0; i--) {
        const ts = new Date((isOffline ? now - 3 * 60 * 60 * 1000 : now) - i * 2 * 60 * 60 * 1000);
        const progress = (11 - i) / 11;

        let targetFill = 22;
        let rainRaw = 3850;
        let abnormality = 8;

        if (cfg.scenario === 'CRITICAL') {
          targetFill = 48 + progress * 41; // rises from 48% to ~89%
          rainRaw = Math.round(2400 - progress * 1450); // gets heavily wet (~950)
          abnormality = 86;
        } else if (cfg.scenario === 'HIGH') {
          targetFill = 35 + progress * 34; // rises to ~69%
          rainRaw = Math.round(3100 - progress * 1400); // moderate wet (~1700)
          abnormality = 62;
        } else if (cfg.scenario === 'MEDIUM') {
          targetFill = 28 + Math.sin(progress * Math.PI) * 20; // ~36-48%
          rainRaw = Math.round(3400 - progress * 700);
          abnormality = 34;
        } else if (cfg.scenario === 'LOW') {
          targetFill = 14 + Math.sin(progress * Math.PI) * 6;
          rainRaw = 3920;
          abnormality = 6;
        } else if (cfg.scenario === 'OFFLINE') {
          targetFill = 42 + progress * 10;
          rainRaw = 2900;
          abnormality = 28;
        }

        const waterDepth = Math.round((targetFill / 100) * cfg.depthCm * 10) / 10;
        const distanceCm = Math.max(5, Math.round((cfg.depthCm - waterDepth) * 10) / 10);
        const { derivedWaterDepthCm, waterFillPercent } = deriveWaterMetrics(
          distanceCm,
          device.calibration,
          cfg.depthCm
        );
        const { level: rainIndicatorLevel } = deriveRainIndicator(rainRaw, device.calibration);

        const readingDoc = {
          deviceId: device.deviceId,
          deviceRef: device._id,
          drainRef: drain._id,
          drainCode: drain.drainId,
          waterLevelDistanceCm: distanceCm,
          derivedWaterDepthCm,
          waterFillPercent,
          rainSensorRaw: rainRaw,
          rainIndicatorLevel,
          batteryVoltage: cfg.scenario === 'OFFLINE' ? 3.21 : 3.92,
          rssiDbm: cfg.scenario === 'OFFLINE' ? -89 : -62,
          anomalyFlag: cfg.scenario === 'CRITICAL' || (cfg.scenario === 'HIGH' && i < 3),
          anomalyReason:
            cfg.scenario === 'CRITICAL'
              ? 'Rapid water-level surge with slow recession behaviour (demo telemetry)'
              : cfg.scenario === 'HIGH' && i < 3
                ? 'Elevated water level trend detected (demo telemetry)'
                : undefined,
          provenance: 'DEMO_SIMULATED' as const,
          isDemo: true,
          recordedAt: ts,
        };

        readingsToInsert.push(readingDoc);
        latestReading = { ...readingDoc, abnormality };
      }

      await SensorReading.insertMany(readingsToInsert);

      const rainInfo = deriveRainIndicator(latestReading.rainSensorRaw, device.calibration);
      const citizenScore =
        cfg.scenario === 'CRITICAL' ? 85 : cfg.scenario === 'HIGH' ? 60 : cfg.scenario === 'MEDIUM' ? 25 : 0;

      const risk = calculateExplainableRisk({
        waterLevelRisk: latestReading.waterFillPercent,
        drainageAbnormality: latestReading.abnormality,
        rainfallRisk: rainInfo.rainfallRisk,
        historicalVulnerability: cfg.historicalVulnerabilityScore,
        citizenEvidence: citizenScore,
        provenance: 'DEMO_SIMULATED',
      });

      await RiskAssessment.create({
        drainRef: drain._id,
        drainCode: drain.drainId,
        score: risk.score,
        category: risk.category,
        weights: risk.weights,
        components: risk.components,
        contributions: risk.contributions,
        missingInputs: risk.missingInputs,
        explanation: risk.explanation,
        methodologyNote: risk.methodologyNote,
        provenance: 'DEMO_SIMULATED',
        isDemo: true,
        assessedAt: latestReading.recordedAt,
      });

      drain.latestRiskCategory = risk.category;
      drain.latestRiskScore = risk.score;
      drain.latestWaterDepthCm = latestReading.derivedWaterDepthCm;
      drain.latestWaterDistanceCm = latestReading.waterLevelDistanceCm;
      drain.latestRainRaw = latestReading.rainSensorRaw;
      drain.lastReadingAt = latestReading.recordedAt;
      await drain.save();
    } else {
      // Explicitly persist an INSUFFICIENT_DATA assessment for DRN-DEMO-006
      const risk = calculateExplainableRisk({
        waterLevelRisk: null,
        drainageAbnormality: null,
        rainfallRisk: null,
        historicalVulnerability: null,
        citizenEvidence: null,
        provenance: 'DEMO_SIMULATED',
      });

      await RiskAssessment.create({
        drainRef: drain._id,
        drainCode: drain.drainId,
        score: null,
        category: 'INSUFFICIENT_DATA',
        weights: risk.weights,
        components: risk.components,
        contributions: risk.contributions,
        missingInputs: risk.missingInputs,
        explanation: risk.explanation,
        methodologyNote: risk.methodologyNote,
        provenance: 'DEMO_SIMULATED',
        isDemo: true,
        assessedAt: new Date(now),
      });
    }
  }

  // Seed Demo Alerts
  const alert1 = await Alert.create({
    alertId: 'ALT-DEMO-0001',
    drainRef: createdDrains['DRN-DEMO-001'].drain._id,
    drainCode: 'DRN-DEMO-001',
    deviceId: 'DRAIN-ESP32-001',
    source: 'HIGH_RISK_ASSESSMENT',
    severity: 'CRITICAL',
    status: 'OPEN',
    title: 'Critical Waterlogging Risk at Demo Corridor A Underpass',
    explanation:
      'Prototype risk score exceeded 75/100 due to 89% drain fill, rapid upward water trend, heavy moisture indicator, and corroborating citizen report. Dispatch field verification immediately.',
    conditionKey: 'DEMO:RISK:DRN-DEMO-001',
    occurrenceCount: 3,
    lastTriggeredAt: new Date(now - 6 * 60 * 1000),
    provenance: 'DEMO_SIMULATED',
    isDemo: true,
  });

  const alert2 = await Alert.create({
    alertId: 'ALT-DEMO-0002',
    drainRef: createdDrains['DRN-DEMO-002'].drain._id,
    drainCode: 'DRN-DEMO-002',
    deviceId: 'DRAIN-ESP32-002',
    source: 'ABNORMAL_DRAINAGE',
    severity: 'HIGH',
    status: 'ACKNOWLEDGED',
    title: 'Abnormal Drainage Recession at Market Junction',
    explanation:
      'Water level climbed to 69% fill with elevated abnormality baseline. Surface debris reported nearby; field inspection recommended to check grate obstruction.',
    conditionKey: 'DEMO:ABNORMAL:DRN-DEMO-002',
    occurrenceCount: 2,
    lastTriggeredAt: new Date(now - 24 * 60 * 1000),
    acknowledgedBy: userMap['MUNICIPAL_ADMIN']._id,
    acknowledgedAt: new Date(now - 15 * 60 * 1000),
    provenance: 'DEMO_SIMULATED',
    isDemo: true,
  });

  await Alert.create({
    alertId: 'ALT-DEMO-0003',
    drainRef: createdDrains['DRN-DEMO-005'].drain._id,
    drainCode: 'DRN-DEMO-005',
    deviceId: 'DRAIN-ESP32-005',
    source: 'SENSOR_OFFLINE',
    severity: 'WARNING',
    status: 'OPEN',
    title: 'ESP32 Sensor Node Offline - DRAIN-ESP32-005',
    explanation:
      'No telemetry or heartbeat received from DRAIN-ESP32-005 for over 180 minutes. Battery voltage dropped to 3.21V on last packet.',
    conditionKey: 'DEMO:OFFLINE:DRAIN-ESP32-005',
    occurrenceCount: 1,
    lastTriggeredAt: new Date(now - 160 * 60 * 1000),
    provenance: 'DEMO_SIMULATED',
    isDemo: true,
  });

  // Seed Demo Citizen Reports
  const report1 = await CitizenReport.create({
    reportId: 'REP-DEMO-0001',
    title: 'Standing water accumulating near East Arterial Underpass grate',
    description:
      'Rainwater has been pooling along the curb beside the east underpass drain inlet for the past 40 minutes. Vehicles are slowing down in the left lane.',
    category: 'WATERLOGGING',
    drainRef: createdDrains['DRN-DEMO-001'].drain._id,
    drainCode: 'DRN-DEMO-001',
    location: { type: 'Point', coordinates: [77.6412, 12.9718] },
    locationText: 'Demo Corridor A - East Arterial Underpass',
    gpsConsentGranted: true,
    status: 'TASK_CREATED',
    reporterRef: userMap['CITIZEN']._id,
    reporterAlias: 'Verified Community Reporter',
    provenance: 'DEMO_SIMULATED',
    isDemo: true,
  });

  await CitizenReport.create({
    reportId: 'REP-DEMO-0002',
    title: 'Plastic waste and leaves covering Market Junction drain grill',
    description:
      'Significant surface debris has collected over the roadside storm grate near the market entrance after afternoon showers.',
    category: 'VISIBLE_DEBRIS',
    drainRef: createdDrains['DRN-DEMO-002'].drain._id,
    drainCode: 'DRN-DEMO-002',
    location: { type: 'Point', coordinates: [77.5946, 12.9716] },
    locationText: 'Demo Corridor B - Market Junction',
    gpsConsentGranted: false,
    status: 'UNDER_REVIEW',
    reporterRef: userMap['CITIZEN']._id,
    reporterAlias: 'Community Member',
    provenance: 'DEMO_SIMULATED',
    isDemo: true,
  });

  // Seed Demo Inspection Tasks
  const task1 = await InspectionTask.create({
    taskId: 'TSK-DEMO-0001',
    title: 'Inspect East Arterial Underpass Culvert for Flow Restriction',
    description:
      'Verify elevated ultrasonic water reading (89% fill) and citizen waterlogging report at DRN-DEMO-001. Check inlet grate clearance and downstream outfall flow.',
    priority: 'CRITICAL',
    status: 'IN_PROGRESS',
    drainRef: createdDrains['DRN-DEMO-001'].drain._id,
    drainCode: 'DRN-DEMO-001',
    relatedAlertRef: alert1._id,
    relatedReportRef: report1._id,
    assignedOfficerRef: userMap['FIELD_OFFICER']._id,
    createdByRef: userMap['MUNICIPAL_ADMIN']._id,
    inspectionNotes: [
      {
        note: 'Field unit dispatched with silt-clearance tools and mobile inspection kit.',
        authorId: userMap['MUNICIPAL_ADMIN']._id,
        authorName: userMap['MUNICIPAL_ADMIN'].name,
        createdAt: new Date(now - 18 * 60 * 1000),
      },
      {
        note: 'Arrived on site. Surface pooling confirmed near west grate; inspecting downstream chamber.',
        authorId: userMap['FIELD_OFFICER']._id,
        authorName: userMap['FIELD_OFFICER'].name,
        createdAt: new Date(now - 6 * 60 * 1000),
      },
    ],
    statusHistory: [
      {
        from: 'CREATED',
        to: 'OPEN',
        changedBy: userMap['MUNICIPAL_ADMIN']._id,
        changedByName: userMap['MUNICIPAL_ADMIN'].name,
        reason: 'Created from CRITICAL risk alert ALT-DEMO-0001',
        timestamp: new Date(now - 25 * 60 * 1000),
      },
      {
        from: 'OPEN',
        to: 'ASSIGNED',
        changedBy: userMap['MUNICIPAL_ADMIN']._id,
        changedByName: userMap['MUNICIPAL_ADMIN'].name,
        reason: 'Assigned to Zone East Rapid Inspection Unit',
        timestamp: new Date(now - 20 * 60 * 1000),
      },
      {
        from: 'ASSIGNED',
        to: 'IN_PROGRESS',
        changedBy: userMap['FIELD_OFFICER']._id,
        changedByName: userMap['FIELD_OFFICER'].name,
        reason: 'Officer arrived at site',
        timestamp: new Date(now - 8 * 60 * 1000),
      },
    ],
    provenance: 'DEMO_SIMULATED',
    isDemo: true,
  });

  report1.linkedTaskRef = task1._id as import('mongoose').Types.ObjectId;
  await report1.save();

  await InspectionTask.create({
    taskId: 'TSK-DEMO-0002',
    title: 'Clear Surface Litter & Verify Grate at Market Junction',
    description:
      'Follow up on HIGH drainage abnormality alert ALT-DEMO-0002 and verify whether surface debris is restricting storm inlet capacity.',
    priority: 'HIGH',
    status: 'ASSIGNED',
    drainRef: createdDrains['DRN-DEMO-002'].drain._id,
    drainCode: 'DRN-DEMO-002',
    relatedAlertRef: alert2._id,
    assignedOfficerRef: userMap['FIELD_OFFICER']._id,
    createdByRef: userMap['MUNICIPAL_ADMIN']._id,
    statusHistory: [
      {
        from: 'CREATED',
        to: 'OPEN',
        changedBy: userMap['MUNICIPAL_ADMIN']._id,
        changedByName: userMap['MUNICIPAL_ADMIN'].name,
        reason: 'Created from alert ALT-DEMO-0002',
        timestamp: new Date(now - 35 * 60 * 1000),
      },
      {
        from: 'OPEN',
        to: 'ASSIGNED',
        changedBy: userMap['MUNICIPAL_ADMIN']._id,
        changedByName: userMap['MUNICIPAL_ADMIN'].name,
        reason: 'Queued for field officer shift',
        timestamp: new Date(now - 30 * 60 * 1000),
      },
    ],
    provenance: 'DEMO_SIMULATED',
    isDemo: true,
  });

  await InspectionTask.create({
    taskId: 'TSK-DEMO-0003',
    title: 'Battery & LoRa/Wi-Fi Power Check for DRAIN-ESP32-005',
    description:
      'Sensor node went offline after voltage dipped to 3.21V. Inspect solar/battery enclosure and verify JSN-SR04T Echo 3.3V divider.',
    priority: 'MEDIUM',
    status: 'OPEN',
    drainRef: createdDrains['DRN-DEMO-005'].drain._id,
    drainCode: 'DRN-DEMO-005',
    createdByRef: userMap['TECHNICAL_OPERATOR']._id,
    statusHistory: [
      {
        from: 'CREATED',
        to: 'OPEN',
        changedBy: userMap['TECHNICAL_OPERATOR']._id,
        changedByName: userMap['TECHNICAL_OPERATOR'].name,
        reason: 'Triggered by offline telemetry alert',
        timestamp: new Date(now - 120 * 60 * 1000),
      },
    ],
    provenance: 'DEMO_SIMULATED',
    isDemo: true,
  });

  // Seed Demo Image Inspection entry (clearly marked SIMULATED CLASSIFICATION)
  await ImageInspection.create({
    inspectionId: 'IMG-DEMO-0001',
    drainRef: createdDrains['DRN-DEMO-002'].drain._id,
    drainCode: 'DRN-DEMO-002',
    uploadedByRef: userMap['FIELD_OFFICER']._id,
    imageUrl: '',
    originalFilename: 'demo_market_grate_debris.jpg',
    mimeType: 'image/jpeg',
    fileSizeBytes: 245120,
    predictedLabel: 'Visible Garbage or Debris',
    confidence: 0.74,
    isSimulatedInference: true,
    inferenceModeLabel: 'SIMULATED CLASSIFICATION',
    explanation:
      'SIMULATED CLASSIFICATION (OpenCV heuristic demo adapter): Elevated edge texture and colour variance consistent with surface debris around grate. Not from a validated deep-learning model.',
    caveat:
      'Visible surface debris is not proof of underground drainage blockage. Physical field inspection is required.',
    preprocessingMetrics: {
      width: 1280,
      height: 720,
      meanBrightness: 118.4,
      edgeDensity: 0.24,
      waterSurfaceIndex: 0.18,
      debrisTextureIndex: 0.68,
    },
    manualVerificationStatus: 'PENDING',
    provenance: 'DEMO_SIMULATED',
    isDemo: true,
  });

  // Seed Notifications & Audit Log
  await Notification.insertMany([
    {
      targetRoles: ['SUPER_ADMIN', 'MUNICIPAL_ADMIN', 'FIELD_OFFICER', 'TECHNICAL_OPERATOR'],
      title: '[CRITICAL] Critical Risk at DRN-DEMO-001',
      message: 'Prototype risk reached CRITICAL band at Demo Corridor A Underpass. Inspection task TSK-DEMO-0001 is in progress.',
      type: 'ALERT',
      severity: 'CRITICAL',
      link: '/alerts',
      isDemo: true,
    },
    {
      targetRoles: ['SUPER_ADMIN', 'MUNICIPAL_ADMIN', 'TECHNICAL_OPERATOR'],
      title: '[WARNING] ESP32 Node DRAIN-ESP32-005 Offline',
      message: 'Device last seen 3 hours ago. Check battery enclosure.',
      type: 'ALERT',
      severity: 'WARNING',
      link: '/drain-intelligence',
      isDemo: true,
    },
  ]);

  await AuditLog.create({
    action: forceReset ? 'DEMO_DATA_RESET' : 'DEMO_DATA_INITIALIZED',
    actorEmail: 'system@draincast.local',
    actorRole: 'SYSTEM',
    targetType: 'SYSTEM',
    summary: forceReset
      ? 'Authorised demo data reset completed (production records preserved).'
      : 'Initial demonstration dataset loaded with DEMO_SIMULATED provenance labels.',
    outcome: 'SUCCESS',
  });

  return { seeded: true, demoDeviceApiKeys };
}
