import { Types } from 'mongoose';
import { Alert, IAlert } from '../models/Alert';
import { Notification } from '../models/Notification';
import { AlertSeverity, AlertSource, DataProvenance } from '../types/common';
import { emitRealtimeEvent } from '../sockets/socketServer';
import { generateNextSequentialId } from '../utils/idGenerator';

export interface TriggerAlertInput {
  drainRef?: Types.ObjectId;
  drainCode?: string;
  deviceId?: string;
  source: AlertSource;
  severity: AlertSeverity;
  title: string;
  explanation: string;
  conditionKey: string;
  provenance: DataProvenance;
  isDemo?: boolean;
}

const UNRESOLVED_STATUSES = ['OPEN', 'ACKNOWLEDGED', 'ASSIGNED'];

function shouldEscalateSeverity(incoming: AlertSeverity, current: AlertSeverity): boolean {
  const rank: Record<AlertSeverity, number> = { INFO: 0, WARNING: 1, HIGH: 2, CRITICAL: 3 };
  return rank[incoming] > rank[current];
}

/**
 * Atomically creates a new alert or deduplicates against an existing unresolved alert
 * sharing the same conditionKey. Prevents alert storms and concurrency duplicates.
 */
export async function triggerDeduplicatedAlert(input: TriggerAlertInput): Promise<{
  alert: IAlert;
  deduplicated: boolean;
}> {
  const now = new Date();
  const existing = await Alert.findOne({
    conditionKey: input.conditionKey,
    status: { $in: UNRESOLVED_STATUSES },
  });

  if (existing) {
    const updateFields: Record<string, unknown> = {
      lastTriggeredAt: now,
      explanation: input.explanation,
    };
    if (shouldEscalateSeverity(input.severity, existing.severity)) {
      updateFields.severity = input.severity;
    }

    const updated = await Alert.findOneAndUpdate(
      { _id: existing._id, status: { $in: UNRESOLVED_STATUSES } },
      { $inc: { occurrenceCount: 1 }, $set: updateFields },
      { new: true }
    );

    if (updated) {
      emitRealtimeEvent('alert:updated', updated, updated.drainCode, {
        citizenSummary: { drainCode: updated.drainCode, updated: true },
      });
      return { alert: updated, deduplicated: true };
    }
  }

  const count = await Alert.countDocuments();
  const alertId = await generateNextSequentialId('ALT', 'alert', count);

  try {
    const alert = await Alert.create({
      alertId,
      drainRef: input.drainRef,
      drainCode: input.drainCode,
      deviceId: input.deviceId,
      source: input.source,
      severity: input.severity,
      status: 'OPEN',
      title: input.title,
      explanation: input.explanation,
      conditionKey: input.conditionKey,
      occurrenceCount: 1,
      lastTriggeredAt: now,
      provenance: input.provenance,
      isDemo: Boolean(input.isDemo),
    });

    await Notification.create({
      targetRoles: ['SUPER_ADMIN', 'MUNICIPAL_ADMIN', 'FIELD_OFFICER', 'TECHNICAL_OPERATOR'],
      title: `[${input.severity}] ${input.title}`,
      message: input.explanation.slice(0, 320),
      type: 'ALERT',
      severity: input.severity,
      link: '/alerts',
      isDemo: Boolean(input.isDemo),
    });

    emitRealtimeEvent('alert:created', alert, alert.drainCode, {
      citizenSummary: { drainCode: alert.drainCode, severity: alert.severity, updated: true },
    });
    return { alert, deduplicated: false };
  } catch (err: unknown) {
    // Handle concurrent creation race for the same unresolved conditionKey
    if ((err as { code?: number }).code === 11000) {
      const winner = await Alert.findOneAndUpdate(
        { conditionKey: input.conditionKey, status: { $in: UNRESOLVED_STATUSES } },
        {
          $inc: { occurrenceCount: 1 },
          $set: { lastTriggeredAt: now, explanation: input.explanation },
        },
        { new: true }
      );
      if (winner) {
        emitRealtimeEvent('alert:updated', winner, winner.drainCode, {
          citizenSummary: { drainCode: winner.drainCode, updated: true },
        });
        return { alert: winner, deduplicated: true };
      }
    }
    throw err;
  }
}
