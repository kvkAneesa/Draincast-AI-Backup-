import mongoose, { Schema, Document, Types } from 'mongoose';

export interface ISystemSetting extends Document {
  key: string;
  category: 'RISK_WEIGHTS' | 'RISK_THRESHOLDS' | 'ALERT_RULES' | 'DATA_RETENTION' | 'AI_SERVICE' | 'SYSTEM';
  value: Record<string, unknown>;
  description: string;
  updatedByRef?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const SystemSettingSchema = new Schema<ISystemSetting>(
  {
    key: { type: String, required: true, unique: true, index: true },
    category: {
      type: String,
      enum: ['RISK_WEIGHTS', 'RISK_THRESHOLDS', 'ALERT_RULES', 'DATA_RETENTION', 'AI_SERVICE', 'SYSTEM'],
      required: true,
      index: true,
    },
    value: { type: Schema.Types.Mixed, required: true },
    description: { type: String, required: true, maxlength: 400 },
    updatedByRef: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

export const SystemSetting = mongoose.model<ISystemSetting>('SystemSetting', SystemSettingSchema);
