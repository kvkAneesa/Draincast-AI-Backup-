import mongoose, { Schema, Document, Types } from 'mongoose';

export interface INotification extends Document {
  userRef?: Types.ObjectId;
  targetRoles: string[];
  title: string;
  message: string;
  type: 'ALERT' | 'TASK' | 'REPORT' | 'SYSTEM';
  severity: 'INFO' | 'WARNING' | 'HIGH' | 'CRITICAL';
  link?: string;
  readBy: Types.ObjectId[];
  isDemo: boolean;
  createdAt: Date;
}

const NotificationSchema = new Schema<INotification>(
  {
    userRef: { type: Schema.Types.ObjectId, ref: 'User', index: true },
    targetRoles: { type: [String], default: [] },
    title: { type: String, required: true, maxlength: 160 },
    message: { type: String, required: true, maxlength: 500 },
    type: { type: String, enum: ['ALERT', 'TASK', 'REPORT', 'SYSTEM'], default: 'SYSTEM' },
    severity: { type: String, enum: ['INFO', 'WARNING', 'HIGH', 'CRITICAL'], default: 'INFO' },
    link: { type: String },
    readBy: { type: [Schema.Types.ObjectId], default: [] },
    isDemo: { type: Boolean, default: false, index: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

NotificationSchema.index({ createdAt: -1 });

export const Notification = mongoose.model<INotification>('Notification', NotificationSchema);
