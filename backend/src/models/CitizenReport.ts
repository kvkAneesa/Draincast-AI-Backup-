import mongoose, { Schema, Document, Types } from 'mongoose';
import { DATA_PROVENANCE, DataProvenance, REPORT_CATEGORIES, ReportCategory } from '../types/common';

export type ReportStatus = 'SUBMITTED' | 'UNDER_REVIEW' | 'TASK_CREATED' | 'RESOLVED' | 'DISMISSED';

export interface ICitizenReport extends Document {
  reportId: string;
  title: string;
  description: string;
  category: ReportCategory;
  drainRef?: Types.ObjectId;
  drainCode?: string;
  location: {
    type: 'Point';
    coordinates: [number, number];
  };
  locationText: string;
  gpsConsentGranted: boolean;
  photoUrl?: string;
  status: ReportStatus;
  reporterRef?: Types.ObjectId;
  reporterAlias: string;
  reporterContactPrivate?: string;
  linkedTaskRef?: Types.ObjectId;
  provenance: DataProvenance;
  isDemo: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const CitizenReportSchema = new Schema<ICitizenReport>(
  {
    reportId: { type: String, required: true, unique: true, index: true },
    title: { type: String, required: true, trim: true, minlength: 4, maxlength: 160 },
    description: { type: String, required: true, trim: true, minlength: 10, maxlength: 1500 },
    category: { type: String, enum: REPORT_CATEGORIES, required: true, index: true },
    drainRef: { type: Schema.Types.ObjectId, ref: 'Drain', index: true },
    drainCode: { type: String, uppercase: true, trim: true, index: true },
    location: {
      type: { type: String, enum: ['Point'], required: true, default: 'Point' },
      coordinates: { type: [Number], required: true },
    },
    locationText: { type: String, required: true, trim: true, maxlength: 240 },
    gpsConsentGranted: { type: Boolean, default: false },
    photoUrl: { type: String },
    status: {
      type: String,
      enum: ['SUBMITTED', 'UNDER_REVIEW', 'TASK_CREATED', 'RESOLVED', 'DISMISSED'],
      default: 'SUBMITTED',
      index: true,
    },
    reporterRef: { type: Schema.Types.ObjectId, ref: 'User', select: false },
    reporterAlias: { type: String, default: 'Community Member' },
    reporterContactPrivate: { type: String, select: false },
    linkedTaskRef: { type: Schema.Types.ObjectId, ref: 'InspectionTask' },
    provenance: { type: String, enum: DATA_PROVENANCE, required: true, default: 'USER_SUBMITTED' },
    isDemo: { type: Boolean, default: false, index: true },
  },
  { timestamps: true }
);

CitizenReportSchema.index({ location: '2dsphere' });
CitizenReportSchema.index({ isDemo: 1, createdAt: -1 });

export const CitizenReport = mongoose.model<ICitizenReport>('CitizenReport', CitizenReportSchema);
