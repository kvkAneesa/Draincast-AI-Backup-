import mongoose, { Schema, Document, Types } from 'mongoose';
import { DATA_PROVENANCE, DataProvenance } from '../types/common';

export type RainIndicatorLevel = 'DRY' | 'LIGHT_MOISTURE' | 'MODERATE_WET' | 'HEAVY_WET' | 'UNCALIBRATED';

export interface ISensorReading extends Document {
  deviceId: string;
  deviceRef?: Types.ObjectId;
  drainRef?: Types.ObjectId;
  drainCode?: string;
  waterLevelDistanceCm: number;
  derivedWaterDepthCm: number | null;
  waterFillPercent: number | null;
  rainSensorRaw: number;
  rainIndicatorLevel: RainIndicatorLevel;
  batteryVoltage?: number;
  rssiDbm?: number;
  anomalyFlag: boolean;
  anomalyReason?: string;
  provenance: DataProvenance;
  isDemo: boolean;
  recordedAt: Date;
  createdAt: Date;
}

const SensorReadingSchema = new Schema<ISensorReading>(
  {
    deviceId: { type: String, required: true, uppercase: true, trim: true, index: true },
    deviceRef: { type: Schema.Types.ObjectId, ref: 'Device', index: true },
    drainRef: { type: Schema.Types.ObjectId, ref: 'Drain', index: true },
    drainCode: { type: String, uppercase: true, trim: true, index: true },
    waterLevelDistanceCm: { type: Number, required: true, min: 0, max: 1500 },
    derivedWaterDepthCm: { type: Number, default: null },
    waterFillPercent: { type: Number, min: 0, max: 100, default: null },
    rainSensorRaw: { type: Number, required: true, min: 0, max: 4095 },
    rainIndicatorLevel: {
      type: String,
      enum: ['DRY', 'LIGHT_MOISTURE', 'MODERATE_WET', 'HEAVY_WET', 'UNCALIBRATED'],
      default: 'UNCALIBRATED',
    },
    batteryVoltage: { type: Number, min: 0, max: 24 },
    rssiDbm: { type: Number, min: -130, max: 0 },
    anomalyFlag: { type: Boolean, default: false, index: true },
    anomalyReason: { type: String, maxlength: 300 },
    provenance: { type: String, enum: DATA_PROVENANCE, required: true, default: 'IOT_DEVICE' },
    isDemo: { type: Boolean, default: false, index: true },
    recordedAt: { type: Date, required: true, default: Date.now, index: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

// Time-series compound indexes for fast historical queries without unbounded embedded arrays
SensorReadingSchema.index({ deviceId: 1, recordedAt: -1 });
SensorReadingSchema.index({ drainCode: 1, recordedAt: -1 });
SensorReadingSchema.index({ isDemo: 1, recordedAt: -1 });

export const SensorReading = mongoose.model<ISensorReading>('SensorReading', SensorReadingSchema);
