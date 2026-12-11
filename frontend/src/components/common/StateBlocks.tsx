import React from 'react';
import { AlertTriangle, Database, Info, Loader2, RefreshCw } from 'lucide-react';

export function LoadingState({ message = 'Loading operational data...' }: { message?: string }) {
  return (
    <div className="dc-card flex flex-col items-center justify-center py-14 px-6 text-center">
      <Loader2 className="h-7 w-7 animate-spin text-[#1769AA]" />
      <p className="mt-3 text-sm font-medium text-slate-600">{message}</p>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="dc-card flex flex-col items-center justify-center py-12 px-6 text-center">
      <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
        <Database className="h-5 w-5" />
      </div>
      <h3 className="mt-3 text-sm font-semibold text-[#102A43]">{title}</h3>
      <p className="mt-1 max-w-md text-xs text-slate-500">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DC4545]/30 bg-red-50 px-4 py-3 text-sm text-[#991B1B]">
      <div className="flex items-center gap-2.5">
        <AlertTriangle className="h-4 w-4 shrink-0 text-[#DC4545]" />
        <span>{message}</span>
      </div>
      {onRetry && (
        <button onClick={onRetry} className="dc-btn-secondary py-1 px-3 text-xs">
          <RefreshCw className="h-3.5 w-3.5" /> Retry
        </button>
      )}
    </div>
  );
}

export function DemoDataBanner({ dataMode }: { dataMode: string }) {
  if (dataMode === 'production') return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-300/70 bg-amber-50/95 px-4 py-2 text-xs text-amber-950">
      <div className="flex items-center gap-2">
        <span className="inline-flex items-center rounded bg-amber-600 px-1.5 py-0.5 font-mono text-[10px] font-bold tracking-wider text-white">
          DEMO DATA
        </span>
        <span className="font-medium">
          Demonstration records (<code className="font-mono text-[11px]">DEMO_SIMULATED</code>) and illustrative coordinates are visible. Switch filter to{' '}
          <strong>Production Only</strong> in the top bar to isolate live ESP32 &amp; field records.
        </span>
      </div>
      <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-amber-800">
        <Info className="h-3.5 w-3.5" /> Not an active municipal deployment
      </span>
    </div>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">{title}</h1>
        <p className="mt-0.5 text-sm text-sky-100">{subtitle}</p>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
