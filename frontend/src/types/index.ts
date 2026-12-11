export type UserRole =
  | 'SUPER_ADMIN'
  | 'MUNICIPAL_ADMIN'
  | 'FIELD_OFFICER'
  | 'CITIZEN'
  | 'TECHNICAL_OPERATOR';

export type DataProvenance =
  | 'DEMO_SIMULATED'
  | 'IOT_DEVICE'
  | 'EXTERNAL_SOURCE'
  | 'USER_SUBMITTED'
  | 'AI_ANALYSIS';

export type RiskCategory = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' | 'INSUFFICIENT_DATA';

export type TaskStatus =
  | 'OPEN'
  | 'ASSIGNED'
  | 'IN_PROGRESS'
  | 'FIELD_VERIFIED'
  | 'RESOLVED'
  | 'CLOSED';

export type DataMode = 'all' | 'demo' | 'production';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  department?: string;
  phone?: string;
  isDemo?: boolean;
  lastLoginAt?: string;
}

export interface DrainAsset {
  id: string;
  _id?: string;
  drainId: string;
  name: string;
  zone: string;
  ward: string;
  address: string;
  location: {
    type: 'Point';
    coordinates: [number, number]; // [lng, lat]
  };
  coordinateProvenance: 'DEMO_COORDINATES' | 'CONFIGURED_FIELD_COORDINATES';
  depthCm: number;
  warningLevelCm: number;
  criticalLevelCm: number;
  historicalVulnerabilityScore: number | null;
  latestRiskCategory: RiskCategory;
  latestRiskScore: number | null;
  latestWaterDepthCm: number | null;
  latestWaterDistanceCm: number | null;
  latestRainRaw: number | null;
  lastReadingAt: string | null;
  provenance: DataProvenance;
  isDemo: boolean;
  description?: string;
  connectivity?: 'ONLINE' | 'OFFLINE' | 'MAINTENANCE' | 'UNASSIGNED';
  device?: {
    id: string;
    deviceId: string;
    hardwareType: 'ESP32_DEVKIT_V1' | 'ESP32_S3';
    status: string;
    lastSeenAt: string | null;
    offlineThresholdSec: number;
    calibration: {
      sensorMountHeightCm: number;
      invertUltrasonicDistance: boolean;
      rainDryBaseline: number;
      rainWetBaseline: number;
      measurementMethodNote: string;
    };
  } | null;
}

export interface SensorReadingItem {
  _id: string;
  deviceId: string;
  drainCode?: string;
  waterLevelDistanceCm: number;
  derivedWaterDepthCm: number | null;
  waterFillPercent: number | null;
  rainSensorRaw: number;
  rainIndicatorLevel: string;
  batteryVoltage?: number;
  rssiDbm?: number;
  anomalyFlag: boolean;
  anomalyReason?: string;
  provenance: DataProvenance;
  isDemo: boolean;
  recordedAt: string;
}

export interface RiskAssessmentItem {
  _id?: string;
  drainCode?: string;
  score: number | null;
  category: RiskCategory;
  weights: { W: number; D: number; Rf: number; H: number; C: number };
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

export interface AlertItem {
  _id: string;
  alertId: string;
  drainCode?: string;
  deviceId?: string;
  source: string;
  severity: 'INFO' | 'WARNING' | 'HIGH' | 'CRITICAL';
  status: 'OPEN' | 'ACKNOWLEDGED' | 'ASSIGNED' | 'RESOLVED';
  title: string;
  explanation: string;
  occurrenceCount: number;
  lastTriggeredAt: string;
  acknowledgedBy?: { name: string; role: string };
  assignedTo?: { _id?: string; name: string; role: string };
  resolvedBy?: { name: string; role: string };
  resolutionNote?: string;
  provenance: DataProvenance;
  isDemo: boolean;
  createdAt: string;
}

export interface InspectionTaskItem {
  _id: string;
  taskId: string;
  title: string;
  description: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  status: TaskStatus;
  drainCode?: string;
  relatedAlertRef?: { alertId: string; severity: string; title: string };
  relatedReportRef?: { reportId: string; title: string; category: string };
  assignedOfficerRef?: { _id: string; name: string; email: string; department?: string };
  createdByRef?: { name: string; role: string };
  inspectionNotes: Array<{ note: string; authorName: string; createdAt: string }>;
  verificationPhotos: string[];
  resolutionRemarks?: string;
  completedAt?: string;
  statusHistory: Array<{
    from: string;
    to: string;
    changedByName: string;
    reason?: string;
    timestamp: string;
  }>;
  provenance: DataProvenance;
  isDemo: boolean;
  createdAt: string;
}

export interface CitizenReportItem {
  _id: string;
  reportId: string;
  title: string;
  description: string;
  category: string;
  drainCode?: string;
  location: { type: 'Point'; coordinates: [number, number] };
  locationText: string;
  gpsConsentGranted: boolean;
  photoUrl?: string;
  status: string;
  reporterAlias: string;
  provenance: DataProvenance;
  isDemo: boolean;
  createdAt: string;
}

export interface ImageInspectionItem {
  _id: string;
  inspectionId: string;
  drainCode?: string;
  imageUrl: string;
  originalFilename: string;
  mimeType: string;
  fileSizeBytes: number;
  predictedLabel: string;
  confidence: number | null;
  isSimulatedInference: boolean;
  inferenceModeLabel: string;
  explanation: string;
  caveat: string;
  preprocessingMetrics?: {
    width: number;
    height: number;
    meanBrightness: number;
    edgeDensity: number;
    waterSurfaceIndex: number;
    debrisTextureIndex: number;
  };
  manualVerificationStatus: 'PENDING' | 'CONFIRMED' | 'OVERRIDDEN' | 'REJECTED';
  manualVerificationLabel?: string;
  verificationNote?: string;
  provenance: DataProvenance;
  isDemo: boolean;
  createdAt: string;
}

export type AssistantAnswerMode =
  | 'GREETING'
  | 'CONVERSATIONAL'
  | 'RAG_ANSWER'
  | 'LIVE_DATA_ANSWER'
  | 'MIXED_EVIDENCE_ANSWER'
  | 'INSUFFICIENT_EVIDENCE'
  | 'OUT_OF_SCOPE'
  | 'FALLBACK'
  | 'SECURITY_GUARDRAIL';

export type AssistantIntent =
  | 'greeting'
  | 'conversational'
  | 'project_knowledge'
  | 'live_operational'
  | 'mixed_operational_knowledge'
  | 'followup'
  | 'out_of_scope'
  | 'security_violation';

export interface AssistantSourceReference {
  title: string;
  section: string;
  sourcePath: string;
  snippet: string;
  relevanceScore: number;
}

export interface AssistantQueryResponse {
  answer: string;
  provider?: string;
  mode: 'EXTERNAL_AI' | 'RULE_BASED_DEMO_ADAPTER';
  answerMode?: AssistantAnswerMode;
  intent?: AssistantIntent;
  retrievalMethod?: 'none' | 'bm25_lexical';
  retrievalPerformed?: boolean;
  knowledgeScope?: string;
  sources?: AssistantSourceReference[];
  referencedMetrics?: string[];
  disclaimer: string;
}
