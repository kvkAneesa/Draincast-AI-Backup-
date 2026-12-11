import { useDeviceRefresh } from '../services/useDeviceRefresh';
import React, { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import {
  MapPin,
  Cpu,
  Wifi,
  AlertOctagon,
  AlertTriangle,
  ClipboardList,
  MessageSquareWarning,
  RefreshCw,
  ArrowUpRight,
  Bell,
} from 'lucide-react';
import { api, getApiErrorMessage } from '../services/api';
import { getSocket } from '../services/socket';
import { useDataMode } from '../contexts/DataModeContext';
import { PageHeader, LoadingState, ErrorBanner, EmptyState } from '../components/common/StateBlocks';
import { ProvenanceBadge, RiskBadge, SeverityBadge, StatusBadge } from '../components/common/Badges';
import { LiveWeatherWidget } from '../components/common/LiveWeatherWidget';

export function DashboardPage() {
  const { dataMode, globalSearch } = useDataMode();
  const [hours, setHours] = useState<number>(24);
  const [zone, setZone] = useState<string>('ALL');
  const [riskFilter, setRiskFilter] = useState<string>('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<any>(null);

  const fetchSummary = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/dashboard/summary', {
        params: { dataMode, hours, zone, riskCategory: riskFilter },
      });
      setSummary(res.data.data);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to load command centre telemetry.'));
    } finally {
      setLoading(false);
    }
  }, [dataMode, hours, zone, riskFilter]);

  useEffect(() => {
    fetchSummary();
  }, [fetchSummary]);

  useEffect(() => {
    const sock = getSocket();
    const onLive = () => fetchSummary();

    sock.on('alert:created', onLive);
    return () => {

      sock.off('alert:created', onLive);
    };
  }, [fetchSummary]);

  useDeviceRefresh(fetchSummary);

  const kpis = summary?.kpis;
  const charts = summary?.charts;
  const filteredLocations = (summary?.locationEvents || []).filter((loc: any) => {
    if (!globalSearch.trim()) return true;
    const q = globalSearch.toLowerCase();
    return (
      loc.drainId.toLowerCase().includes(q) ||
      loc.name.toLowerCase().includes(q) ||
      loc.zone.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Operational Command Centre"
        subtitle="Real-time urban drainage intelligence, waterlogging risk posture, and municipal response overview."
        actions={
          <>
            <select
              aria-label="Time window filter"
              value={hours}
              onChange={(e) => setHours(Number(e.target.value))}
              className="dc-input w-auto py-1.5 text-xs"
            >
              <option value={6}>Last 6 Hours</option>
              <option value={24}>Last 24 Hours</option>
              <option value={48}>Last 48 Hours</option>
              <option value={168}>Last 7 Days</option>
            </select>
            <select
              aria-label="Zone filter"
              value={zone}
              onChange={(e) => setZone(e.target.value)}
              className="dc-input w-auto py-1.5 text-xs"
            >
              <option value="ALL">All Zones</option>
              {(summary?.availableZones || []).map((z: string) => (
                <option key={z} value={z}>
                  {z}
                </option>
              ))}
            </select>
            <select
              aria-label="Risk category filter"
              value={riskFilter}
              onChange={(e) => setRiskFilter(e.target.value)}
              className="dc-input w-auto py-1.5 text-xs"
            >
              <option value="ALL">All Risk Bands</option>
              <option value="CRITICAL">Critical</option>
              <option value="HIGH">High</option>
              <option value="MEDIUM">Medium</option>
              <option value="LOW">Low</option>
              <option value="INSUFFICIENT_DATA">Insufficient Data</option>
            </select>
            <button onClick={fetchSummary} className="dc-btn-secondary py-1.5 px-3 text-xs">
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </button>
          </>
        }
      />

      {error && <ErrorBanner message={error} onRetry={fetchSummary} />}

      {loading && !summary ? (
        <LoadingState message="Synchronising urban drainage telemetry..." />
      ) : !summary ? (
        <EmptyState
          title="No telemetry data available"
          description="Switch the provenance filter or register a drainage asset to view live operational data."
        />
      ) : (
        <>
          {/* KPI Grid */}
          <div className="grid grid-cols-2 md:grid-cols-4 2xl:grid-cols-7 gap-3">
            {[
              {
                label: 'Drain Locations',
                value: kpis.totalDrains,
                icon: MapPin,
                tone: 'text-[#3666da] bg-[#3666da]/10',
                to: '/digital-twin',
              },
              {
                label: 'Connected Sensors',
                value: kpis.connectedDevices,
                icon: Cpu,
                tone: 'text-[#0D9488] bg-[#0D9488]/10',
                to: '/drain-intelligence',
              },
              {
                label: 'Devices Online',
                value: `${kpis.onlineDevices}/${kpis.connectedDevices}`,
                icon: Wifi,
                tone: 'text-[#16A36A] bg-[#16A36A]/10',
                to: '/drain-intelligence',
              },
              {
                label: 'Critical Risk',
                value: kpis.criticalRiskLocations,
                icon: AlertOctagon,
                tone: 'text-[#DC4545] bg-[#DC4545]/10',
                to: '/analytics',
              },
              {
                label: 'High Risk',
                value: kpis.highRiskLocations,
                icon: AlertTriangle,
                tone: 'text-[#E9A23B] bg-[#E9A23B]/15',
                to: '/analytics',
              },
              {
                label: 'Open Tasks',
                value: kpis.openInspectionTasks,
                icon: ClipboardList,
                tone: 'text-[#102A43] bg-slate-100',
                to: '/officer-workspace',
              },
              {
                label: 'Pending Reports',
                value: kpis.pendingCitizenReports,
                icon: MessageSquareWarning,
                tone: 'text-[#2d53c8] bg-white/75',
                to: '/citizen-reporting',
              },
            ].map((card) => {
              const Icon = card.icon;
              return (
                <Link
                  key={card.label}
                  to={card.to}
                  className="dc-card p-4 hover:border-[#3666da]/50 transition-colors group"
                >
                  <div className="flex items-center justify-between">
                    <div className={`rounded-lg p-2 ${card.tone}`}>
                      <Icon className="h-4 w-4" />
                    </div>
                    <ArrowUpRight className="h-3.5 w-3.5 text-slate-400 group-hover:text-[#3666da]" />
                  </div>
                  <div className="mt-3 text-3xl font-semibold tracking-tight tabular-nums text-[#102A43]">{card.value}</div>
                  <div className="mt-0.5 text-xs font-medium text-slate-700">{card.label}</div>
                </Link>
              );
            })}
          </div>

          {/* Live Weather Context */}
          <LiveWeatherWidget locations={summary?.locationEvents || []} />

          {/* Primary Telemetry Charts Row */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* 1. Water-Level Trend */}
            <div className="dc-card p-5 lg:col-span-7">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-sm font-bold text-[#102A43]">Water-Level Fill Trend (%)</h2>
                  <p className="text-xs text-slate-500">
                    Derived from calibrated JSN-SR04T ultrasonic mount height across active nodes
                  </p>
                </div>
                <Link to="/drain-intelligence" className="text-xs font-semibold text-[#3666da] hover:underline">
                  Inspect Sensors &rarr;
                </Link>
              </div>
              <div className="h-64 w-full">
                {charts.telemetryTrends.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-xs text-slate-400">
                    No sensor readings in selected window.
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={charts.telemetryTrends}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} />
                      <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 11, fill: '#64748B' }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Area
                        type="monotone"
                        dataKey="peakWaterFillPercent"
                        name="Peak Fill %"
                        stroke="#DC4545"
                        fill="#DC4545"
                        fillOpacity={0.12}
                        strokeWidth={2}
                      />
                      <Area
                        type="monotone"
                        dataKey="avgWaterFillPercent"
                        name="Mean Fill %"
                        stroke="#3666da"
                        fill="#3666da"
                        fillOpacity={0.18}
                        strokeWidth={2}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            {/* 2. Rainfall Context */}
            <div className="dc-card p-5 lg:col-span-5">
              <div className="mb-4">
                <h2 className="text-sm font-bold text-[#102A43]">Rainfall Moisture Context Index</h2>
                <p className="text-xs text-slate-500">
                  Uncalibrated ESP32 rain sensor wetness index (0-100; not calibrated rainfall in mm)
                </p>
              </div>
              <div className="h-64 w-full">
                {charts.telemetryTrends.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-xs text-slate-400">
                    No moisture telemetry in selected window.
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={charts.telemetryTrends}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} />
                      <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#64748B' }} />
                      <Tooltip />
                      <Area
                        type="monotone"
                        dataKey="avgRainMoistureIndex"
                        name="Moisture Index"
                        stroke="#0D9488"
                        fill="#77aaee"
                        fillOpacity={0.22}
                        strokeWidth={2}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>
          </div>

          {/* Secondary Operational Charts Row */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            {/* 3. Risk Distribution */}
            <div className="dc-card p-5">
              <h2 className="text-sm font-bold text-[#102A43]">Risk Category Distribution</h2>
              <p className="text-xs text-slate-500 mb-3">Prototype weighted bands</p>
              <div className="h-52">
                {charts.riskDistribution.every((d: any) => d.value === 0) ? (
                  <div className="h-full flex items-center justify-center text-xs text-slate-400">
                    No drainage assets in selected mode.
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={charts.riskDistribution.filter((d: any) => d.value > 0)}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={42}
                        outerRadius={70}
                        paddingAngle={3}
                      >
                        {charts.riskDistribution
                          .filter((d: any) => d.value > 0)
                          .map((entry: any) => (
                            <Cell key={entry.name} fill={entry.color} />
                          ))}
                      </Pie>
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                    </PieChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            {/* 4. Alert History */}
            <div className="dc-card p-5">
              <h2 className="text-sm font-bold text-[#102A43]">Alert History by Severity</h2>
              <p className="text-xs text-slate-500 mb-3">Deduplicated event records</p>
              <div className="h-52">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={charts.alertHistory}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="severity" tick={{ fontSize: 10 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="count" name="Alerts" fill="#3666da" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* 5. Inspection Task Status */}
            <div className="dc-card p-5">
              <h2 className="text-sm font-bold text-[#102A43]">Inspection Task Pipeline</h2>
              <p className="text-xs text-slate-500 mb-3">Field workflow progression</p>
              <div className="h-52">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={charts.taskStatusDistribution}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="status" tick={{ fontSize: 9 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="count" name="Tasks" fill="#0D9488" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* 6. Device Connectivity */}
            <div className="dc-card p-5">
              <h2 className="text-sm font-bold text-[#102A43]">ESP32 Connectivity Health</h2>
              <p className="text-xs text-slate-500 mb-3">Based on last-seen heartbeat</p>
              <div className="h-52">
                {charts.deviceConnectivity.every((d: any) => d.count === 0) ? (
                  <div className="h-full flex items-center justify-center text-xs text-slate-400">
                    No devices in selected mode.
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={charts.deviceConnectivity.filter((d: any) => d.count > 0)}
                        dataKey="count"
                        nameKey="status"
                        innerRadius={42}
                        outerRadius={70}
                        paddingAngle={3}
                      >
                        {charts.deviceConnectivity
                          .filter((d: any) => d.count > 0)
                          .map((entry: any) => (
                            <Cell key={entry.status} fill={entry.color} />
                          ))}
                      </Pie>
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                    </PieChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>
          </div>

          {/* Bottom Split: Location Summary Table + Recent Alerts */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            <div className="dc-card xl:col-span-8 overflow-hidden">
              <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
                <div>
                  <h2 className="text-sm font-bold text-[#102A43]">Location-Based Drainage Event Summary</h2>
                  <p className="text-xs text-slate-500">Click any drainage location to drill into GIS Digital Twin</p>
                </div>
                <Link to="/digital-twin" className="text-xs font-semibold text-[#3666da] hover:underline">
                  Open GIS Map &rarr;
                </Link>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Drain ID</th>
                      <th className="px-4 py-3 font-semibold">Location &amp; Zone</th>
                      <th className="px-4 py-3 font-semibold">Water Depth</th>
                      <th className="px-4 py-3 font-semibold">Risk Band</th>
                      <th className="px-4 py-3 font-semibold">Provenance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredLocations.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-6 text-center text-xs text-slate-400">
                          No drainage locations match your active search or filters.
                        </td>
                      </tr>
                    ) : (
                      filteredLocations.map((loc: any) => (
                      <tr key={loc.drainId} className="hover:bg-slate-50/80">
                        <td className="px-4 py-3 font-mono font-semibold text-[#3666da]">
                          <Link to={`/digital-twin?drain=${loc.drainId}`} className="hover:underline">
                            {loc.drainId}
                          </Link>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-[#102A43]">{loc.name}</div>
                          <div className="text-[11px] text-slate-500">
                            {loc.zone} &middot; {loc.ward}
                          </div>
                        </td>
                        <td className="px-4 py-3 font-mono">
                          {loc.latestWaterDepthCm !== null ? (
                            <span>
                              {loc.latestWaterDepthCm} / {loc.depthCm} cm
                            </span>
                          ) : (
                            <span className="text-slate-400">No reading</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <RiskBadge category={loc.latestRiskCategory} score={loc.latestRiskScore} />
                        </td>
                        <td className="px-4 py-3">
                          <ProvenanceBadge provenance={loc.provenance} />
                        </td>
                      </tr>
                    ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Recent Alerts */}
            <div className="dc-card xl:col-span-4 flex flex-col">
              <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
                <div className="flex items-center gap-2">
                  <Bell className="h-4 w-4 text-[#DC4545]" />
                  <h2 className="text-sm font-bold text-[#102A43]">Recent Alerts</h2>
                </div>
                <Link to="/alerts" className="text-xs font-semibold text-[#3666da] hover:underline">
                  Manage All &rarr;
                </Link>
              </div>
              <div className="divide-y divide-slate-100 flex-1">
                {(summary.recentAlerts || []).length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">No recent alerts.</div>
                ) : (
                  summary.recentAlerts.slice(0, 5).map((alert: any) => (
                    <div key={alert._id} className="p-4 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <SeverityBadge severity={alert.severity} />
                          <StatusBadge status={alert.status} />
                        </div>
                        <span className="font-mono text-[10px] text-slate-400">{alert.drainCode || 'SYSTEM'}</span>
                      </div>
                      <p className="text-xs font-semibold text-[#102A43]">{alert.title}</p>
                      <p className="text-[11px] text-slate-600 line-clamp-2">{alert.explanation}</p>
                      <div className="flex items-center justify-between pt-1">
                        <ProvenanceBadge provenance={alert.provenance} />
                        <span className="text-[10px] text-slate-400">
                          {new Date(alert.lastTriggeredAt).toLocaleString()}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
