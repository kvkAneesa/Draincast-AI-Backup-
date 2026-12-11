import { AuditLog } from '../models/AuditLog';

export interface AuditInput {
  action: string;
  actorId?: string;
  actorEmail: string;
  actorRole: string;
  targetType: string;
  targetId?: string;
  summary: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string;
  userAgent?: string;
  outcome?: 'SUCCESS' | 'DENIED' | 'ERROR';
}

export async function recordAudit(input: AuditInput): Promise<void> {
  try {
    await AuditLog.create({
      action: input.action,
      actorRef: input.actorId || undefined,
      actorEmail: input.actorEmail,
      actorRole: input.actorRole,
      targetType: input.targetType,
      targetId: input.targetId,
      summary: input.summary,
      metadata: input.metadata,
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
      outcome: input.outcome || 'SUCCESS',
    });
  } catch (err) {
    console.warn('[AUDIT] Failed to persist audit log:', (err as Error).message);
  }
}
