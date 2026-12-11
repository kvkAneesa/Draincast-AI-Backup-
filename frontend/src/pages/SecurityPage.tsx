import React, { useEffect, useState, useCallback } from 'react';
import { ShieldCheck, Lock, KeyRound, FileWarning, RefreshCw, CheckCircle2 } from 'lucide-react';
import { api, getApiErrorMessage } from '../services/api';
import { useDataMode } from '../contexts/DataModeContext';
import { PageHeader, LoadingState, ErrorBanner } from '../components/common/StateBlocks';

export function SecurityPage() {
  const { globalSearch } = useDataMode();
  const [data, setData] = useState<any>(null);
  const [outcome, setOutcome] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAudit = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/audit', { params: { outcome } });
      setData(res.data.data);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to load security audit records.'));
    } finally {
      setLoading(false);
    }
  }, [outcome]);

  useEffect(() => {
    loadAudit();
  }, [loadAudit]);

  const posture = data?.securityPosture;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Security Posture & Audit Logs"
        subtitle="Role-based access controls, device key hashing, rate limiting, and immutable operational audit trail."
        actions={
          <>
            <select
              aria-label="Filter audit logs by outcome"
              value={outcome}
              onChange={(e) => setOutcome(e.target.value)}
              className="dc-input w-auto py-1.5 text-xs"
            >
              <option value="ALL">All Outcomes</option>
              <option value="SUCCESS">Success</option>
              <option value="DENIED">Denied</option>
              <option value="ERROR">Error</option>
            </select>
            <button onClick={loadAudit} className="dc-btn-secondary py-1.5 px-3 text-xs">
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </button>
          </>
        }
      />

      {error && <ErrorBanner message={error} onRetry={loadAudit} />}

      {loading ? (
        <LoadingState message="Loading security controls & audit trail..." />
      ) : (
        <>
          {posture && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                {
                  icon: ShieldCheck,
                  label: 'RBAC & JWT Auth',
                  value: `Active (${posture.jwtExpiry})`,
                  detail: `bcrypt ${posture.bcryptRounds} rounds · ${posture.totalUsers} users`,
                },
                {
                  icon: KeyRound,
                  label: 'ESP32 Device Auth',
                  value: 'SHA-256 Hashed Keys',
                  detail: `${posture.registeredDevices} registered nodes · timing-safe check`,
                },
                {
                  icon: Lock,
                  label: 'API Hardening',
                  value: 'Helmet + Rate Limits',
                  detail: 'Zod validation + strict upload MIME checks',
                },
                {
                  icon: FileWarning,
                  label: 'Denied Access Events',
                  value: String(posture.deniedAccessEvents),
                  detail: `Database mode: ${posture.databaseMode}`,
                },
              ].map((card) => (
                <div key={card.label} className="dc-card p-4 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase text-slate-500">{card.label}</span>
                    <card.icon className="h-4 w-4 text-[#0D9488]" />
                  </div>
                  <div className="text-base font-bold text-[#102A43]">{card.value}</div>
                  <div className="text-[11px] text-slate-500">{card.detail}</div>
                </div>
              ))}
            </div>
          )}

          {/* Security Checklist */}
          <div className="dc-card p-5">
            <h2 className="text-sm font-bold text-[#102A43] mb-3">Active Security Controls</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs text-slate-700">
              {[
                'Role-Based Access Control (5 roles enforced server-side)',
                'No passwords, JWT secrets, or device keys in frontend bundle',
                'Timing-safe SHA-256 verification for ESP32 API keys',
                'Separate rate limiters for Auth, General API, and IoT ingestion',
                'Helmet HTTP security headers & CORS policy enforcement',
                'Sanitised API errors (no production stack trace leakage)',
              ].map((item) => (
                <div key={item} className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 border border-slate-200/70">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-[#16A36A]" />
                  <span>{item}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Audit Log Table */}
          <div className="dc-card overflow-hidden">
            <div className="border-b border-slate-100 px-5 py-4">
              <h2 className="text-sm font-bold text-[#102A43]">Recent Audit Trail ({data?.logs?.length || 0})</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3">Timestamp</th>
                    <th className="px-4 py-3">Action</th>
                    <th className="px-4 py-3">Actor</th>
                    <th className="px-4 py-3">Outcome</th>
                    <th className="px-4 py-3">Summary</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(data?.logs || [])
                    .filter((log: any) => {
                      if (!globalSearch.trim()) return true;
                      const q = globalSearch.toLowerCase();
                      return (
                        (log.action || '').toLowerCase().includes(q) ||
                        (log.actorEmail || '').toLowerCase().includes(q) ||
                        (log.summary || '').toLowerCase().includes(q)
                      );
                    })
                    .map((log: any) => (
                    <tr key={log._id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                        {new Date(log.createdAt).toLocaleString()}
                      </td>
                      <td className="px-4 py-2.5 font-mono font-semibold text-[#102A43]">{log.action}</td>
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-[#102A43]">{log.actorEmail}</div>
                        <div className="text-[10px] text-slate-500">{log.actorRole}</div>
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`inline-flex rounded px-2 py-0.5 font-mono text-[10px] font-bold ${
                            log.outcome === 'SUCCESS'
                              ? 'bg-emerald-50 text-emerald-700'
                              : log.outcome === 'DENIED'
                                ? 'bg-red-50 text-red-700'
                                : 'bg-amber-50 text-amber-800'
                          }`}
                        >
                          {log.outcome}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">{log.summary}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
