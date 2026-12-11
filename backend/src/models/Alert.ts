import mongoose, { Schema, Document, Types } from 'mongoose';
import {
  ALERT_SEVERITIES,
  ALERT_SOURCES,
  AlertSeverity,
  AlertSource,
  DATA_PROVENANCE,
  DataProvenance,
} from '../types/common';

export type AlertStatus = 'OPEN' | 'ACKNOWLEDGED' | 'ASSIGNED' | 'RESOLVED';

export interface IAlert extends Document {
  alertId: string;
  drainRef?: Types.ObjectId;
  drainCode?: string;
  deviceId?: string;
  source: AlertSource;
  severity: AlertSeverity;
  status: AlertStatus;
  title: string;
  explanation: string;
  conditionKey: string;
  occurrenceCount: number;
  lastTriggeredAt: Date;
  acknowledgedBy?: Types.ObjectId;
  acknowledgedAt?: Date;
  assignedTo?: Types.ObjectId;
  resolvedBy?: Types.ObjectId;
  resolvedAt?: Date;
  resolutionNote?: string;
  provenance: DataProvenance;
  isDemo: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const AlertSchema = new Schema<IAlert>(
  {
    alertId: { type: String, required: true, unique: true, index: true },
    drainRef: { type: Schema.Types.ObjectId, ref: 'Drain', index: true },
    drainCode: { type: String, uppercase: true, trim: true, index: true },
    deviceId: { type: String, uppercase: true, trim: true },
    source: { type: String, enum: ALERT_SOURCES, required: true, index: true },
    severity: { type: String, enum: ALERT_SEVERITIES, required: true, index: true },
    status: {
      type: String,
      enum: ['OPEN', 'ACKNOWLEDGED', 'ASSIGNED', 'RESOLVED'],
      default: 'OPEN',
      index: true,
    },
    title: { type: String, required: true, trim: true, maxlength: 180 },
    explanation: { type: String, required: true, maxlength: 1000 },
    conditionKey: { type: String, required: true },
    occurrenceCount: { type: Number, default: 1, min: 1 },
    lastTriggeredAt: { type: Date, default: Date.now },
    acknowledgedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    acknowledgedAt: { type: Date },
    assignedTo: { type: Schema.Types.ObjectId, ref: 'User' },
    resolvedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    resolvedAt: { type: Date },
    resolutionNote: { type: String, maxlength: 500 },
    provenance: { type: String, enum: DATA_PROVENANCE, required: true, default: 'AI_ANALYSIS' },
    isDemo: { type: Boolean, default: false, index: true },
  },
  { timestamps: true }
);

AlertSchema.index({ conditionKey: 1, status: 1 });
AlertSchema.index(
  { conditionKey: 1 },
  {
    unique: true,
    partialFilterExpression: { status: { $in: ['OPEN', 'ACKNOWLEDGED', 'ASSIGNED'] } },
  }
);
AlertSchema.index({ isDemo: 1, createdAt: -1 });

export const Alert = mongoose.model<IAlert>('Alert', AlertSchema);
