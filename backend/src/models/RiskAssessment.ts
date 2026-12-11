import mongoose, { Schema, Document, Types } from 'mongoose';
import { DATA_PROVENANCE, DataProvenance, RISK_CATEGORIES, RiskCategory } from '../types/common';

export interface IRiskAssessment extends Document {
  drainRef: Types.ObjectId;
  drainCode: string;
  score: number | null;
  category: RiskCategory;
  weights: {
    W: number;
    D: number;
    Rf: number;
    H: number;
    C: number;
  };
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
  isDemo: boolean;
  assessedAt: Date;
  createdAt: Date;
}

const RiskAssessmentSchema = new Schema<IRiskAssessment>(
  {
    drainRef: { type: Schema.Types.ObjectId, ref: 'Drain', required: true, index: true },
    drainCode: { type: String, required: true, uppercase: true, index: true },
    score: { type: Number, min: 0, max: 100, default: null },
    category: { type: String, enum: RISK_CATEGORIES, required: true, index: true },
    weights: {
      W: { type: Number, default: 0.3 },
      D: { type: Number, default: 0.25 },
      Rf: { type: Number, default: 0.2 },
      H: { type: Number, default: 0.15 },
      C: { type: Number, default: 0.1 },
    },
    components: {
      W: { type: Number, default: null },
      D: { type: Number, default: null },
      Rf: { type: Number, default: null },
      H: { type: Number, default: null },
      C: { type: Number, default: null },
    },
    contributions: {
      W: { type: Number, default: null },
      D: { type: Number, default: null },
      Rf: { type: Number, default: null },
      H: { type: Number, default: null },
      C: { type: Number, default: null },
    },
    missingInputs: { type: [String], default: [] },
    explanation: { type: String, required: true },
    methodologyNote: {
      type: String,
      default:
        'Prototype explainable weighted score (R = 0.30W + 0.25D + 0.20Rf + 0.15H + 0.10C). Initial engineering assumptions, not a scientifically validated flood-prediction model.',
    },
    provenance: { type: String, enum: DATA_PROVENANCE, required: true, default: 'AI_ANALYSIS' },
    isDemo: { type: Boolean, default: false, index: true },
    assessedAt: { type: Date, required: true, default: Date.now, index: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

RiskAssessmentSchema.index({ drainCode: 1, assessedAt: -1 });
RiskAssessmentSchema.index({ isDemo: 1, assessedAt: -1 });

export const RiskAssessment = mongoose.model<IRiskAssessment>('RiskAssessment', RiskAssessmentSchema);
