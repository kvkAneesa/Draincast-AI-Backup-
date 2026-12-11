import React, { useEffect, useState, useCallback } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  ScatterChart,
  Scatter,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { Download, Calculator, AlertTriangle, Info, RefreshCw } from 'lucide-react';
import { api, getApiErrorMessage } from '../services/api';
import { useDataMode } from '../contexts/DataModeContext';
import { PageHeader, LoadingState, ErrorBanner } from '../components/common/StateBlocks';
import { ProvenanceBadge, RiskBadge } from '../components/common/Badges';

export function AnalyticsPage() {
  const { dataMode, globalSearch } = useDataMode();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Interactive Explainable Risk Calculator state
  const [simW, setSimW] = useState<string>('78');
  const [simD, setSimD] = useState<string>('65');
  const [simRf, setSimRf] = useState<string>('55');
  const [simH, setSimH] = useState<string>('70');
  const [simC, setSimC] = useState<string>('40');
  const [simResult, setSimResult] = useState<any>(null);
  const [simLoading, setSimLoading] = useState(false);
  const [liveWeatherRf, setLiveWeatherRf] = useState<number | null>(null);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/analytics/overview', { params: { dataMode } });
      setData(res.data.data);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to load analytics data.'));
    } finally {
      setLoading(false);
    }
  }, [dataMode]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  useEffect(() => {
    api
      .get('/weather/current')
      .then((res) => {
        const rf = res.data?.data?.derivedRainfallRiskRf;
        if (typeof rf === 'number' && Number.isFinite(rf)) {
          setLiveWeatherRf(rf);
        }
      })
      .catch(() => {
        // Optional helper metric; analytics operates normally without weather API
      });
  }, []);

  const runRiskSimulator = async (e: React.FormEvent) => {
    e.preventDefault();
    setSimLoading(true);
    try {
      const parseNum = (v: string) => (v.trim() === '' ? null : Number(v));
      const res = await api.post('/analytics/calculate-risk', {
        waterLevelRisk: parseNum(simW),
        drainageAbnormality: parseNum(simD),
        rainfallRisk: parseNum(simRf),
        historicalVulnerability: parseNum(simH),
        citizenEvidence: parseNum(simC),
      });
      setSimResult(res.data.data);
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setSimLoading(false);
    }
  };

  const handleExport = async (format: 'csv' | 'json') => {
    try {
      const res = await api.get('/analytics/export', {
        params: { format, dataMode },
        responseType: 'blob',
      });
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const a = document.createElement('a');
      a.href = url;
      a.download = `draincast-risk-report.${format}`;
      a.click();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      setError(getApiErrorMessage(err, `Failed to export ${format.toUpperCase()} report.`));
    }
  };

  const stackedData = (data?.locationComparison || [])
    .filter((l: any) => l.contributions && l.riskScore !== null)
    .map((l: any) => ({
      drainId: l.drainId,
      W: l.contributions.W ?? 0,
      D: l.contributions.D ?? 0,
      Rf: l.contributions.Rf ?? 0,
      H: l.contributions.H ?? 0,
      C: l.contributions.C ?? 0,
    }));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Predictive Analytics & Explainable Risk Engine"
        subtitle="Transparent factor contribution modelling, anomaly detection trends, and exportable risk reports."
        actions={
          <>
            <button onClick={() => handleExport('csv')} className="dc-btn-secondary py-1.5 px-3 text-xs">
              <Download className="h-3.5 w-3.5" /> Export CSV
            </button>
            <button onClick={() => handleExport('json')} className="dc-btn-secondary py-1.5 px-3 text-xs">
              <Download className="h-3.5 w-3.5" /> Export JSON
            </button>
            <button onClick={loadAnalytics} className="dc-btn-secondary py-1.5 px-3 text-xs">
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </button>
          </>
        }
      />

      {/* Explicit Prototype Engineering Disclaimer */}
      <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50/70 px-4 py-3 text-xs text-amber-950">
        <Info className="h-4 w-4 shrink-0 text-amber-700 mt-0.5" />
        <div>
          <strong>Prototype Risk Formula:</strong>{' '}
          <code className="font-mono font-semibold">
            {data?.modelConfig?.formula || 'R = 0.30W + 0.25D + 0.20Rf + 0.15H + 0.10C'}
          </code>{' '}
          (Bands: LOW 0–24, MEDIUM 25–49, HIGH 50–74, CRITICAL 75–100). These weights and bands are initial
          engineering assumptions for inspection prioritisation —{' '}
          <strong>not a scientifically validated flood-prediction model</strong>. Missing essential inputs return{' '}
          <code className="font-mono">INSUFFICIENT_DATA</code>.
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={loadAnalytics} />}

      {loading ? (
        <LoadingState message="Computing explainable drainage analytics..." />
      ) : (
        <>
          {/* Interactive Explainable Risk Calculator */}
          <div className="dc-card p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <h2 className="text-sm font-bold text-[#102A43] flex items-center gap-2">
                  <Calculator className="h-4 w-4 text-[#1769AA]" /> Interactive Explainable Risk Evaluator
                </h2>
                <p className="text-xs text-slate-500">
                  Test how individual factors contribute to the score — clear any essential field (W, D, or Rf) to verify{' '}
                  <code className="font-mono">INSUFFICIENT_DATA</code> safety.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                {liveWeatherRf !== null && (
                  <button
                    type="button"
                    onClick={() => setSimRf(String(liveWeatherRf))}
                    className="text-xs font-medium text-[#0D9488] hover:underline"
                  >
                    Use Live Weather Rf ({liveWeatherRf})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSimW('');
                    setSimD('55');
                    setSimRf('45');
                  }}
                  className="text-xs font-medium text-[#1769AA] hover:underline"
                >
                  Simulate Missing Sensor Input
                </button>
              </div>
            </div>

            <form onSubmit={runRiskSimulator} className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 items-end">
              <div>
                <label className="dc-label" htmlFor="sim-w">W: Water (0.30)</label>
                <input
                  id="sim-w"
                  type="number"
                  min={0}
                  max={100}
                  placeholder="Missing"
                  value={simW}
                  onChange={(e) => setSimW(e.target.value)}
                  className="dc-input font-mono text-xs"
                />
              </div>
              <div>
                <label className="dc-label" htmlFor="sim-d">D: Abnormality (0.25)</label>
                <input
                  id="sim-d"
                  type="number"
                  min={0}
                  max={100}
                  placeholder="Missing"
                  value={simD}
                  onChange={(e) => setSimD(e.target.value)}
                  className="dc-input font-mono text-xs"
                />
              </div>
              <div>
                <label className="dc-label" htmlFor="sim-rf">Rf: Rainfall (0.20)</label>
                <input
                  id="sim-rf"
                  type="number"
                  min={0}
                  max={100}
                  placeholder="Missing"
                  value={simRf}
                  onChange={(e) => setSimRf(e.target.value)}
                  className="dc-input font-mono text-xs"
                />
              </div>
              <div>
                <label className="dc-label" htmlFor="sim-h">H: History (0.15)</label>
                <input
                  id="sim-h"
                  type="number"
                  min={0}
                  max={100}
                  placeholder="Optional"
                  value={simH}
                  onChange={(e) => setSimH(e.target.value)}
                  className="dc-input font-mono text-xs"
                />
              </div>
              <div>
                <label className="dc-label" htmlFor="sim-c">C: Citizen (0.10)</label>
                <input
                  id="sim-c"
                  type="number"
                  min={0}
                  max={100}
                  placeholder="Optional"
                  value={simC}
                  onChange={(e) => setSimC(e.target.value)}
                  className="dc-input font-mono text-xs"
                />
              </div>
              <button type="submit" disabled={simLoading} className="dc-btn-primary text-xs py-2">
                {simLoading ? 'Evaluating...' : 'Compute Risk'}
              </button>
            </form>

            {simResult && (
              <div className="mt-4 rounded-xl border border-slate-200 bg-[#F4F7FB] p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-[#102A43]">Evaluation Output:</span>
                    <RiskBadge category={simResult.category} score={simResult.score} />
                  </div>
                  <ProvenanceBadge provenance={simResult.provenance} />
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">{simResult.explanation}</p>
                {simResult.contributions?.W !== null && (
                  <div className="flex flex-wrap gap-3 pt-1 font-mono text-[11px] text-slate-600">
                    <span>W: +{simResult.contributions.W}</span>
                    <span>D: +{simResult.contributions.D}</span>
                    <span>Rf: +{simResult.contributions.Rf}</span>
                    <span>H: {simResult.contributions.H !== null ? `+${simResult.contributions.H}` : 'N/A'}</span>
                    <span>C: {simResult.contributions.C !== null ? `+${simResult.contributions.C}` : 'N/A'}</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Analytics Charts Row */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Risk Contributions Stacked Bar */}
            <div className="dc-card p-5">
              <h2 className="text-sm font-bold text-[#102A43]">Explainable Risk Contribution by Location</h2>
              <p className="text-xs text-slate-500 mb-4">Weighted point contribution of W, D, Rf, H, and C per drain</p>
              <div className="h-72">
                {stackedData.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-xs text-slate-400">
                    No scored risk assessments available in selected mode.
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={stackedData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis dataKey="drainId" tick={{ fontSize: 10 }} />
                      <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="W" stackId="a" name="Water (W)" fill="#1769AA" />
                      <Bar dataKey="D" stackId="a" name="Abnormality (D)" fill="#DC4545" />
                      <Bar dataKey="Rf" stackId="a" name="Rainfall (Rf)" fill="#16B8C4" />
                      <Bar dataKey="H" stackId="a" name="Vulnerability (H)" fill="#E9A23B" />
                      <Bar dataKey="C" stackId="a" name="Citizen (C)" fill="#0D9488" />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            {/* Rainfall vs Water-Level Pattern */}
            <div className="dc-card p-5">
              <h2 className="text-sm font-bold text-[#102A43]">Rainfall Moisture Index vs. Water Fill (%)</h2>
              <p className="text-xs text-slate-500 mb-4">
                High water fill at low moisture index highlights potential slow drainage or local obstruction
              </p>
              <div className="h-72">
                {(data?.rainfallVsWater || []).length === 0 ? (
                  <div className="h-full flex items-center justify-center text-xs text-slate-400">
                    No sensor correlation samples in selected mode.
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <ScatterChart>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis
                        type="number"
                        dataKey="rainMoistureIndex"
                        name="Moisture Index"
                        domain={[0, 100]}
                        tick={{ fontSize: 11 }}
                      />
                      <YAxis
                        type="number"
                        dataKey="waterFillPercent"
                        name="Water Fill"
                        unit="%"
                        domain={[0, 100]}
                        tick={{ fontSize: 11 }}
                      />
                      <Tooltip cursor={{ strokeDasharray: '3 3' }} />
                      <Scatter
                        name="Sensor Samples"
                        data={data?.rainfallVsWater || []}
                        fill="#1769AA"
                      />
                    </ScatterChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>
          </div>

          {/* Location Comparison & Abnormal Behaviour Table */}
          <div className="dc-card overflow-hidden">
            <div className="border-b border-slate-100 px-5 py-4">
              <h2 className="text-sm font-bold text-[#102A43]">Drainage Location Risk Comparison &amp; Explanations</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3">Drain ID</th>
                    <th className="px-4 py-3">Risk Band</th>
                    <th className="px-4 py-3">Fill %</th>
                    <th className="px-4 py-3">Explainable Rationale</th>
                    <th className="px-4 py-3">Provenance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(data?.locationComparison || [])
                    .filter((row: any) => {
                      if (!globalSearch.trim()) return true;
                      const q = globalSearch.toLowerCase();
                      return (
                        row.drainId.toLowerCase().includes(q) ||
                        (row.name || '').toLowerCase().includes(q) ||
                        (row.explanation || '').toLowerCase().includes(q)
                      );
                    })
                    .map((row: any) => (
                    <tr key={row.drainId} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-mono font-bold text-[#102A43]">{row.drainId}</td>
                      <td className="px-4 py-3">
                        <RiskBadge category={row.riskCategory} score={row.riskScore} />
                      </td>
                      <td className="px-4 py-3 font-mono">
                        {row.fillPercent !== null ? `${row.fillPercent}%` : '—'}
                      </td>
                      <td className="px-4 py-3 text-slate-600 max-w-xl">{row.explanation}</td>
                      <td className="px-4 py-3">
                        <ProvenanceBadge provenance={row.provenance} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Abnormal Behaviour Log */}
          {(data?.abnormalEvents || []).length > 0 && (
            <div className="dc-card p-5 space-y-3">
              <h2 className="text-sm font-bold text-[#102A43] flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-[#E9A23B]" /> Detected Abnormal Drainage Behaviour Events
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {data.abnormalEvents.slice(0, 6).map((evt: any) => (
                  <div key={evt.id} className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-[#1769AA]">{evt.drainCode}</span>
                      <ProvenanceBadge provenance={evt.provenance} />
                    </div>
                    <p className="text-slate-700">{evt.anomalyReason}</p>
                    <div className="text-[11px] text-slate-500">
                      Fill: {evt.waterFillPercent}% &middot; Moisture: {evt.rainIndicatorLevel} &middot;{' '}
                      {new Date(evt.recordedAt).toLocaleString()}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
