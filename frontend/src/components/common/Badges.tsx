import React from 'react';
import { DataProvenance, RiskCategory } from '../../types';

export function RiskBadge({ category, score }: { category: RiskCategory; score?: number | null }) {
  const styles: Record<RiskCategory, string> = {
    LOW: 'bg-[#16A36A]/10 text-[#127D52] border-[#16A36A]/30',
    MEDIUM: 'bg-[#1769AA]/10 text-[#1769AA] border-[#1769AA]/30',
    HIGH: 'bg-[#E9A23B]/15 text-[#9A5B06] border-[#E9A23B]/40',
    CRITICAL: 'bg-[#DC4545]/12 text-[#B42323] border-[#DC4545]/35',
    INSUFFICIENT_DATA: 'bg-slate-100 text-slate-700 border-slate-300',
  };

  const label = category === 'INSUFFICIENT_DATA' ? 'INSUFFICIENT DATA' : category;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-semibold tracking-wide ${styles[category]}`}
    >
      <span>{label}</span>
      {typeof score === 'number' && <span className="font-mono text-[10px] opacity-85">({score.toFixed(0)})</span>}
    </span>
  );
}

export function ProvenanceBadge({ provenance }: { provenance: DataProvenance }) {
  const map: Record<DataProvenance, { label: string; cls: string }> = {
    DEMO_SIMULATED: {
      label: 'DEMO SIMULATED',
      cls: 'bg-amber-50 text-amber-800 border-amber-300/80',
    },
    IOT_DEVICE: {
      label: 'IOT DEVICE',
      cls: 'bg-teal-50 text-[#0D9488] border-teal-300/80',
    },
    USER_SUBMITTED: {
      label: 'USER SUBMITTED',
      cls: 'bg-sky-50 text-[#1769AA] border-sky-300/80',
    },
    AI_ANALYSIS: {
      label: 'AI ANALYSIS',
      cls: 'bg-cyan-50 text-[#0E7490] border-cyan-300/80',
    },
    EXTERNAL_SOURCE: {
      label: 'EXTERNAL SOURCE',
      cls: 'bg-slate-100 text-slate-700 border-slate-300',
    },
  };

  const info = map[provenance] || map.DEMO_SIMULATED;
  return (
    <span
      className={`inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium tracking-tight ${info.cls}`}
    >
      {info.label}
    </span>
  );
}

export function ConnectivityBadge({ status }: { status?: string }) {
  const normalized = (status || 'OFFLINE').toUpperCase();
  const cls =
    normalized === 'ONLINE'
      ? 'bg-[#16A36A]/10 text-[#127D52] border-[#16A36A]/30'
      : normalized === 'MAINTENANCE'
        ? 'bg-[#E9A23B]/15 text-[#9A5B06] border-[#E9A23B]/40'
        : 'bg-[#DC4545]/10 text-[#B42323] border-[#DC4545]/30';

  return (
    <span className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${cls}`}>
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          normalized === 'ONLINE'
            ? 'bg-[#16A36A]'
            : normalized === 'MAINTENANCE'
              ? 'bg-[#E9A23B]'
              : 'bg-[#DC4545]'
        }`}
      />
      {normalized}
    </span>
  );
}

export function SeverityBadge({ severity }: { severity: string }) {
  const map: Record<string, string> = {
    CRITICAL: 'bg-[#DC4545]/12 text-[#B42323] border-[#DC4545]/35',
    HIGH: 'bg-[#E9A23B]/15 text-[#9A5B06] border-[#E9A23B]/40',
    WARNING: 'bg-amber-50 text-amber-800 border-amber-300',
    MEDIUM: 'bg-[#1769AA]/10 text-[#1769AA] border-[#1769AA]/30',
    LOW: 'bg-[#16A36A]/10 text-[#127D52] border-[#16A36A]/30',
    INFO: 'bg-slate-100 text-slate-700 border-slate-300',
  };
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
        map[severity] || map.INFO
      }`}
    >
      {severity}
    </span>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    OPEN: 'bg-slate-100 text-slate-800 border-slate-300',
    SUBMITTED: 'bg-slate-100 text-slate-800 border-slate-300',
    PENDING: 'bg-amber-50 text-amber-800 border-amber-300',
    ACKNOWLEDGED: 'bg-sky-50 text-[#1769AA] border-sky-300',
    UNDER_REVIEW: 'bg-sky-50 text-[#1769AA] border-sky-300',
    ASSIGNED: 'bg-cyan-50 text-[#0E7490] border-cyan-300',
    TASK_CREATED: 'bg-cyan-50 text-[#0E7490] border-cyan-300',
    IN_PROGRESS: 'bg-[#E9A23B]/15 text-[#9A5B06] border-[#E9A23B]/40',
    FIELD_VERIFIED: 'bg-teal-50 text-[#0D9488] border-teal-300',
    CONFIRMED: 'bg-[#16A36A]/10 text-[#127D52] border-[#16A36A]/30',
    RESOLVED: 'bg-[#16A36A]/10 text-[#127D52] border-[#16A36A]/30',
    CLOSED: 'bg-slate-200/80 text-slate-700 border-slate-300',
    REJECTED: 'bg-[#DC4545]/10 text-[#B42323] border-[#DC4545]/30',
    OVERRIDDEN: 'bg-amber-50 text-amber-900 border-amber-300',
  };

  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
        map[status] || map.OPEN
      }`}
    >
      {status.replace(/_/g, ' ')}
    </span>
  );
}
