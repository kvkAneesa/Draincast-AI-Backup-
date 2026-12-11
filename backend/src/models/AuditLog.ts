import mongoose, { Schema, Document, Types } from 'mongoose';

export interface IAuditLog extends Document {
  action: string;
  actorRef?: Types.ObjectId;
  actorEmail: string;
  actorRole: string;
  targetType: string;
  targetId?: string;
  summary: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string;
  userAgent?: string;
  outcome: 'SUCCESS' | 'DENIED' | 'ERROR';
  createdAt: Date;
}

const AuditLogSchema = new Schema<IAuditLog>(
  {
    action: { type: String, required: true, index: true },
    actorRef: { type: Schema.Types.ObjectId, ref: 'User', index: true },
    actorEmail: { type: String, required: true },
    actorRole: { type: String, required: true },
    targetType: { type: String, required: true, index: true },
    targetId: { type: String },
    summary: { type: String, required: true, maxlength: 500 },
    metadata: { type: Schema.Types.Mixed },
    ipAddress: { type: String },
    userAgent: { type: String },
    outcome: { type: String, enum: ['SUCCESS', 'DENIED', 'ERROR'], default: 'SUCCESS', index: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

AuditLogSchema.index({ createdAt: -1 });

export const AuditLog = mongoose.model<IAuditLog>('AuditLog', AuditLogSchema);
