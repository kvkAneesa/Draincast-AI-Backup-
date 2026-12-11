import mongoose, { Schema, Document, Types } from 'mongoose';
import { DATA_PROVENANCE, DataProvenance, IMAGE_LABELS, ImageLabel } from '../types/common';

export type ManualVerificationStatus = 'PENDING' | 'CONFIRMED' | 'OVERRIDDEN' | 'REJECTED';

export interface IImageInspection extends Document {
  inspectionId: string;
  drainRef?: Types.ObjectId;
  drainCode?: string;
  uploadedByRef: Types.ObjectId;
  imageUrl: string;
  originalFilename: string;
  mimeType: string;
  fileSizeBytes: number;
  predictedLabel: ImageLabel;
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
  manualVerificationStatus: ManualVerificationStatus;
  manualVerificationLabel?: ImageLabel;
  verifiedByRef?: Types.ObjectId;
  verifiedAt?: Date;
  verificationNote?: string;
  provenance: DataProvenance;
  isDemo: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const ImageInspectionSchema = new Schema<IImageInspection>(
  {
    inspectionId: { type: String, required: true, unique: true, index: true },
    drainRef: { type: Schema.Types.ObjectId, ref: 'Drain', index: true },
    drainCode: { type: String, uppercase: true, trim: true, index: true },
    uploadedByRef: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    imageUrl: { type: String, default: '' },
    originalFilename: { type: String, required: true },
    mimeType: { type: String, required: true },
    fileSizeBytes: { type: Number, required: true },
    predictedLabel: { type: String, enum: IMAGE_LABELS, required: true },
    confidence: { type: Number, min: 0, max: 1, default: null },
    isSimulatedInference: { type: Boolean, required: true, default: true },
    inferenceModeLabel: { type: String, required: true, default: 'SIMULATED CLASSIFICATION' },
    explanation: { type: String, required: true },
    caveat: {
      type: String,
      default:
        'Visual evidence of surface debris or standing water does not constitute proof of underground drainage blockage. Field verification is required.',
    },
    preprocessingMetrics: {
      width: Number,
      height: Number,
      meanBrightness: Number,
      edgeDensity: Number,
      waterSurfaceIndex: Number,
      debrisTextureIndex: Number,
    },
    manualVerificationStatus: {
      type: String,
      enum: ['PENDING', 'CONFIRMED', 'OVERRIDDEN', 'REJECTED'],
      default: 'PENDING',
      index: true,
    },
    manualVerificationLabel: { type: String, enum: IMAGE_LABELS },
    verifiedByRef: { type: Schema.Types.ObjectId, ref: 'User' },
    verifiedAt: { type: Date },
    verificationNote: { type: String, maxlength: 500 },
    provenance: { type: String, enum: DATA_PROVENANCE, required: true, default: 'AI_ANALYSIS' },
    isDemo: { type: Boolean, default: false, index: true },
  },
  { timestamps: true }
);

export const ImageInspection = mongoose.model<IImageInspection>('ImageInspection', ImageInspectionSchema);
