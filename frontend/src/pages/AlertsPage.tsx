import React, { useEffect, useState, useCallback } from 'react';
import { Bell, CheckCircle2, Check, RefreshCw, ClipboardPlus, Info } from 'lucide-react';
import { api, getApiErrorMessage } from '../services/api';
import { getSocket } from '../services/socket';
import { useDataMode } from '../contexts/DataModeContext';
import { useAuth } from '../contexts/AuthContext';
import { AlertItem } from '../types';
import { PageHeader, LoadingState, ErrorBanner, EmptyState } from '../components/common/StateBlocks';
import { ProvenanceBadge, SeverityBadge, StatusBadge } from '../components/common/Badges';

export function AlertsPage() {
  const { dataMode, globalSearch } = useDataMode();
  const { hasRole } = useAuth();
  const canAct = hasRole('SUPER_ADMIN', 'MUNICIPAL_ADMIN', 'FIELD_OFFICER', 'TECHNICAL_OPERATOR');

  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [severity, setSeverity] = useState('ALL');
  const [status, setStatus] = useState('ALL');
  const [source, setSource] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadAlerts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/alerts', {
        params: { dataMode, severity, status, source },
      });
      setAlerts(res.data.data || []);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to fetch alerts.'));
    } finally {
      setLoading(false);
    }
  }, [dataMode, severity, status, source]);

  useEffect(() => {
    loadAlerts();
  }, [loadAlerts]);

  useEffect(() => {
    const sock = getSocket();
    const refresh = () => loadAlerts();
    sock.on('alert:created', refresh);
    sock.on('alert:updated', refresh);
    return () => {
      sock.off('alert:created', refresh);
      sock.off('alert:updated', refresh);
    };
  }, [loadAlerts]);

  const acknowledge = async (id: string) => {
    setBusyId(id);
    setError(null);
    try {
      await api.patch(`/alerts/${id}/acknowledge`);
      setFeedback('Alert acknowledged.');
      await loadAlerts();
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const resolve = async (id: string) => {
    setBusyId(id);
    setError(null);
    try {
      await api.patch(`/alerts/${id}/resolve`, {
        resolutionNote: 'Resolved from Unified Alert Centre',
      });
      setFeedback('Alert marked resolved.');
      await loadAlerts();
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const escalateToTask = async (alert: AlertItem) => {
    setBusyId(alert._id);
    setError(null);
    try {
      const res = await api.post('/tasks', {
        title: `Inspect Alert: ${alert.title}`,
        description: alert.explanation,
        priority: alert.severity === 'CRITICAL' ? 'CRITICAL' : alert.severity === 'HIGH' ? 'HIGH' : 'MEDIUM',
        drainCode: alert.drainCode,
        relatedAlertRef: alert._id,
      });
      setFeedback(`Inspection task ${res.data.data.taskId} created in Officer Workspace.`);
      await loadAlerts();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to escalate alert to inspection task.'));
    } finally {
      setBusyId(null);
    }
  };

  const filteredAlerts = alerts.filter((a) => {
    if (!globalSearch.trim()) return true;
    const q = globalSearch.toLowerCase();
    return (
      a.alertId.toLowerCase().includes(q) ||
      a.title.toLowerCase().includes(q) ||
      (a.drainCode || '').toLowerCase().includes(q) ||
      a.explanation.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Unified Alert Centre"
        subtitle="Deduplicated operational alerts across ultrasonic levels, drainage abnormalities, offline ESP32 nodes, citizen reports, and image inspections."
        actions={
          <button onClick={loadAlerts} className="dc-btn-secondary py-1.5 px-3 text-xs">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        }
      />

      <div className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-700">
        <Info className="h-4 w-4 shrink-0 text-[#1769AA] mt-0.5" />
        <span>
          <strong>Delivery Channel Disclosure:</strong> Alerts are delivered in real time via this dashboard and
          Socket.IO notification centre with automatic <code className="font-mono">conditionKey</code> deduplication.
          External SMS, WhatsApp, Telegram, or email providers are not connected.
        </span>
      </div>

      {/* Filters */}
      <div className="dc-card p-3 flex flex-wrap items-center gap-3">
        <select aria-label="Filter alerts by severity" value={severity} onChange={(e) => setSeverity(e.target.value)} className="dc-input w-auto py-1.5 text-xs">
          <option value="ALL">All Severities</option>
          <option value="CRITICAL">Critical</option>
          <option value="HIGH">High</option>
          <option value="WARNING">Warning</option>
          <option value="INFO">Info</option>
        </select>
        <select aria-label="Filter alerts by status" value={status} onChange={(e) => setStatus(e.target.value)} className="dc-input w-auto py-1.5 text-xs">
          <option value="ALL">All Statuses</option>
          <option value="OPEN">Open</option>
          <option value="ACKNOWLEDGED">Acknowledged</option>
          <option value="ASSIGNED">Assigned</option>
          <option value="RESOLVED">Resolved</option>
        </select>
        <select aria-label="Filter alerts by source" value={source} onChange={(e) => setSource(e.target.value)} className="dc-input w-auto py-1.5 text-xs">
          <option value="ALL">All Sources</option>
          <option value="HIGH_RISK_ASSESSMENT">High Risk Assessment</option>
          <option value="HIGH_WATER_LEVEL">High Water Level</option>
          <option value="ABNORMAL_DRAINAGE">Abnormal Drainage</option>
          <option value="SENSOR_OFFLINE">Sensor Offline</option>
          <option value="CITIZEN_REPORT">Citizen Report</option>
          <option value="IMAGE_INSPECTION">Image Inspection</option>
        </select>
        {feedback && <span className="ml-auto text-xs font-semibold text-[#16A36A]">{feedback}</span>}
      </div>

      {error && <ErrorBanner message={error} onRetry={loadAlerts} />}

      {loading ? (
        <LoadingState message="Loading unified alert queue..." />
      ) : filteredAlerts.length === 0 ? (
        <EmptyState
          title="No alerts match current filters"
          description="Try broadening severity, status, or data-mode filters."
        />
      ) : (
        <div className="space-y-3">
          {filteredAlerts.map((alert) => (
            <div key={alert._id} className="dc-card p-4 sm:p-5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Bell className="h-4 w-4 text-[#DC4545]" />
                  <span className="font-mono text-xs font-bold text-[#102A43]">{alert.alertId}</span>
                  <SeverityBadge severity={alert.severity} />
                  <StatusBadge status={alert.status} />
                  <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] text-slate-700">
                    {alert.source.replace(/_/g, ' ')}
                  </span>
                  {alert.occurrenceCount > 1 && (
                    <span className="rounded bg-sky-50 border border-sky-200 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#1769AA]">
                      Deduplicated &times;{alert.occurrenceCount}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <ProvenanceBadge provenance={alert.provenance} />
                  <span className="font-mono text-[11px] text-slate-500">
                    {new Date(alert.lastTriggeredAt).toLocaleString()}
                  </span>
                </div>
              </div>

              <h3 className="text-sm font-bold text-[#102A43]">
                {alert.title} {alert.drainCode ? `(${alert.drainCode})` : ''}
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">{alert.explanation}</p>

              {canAct && alert.status !== 'RESOLVED' && (
                <div className="pt-2 flex flex-wrap items-center gap-2 border-t border-slate-100">
                  {alert.status === 'OPEN' && (
                    <button
                      type="button"
                      disabled={busyId === alert._id}
                      onClick={() => acknowledge(alert._id)}
                      className="dc-btn-secondary py-1 px-3 text-xs"
                    >
                      <Check className="h-3.5 w-3.5" /> Acknowledge
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busyId === alert._id}
                    onClick={() => escalateToTask(alert)}
                    className="dc-btn-secondary py-1 px-3 text-xs"
                  >
                    <ClipboardPlus className="h-3.5 w-3.5" /> Create Inspection Task
                  </button>
                  <button
                    type="button"
                    disabled={busyId === alert._id}
                    onClick={() => resolve(alert._id)}
                    className="dc-btn-primary py-1 px-3 text-xs"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Resolve Alert
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
