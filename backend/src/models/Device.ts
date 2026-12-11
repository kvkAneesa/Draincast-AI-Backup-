import mongoose, { Schema, Document, Types } from 'mongoose';
import { DATA_PROVENANCE, DataProvenance } from '../types/common';

export interface IDeviceCalibration {
  sensorMountHeightCm: number;
  invertUltrasonicDistance: boolean;
  rainDryBaseline: number;
  rainWetBaseline: number;
  measurementMethodNote: string;
}

export interface IDevice extends Document {
  deviceId: string;
  name: string;
  hardwareType: 'ESP32_DEVKIT_V1' | 'ESP32_S3';
  drainRef?: Types.ObjectId;
  drainCode?: string;
  apiKeyHash: string;
  apiKeyPrefix: string;
  calibration: IDeviceCalibration;
  firmwareVersion: string;
  status: 'ONLINE' | 'OFFLINE' | 'MAINTENANCE';
  lastSeenAt: Date | null;
  heartbeatIntervalSec: number;
  offlineThresholdSec: number;
  provenance: DataProvenance;
  isDemo: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const DeviceSchema = new Schema<IDevice>(
  {
    deviceId: { type: String, required: true, unique: true, uppercase: true, trim: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    hardwareType: { type: String, enum: ['ESP32_DEVKIT_V1', 'ESP32_S3'], default: 'ESP32_DEVKIT_V1' },
    drainRef: { type: Schema.Types.ObjectId, ref: 'Drain', index: true },
    drainCode: { type: String, uppercase: true, trim: true, index: true },
    apiKeyHash: { type: String, required: true, select: false },
    apiKeyPrefix: { type: String, required: true },
    calibration: {
      sensorMountHeightCm: { type: Number, required: true, default: 150, min: 20, max: 1000 },
      invertUltrasonicDistance: { type: Boolean, default: true },
      rainDryBaseline: { type: Number, default: 4095 },
      rainWetBaseline: { type: Number, default: 800 },
      measurementMethodNote: {
        type: String,
        default:
          'JSN-SR04T ultrasonic distance measured top-down from mount height; water depth derived as max(0, mountHeightCm - distanceCm). Rain sensor raw ADC (0-4095) is an uncalibrated wetness indicator, not rainfall in mm.',
      },
    },
    firmwareVersion: { type: String, default: '1.0.0-esp32' },
    status: { type: String, enum: ['ONLINE', 'OFFLINE', 'MAINTENANCE'], default: 'OFFLINE', index: true },
    lastSeenAt: { type: Date, default: null, index: true },
    heartbeatIntervalSec: { type: Number, default: 60, min: 10, max: 3600 },
    offlineThresholdSec: { type: Number, default: 300, min: 30, max: 86400 },
    provenance: { type: String, enum: DATA_PROVENANCE, default: 'IOT_DEVICE' },
    isDemo: { type: Boolean, default: false, index: true },
  },
  { timestamps: true }
);

export const Device = mongoose.model<IDevice>('Device', DeviceSchema);
