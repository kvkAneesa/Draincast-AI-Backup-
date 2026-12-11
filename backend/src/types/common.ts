export const USER_ROLES = [
  'SUPER_ADMIN',
  'MUNICIPAL_ADMIN',
  'FIELD_OFFICER',
  'CITIZEN',
  'TECHNICAL_OPERATOR',
] as const;

export type UserRole = (typeof USER_ROLES)[number];

export const DATA_PROVENANCE = [
  'DEMO_SIMULATED',
  'IOT_DEVICE',
  'EXTERNAL_SOURCE',
  'USER_SUBMITTED',
  'AI_ANALYSIS',
] as const;

export type DataProvenance = (typeof DATA_PROVENANCE)[number];

export const RISK_CATEGORIES = [
  'LOW',
  'MEDIUM',
  'HIGH',
  'CRITICAL',
  'INSUFFICIENT_DATA',
] as const;

export type RiskCategory = (typeof RISK_CATEGORIES)[number];

export const TASK_STATUSES = [
  'OPEN',
  'ASSIGNED',
  'IN_PROGRESS',
  'FIELD_VERIFIED',
  'RESOLVED',
  'CLOSED',
] as const;

export type TaskStatus = (typeof TASK_STATUSES)[number];

export const ALERT_SOURCES = [
  'HIGH_WATER_LEVEL',
  'ABNORMAL_DRAINAGE',
  'SENSOR_OFFLINE',
  'DATA_FRESHNESS',
  'CITIZEN_REPORT',
  'IMAGE_INSPECTION',
  'HIGH_RISK_ASSESSMENT',
] as const;

export type AlertSource = (typeof ALERT_SOURCES)[number];

export const ALERT_SEVERITIES = ['INFO', 'WARNING', 'HIGH', 'CRITICAL'] as const;
export type AlertSeverity = (typeof ALERT_SEVERITIES)[number];

export const IMAGE_LABELS = [
  'Normal Drain Appearance',
  'Visible Garbage or Debris',
  'Visible Standing Water',
  'Visible Overflow Indicator',
  'Other',
  'Uncertain / Insufficient Evidence',
] as const;

export type ImageLabel = (typeof IMAGE_LABELS)[number];

export const REPORT_CATEGORIES = [
  'WATERLOGGING',
  'VISIBLE_OVERFLOW',
  'VISIBLE_DEBRIS',
  'SUSPECTED_OBSTRUCTION',
  'DAMAGED_INFRASTRUCTURE',
  'OTHER',
] as const;

export type ReportCategory = (typeof REPORT_CATEGORIES)[number];

export interface AuthUserPayload {
  userId: string;
  email: string;
  role: UserRole;
  name: string;
  tokenVersion?: number;
}
