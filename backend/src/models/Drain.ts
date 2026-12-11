import mongoose, { Schema, Document } from 'mongoose';
import { DATA_PROVENANCE, DataProvenance, RISK_CATEGORIES, RiskCategory } from '../types/common';

export interface IDrain extends Document {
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
  lastReadingAt: Date | null;
  provenance: DataProvenance;
  isDemo: boolean;
  description?: string;
  createdAt: Date;
  updatedAt: Date;
}

const DrainSchema = new Schema<IDrain>(
  {
    drainId: { type: String, required: true, unique: true, uppercase: true, trim: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 140 },
    zone: { type: String, required: true, trim: true, index: true },
    ward: { type: String, required: true, trim: true },
    address: { type: String, required: true, trim: true },
    location: {
      type: { type: String, enum: ['Point'], required: true, default: 'Point' },
      coordinates: {
        type: [Number],
        required: true,
        validate: {
          validator: (coords: number[]) =>
            coords.length === 2 &&
            coords[0] >= -180 &&
            coords[0] <= 180 &&
            coords[1] >= -90 &&
            coords[1] <= 90,
          message: 'Coordinates must be valid [longitude, latitude]',
        },
      },
    },
    coordinateProvenance: {
      type: String,
      enum: ['DEMO_COORDINATES', 'CONFIGURED_FIELD_COORDINATES'],
      default: 'DEMO_COORDINATES',
    },
    depthCm: { type: Number, required: true, min: 20, max: 1000, default: 150 },
    warningLevelCm: { type: Number, required: true, min: 5, default: 95 },
    criticalLevelCm: { type: Number, required: true, min: 10, default: 125 },
    historicalVulnerabilityScore: { type: Number, min: 0, max: 100, default: null },
    latestRiskCategory: { type: String, enum: RISK_CATEGORIES, default: 'INSUFFICIENT_DATA', index: true },
    latestRiskScore: { type: Number, min: 0, max: 100, default: null },
    latestWaterDepthCm: { type: Number, default: null },
    latestWaterDistanceCm: { type: Number, default: null },
    latestRainRaw: { type: Number, default: null },
    lastReadingAt: { type: Date, default: null },
    provenance: { type: String, enum: DATA_PROVENANCE, required: true, default: 'DEMO_SIMULATED' },
    isDemo: { type: Boolean, default: false, index: true },
    description: { type: String, trim: true, maxlength: 500 },
  },
  { timestamps: true }
);

DrainSchema.index({ location: '2dsphere' });
DrainSchema.index({ isDemo: 1, latestRiskCategory: 1 });

export const Drain = mongoose.model<IDrain>('Drain', DrainSchema);
