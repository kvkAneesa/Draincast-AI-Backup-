import mongoose, { Schema, Document, Types } from 'mongoose';
import { DATA_PROVENANCE, DataProvenance, TASK_STATUSES, TaskStatus } from '../types/common';

export interface ITaskNote {
  note: string;
  authorId: Types.ObjectId;
  authorName: string;
  createdAt: Date;
}

export interface ITaskStatusChange {
  from: TaskStatus | 'CREATED';
  to: TaskStatus;
  changedBy: Types.ObjectId;
  changedByName: string;
  reason?: string;
  timestamp: Date;
}

export interface IInspectionTask extends Document {
  taskId: string;
  title: string;
  description: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  status: TaskStatus;
  drainRef?: Types.ObjectId;
  drainCode?: string;
  relatedAlertRef?: Types.ObjectId;
  relatedReportRef?: Types.ObjectId;
  assignedOfficerRef?: Types.ObjectId;
  createdByRef: Types.ObjectId;
  inspectionNotes: ITaskNote[];
  verificationPhotos: string[];
  resolutionRemarks?: string;
  completedAt?: Date;
  statusHistory: ITaskStatusChange[];
  provenance: DataProvenance;
  isDemo: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const InspectionTaskSchema = new Schema<IInspectionTask>(
  {
    taskId: { type: String, required: true, unique: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 180 },
    description: { type: String, required: true, trim: true, maxlength: 1500 },
    priority: { type: String, enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'], default: 'MEDIUM', index: true },
    status: { type: String, enum: TASK_STATUSES, default: 'OPEN', index: true },
    drainRef: { type: Schema.Types.ObjectId, ref: 'Drain', index: true },
    drainCode: { type: String, uppercase: true, trim: true, index: true },
    relatedAlertRef: { type: Schema.Types.ObjectId, ref: 'Alert' },
    relatedReportRef: { type: Schema.Types.ObjectId, ref: 'CitizenReport' },
    assignedOfficerRef: { type: Schema.Types.ObjectId, ref: 'User', index: true },
    createdByRef: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    inspectionNotes: [
      {
        note: { type: String, required: true, maxlength: 1000 },
        authorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
        authorName: { type: String, required: true },
        createdAt: { type: Date, default: Date.now },
      },
    ],
    verificationPhotos: { type: [String], default: [] },
    resolutionRemarks: { type: String, maxlength: 1000 },
    completedAt: { type: Date },
    statusHistory: [
      {
        from: { type: String, required: true },
        to: { type: String, enum: TASK_STATUSES, required: true },
        changedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
        changedByName: { type: String, required: true },
        reason: { type: String, maxlength: 400 },
        timestamp: { type: Date, default: Date.now },
      },
    ],
    provenance: { type: String, enum: DATA_PROVENANCE, required: true, default: 'USER_SUBMITTED' },
    isDemo: { type: Boolean, default: false, index: true },
  },
  { timestamps: true }
);

InspectionTaskSchema.index({ isDemo: 1, status: 1, priority: 1 });

export const InspectionTask = mongoose.model<IInspectionTask>('InspectionTask', InspectionTaskSchema);
