import { RealSensor } from '../components/common/RealSensor';
import { useDeviceRefresh } from '../services/useDeviceRefresh';
import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from 'recharts';
import {
  Activity,
  Cpu,
  WifiOff,
  Sliders,
  AlertTriangle,
  CheckCircle2,
  Radio,
  Save,
  Info,
} from 'lucide-react';
import { api, getApiErrorMessage } from '../services/api';
import { getSocket } from '../services/socket';
import { useDataMode } from '../contexts/DataModeContext';
import { useAuth } from '../contexts/AuthContext';
import { DrainAsset } from '../types';
import { PageHeader, LoadingState, ErrorBanner, EmptyState } from '../components/common/StateBlocks';
import { ConnectivityBadge, ProvenanceBadge, RiskBadge } from '../components/common/Badges';

export function DrainIntelligencePage() {
  const { dataMode, globalSearch } = useDataMode();
  const { hasRole } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const [drains, setDrains] = useState<DrainAsset[]>([]);
  const [selectedCode, setSelectedCode] = useState<string>(searchParams.get('drain') || '');
  const [detail, setDetail] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [socketConnected, setSocketConnected] = useState(false);

  // Calibration & threshold edit state
  const [mountHeight, setMountHeight] = useState(150);
  const [warnCm, setWarnCm] = useState(95);
  const [critCm, setCritCm] = useState(125);
  const [rainDry, setRainDry] = useState(4095);
  const [rainWet, setRainWet] = useState(800);
  const [savingCal, setSavingCal] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const detailCounterRef = useRef(0);

  const canConfigure = hasRole('SUPER_ADMIN', 'MUNICIPAL_ADMIN', 'TECHNICAL_OPERATOR');

  const loadDrains = useCallback(async (background = false) => {
    if (!background) setLoading(true);
    setError(null);
    try {
      const res = await api.get('/drains', { params: { dataMode } });
      const list: DrainAsset[] = res.data.data || [];
      setDrains(list);
      setSelectedCode((prev) => {
        if (list.length === 0) return '';
        if (prev && list.some((d) => d.drainId === prev)) return prev;
        return list[0].drainId;
      });
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to fetch drainage nodes.'));
    } finally {
      setLoading(false);
    }
  }, [dataMode]);

  const loadDetail = useCallback(async (code: string, background = false) => {
    if (!code) return;
    const reqId = ++detailCounterRef.current;
    setDetailError(null);
    try {
      const res = await api.get(`/drains/${code}`);
      if (reqId !== detailCounterRef.current) return;
      const d = res.data.data;
      setDetail(d);
      if (background) return;
      setWarnCm(d.drain.warningLevelCm);
      setCritCm(d.drain.criticalLevelCm);
      if (d.device?.calibration) {
        setMountHeight(d.device.calibration.sensorMountHeightCm);
        setRainDry(d.device.calibration.rainDryBaseline);
        setRainWet(d.device.calibration.rainWetBaseline);
      }
    } catch (err) {
      if (reqId !== detailCounterRef.current) return;
      setDetail(null);
      setDetailError(getApiErrorMessage(err, `Failed to load telemetry for ${code}.`));
    }
  }, []);

  useEffect(() => {
    loadDrains();
  }, [loadDrains]);

  useEffect(() => {
    if (selectedCode) {
      loadDetail(selectedCode);
      setSearchParams({ drain: selectedCode });
    }
  }, [selectedCode, loadDetail, setSearchParams]);

  useEffect(() => {
    const sock = getSocket();
    setSocketConnected(sock.connected);
    const onConnect = () => setSocketConnected(true);
    const onDisconnect = () => setSocketConnected(false);
    sock.on('connect', onConnect);
    sock.on('disconnect', onDisconnect);
    if (selectedCode) sock.emit('subscribe:drain', selectedCode);

    return () => {
      sock.off('connect', onConnect);
      sock.off('disconnect', onDisconnect);
      if (selectedCode) sock.emit('unsubscribe:drain', selectedCode);
    };
  }, [selectedCode, loadDetail]);

  useDeviceRefresh(useCallback(() => {
    loadDrains(true);
    if (selectedCode) loadDetail(selectedCode, true);
  }, [selectedCode, loadDrains, loadDetail]));

  const saveCalibration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail?.drain) return;
    setSaveMsg(null);
    setSaveError(null);

    if (!Number.isFinite(mountHeight) || mountHeight < 20 || mountHeight > 1000) {
      setSaveError('Sensor mount height must be between 20 cm and 1000 cm.');
      return;
    }
    if (!Number.isFinite(warnCm) || !Number.isFinite(critCm) || warnCm < 5 || warnCm >= critCm || critCm > detail.drain.depthCm) {
      setSaveError(
        `Warning depth (${warnCm} cm) must be >= 5 cm and less than Critical depth (${critCm} cm), and Critical depth must not exceed Drain depth (${detail.drain.depthCm} cm).`
      );
      return;
    }
    if (!Number.isFinite(rainDry) || !Number.isFinite(rainWet) || rainDry < 0 || rainDry > 4095 || rainWet < 0 || rainWet > 4095 || rainDry === rainWet) {
      setSaveError('Rain Dry & Wet ADC baselines must be distinct values between 0 and 4095.');
      return;
    }

    setSavingCal(true);
    try {
      await api.patch(`/drains/${detail.drain.drainId}`, {
        warningLevelCm: Number(warnCm),
        criticalLevelCm: Number(critCm),
      });
      if (detail.device?.id) {
        await api.patch(`/devices/${detail.device.id}`, {
          calibration: {
            sensorMountHeightCm: Number(mountHeight),
            rainDryBaseline: Number(rainDry),
            rainWetBaseline: Number(rainWet),
          },
        });
      }
      setSaveMsg('Calibration & alert thresholds saved and audit-logged.');
      await loadDetail(detail.drain.drainId);
    } catch (err) {
      setSaveError(getApiErrorMessage(err, 'Failed to save calibration settings.'));
    } finally {
      setSavingCal(false);
    }
  };

  const filteredDrains = drains.filter((d) => {
    if (!globalSearch.trim()) return true;
    const q = globalSearch.toLowerCase();
    return (
      d.drainId.toLowerCase().includes(q) ||
      d.name.toLowerCase().includes(q) ||
      d.zone.toLowerCase().includes(q)
    );
  });

  const chartData = (detail?.recentReadings || []).map((r: any) => ({
    time: new Date(r.recordedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    waterDepthCm: r.derivedWaterDepthCm,
    fillPercent: r.waterFillPercent,
    rainRaw: r.rainSensorRaw,
    anomaly: r.anomalyFlag,
  }));

  const latestReading = detail?.recentReadings?.[detail.recentReadings.length - 1] || null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Drain Intelligence & ESP32 Telemetry"
        subtitle="Calibrated ultrasonic depth derivation, moisture indicators, anomaly baselines, and device health."
        actions={
          <div className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold">
            <Radio className={`h-3.5 w-3.5 ${socketConnected ? 'text-[#16A36A]' : 'text-slate-400'}`} />
            Server (Socket.IO): {socketConnected ? 'Connected' : 'Standby'}
          </div>
        }
      />

      <RealSensor drains={drains} onSaved={code => {
        setSelectedCode(code);
        loadDrains(true);
      }} />

      {error && <ErrorBanner message={error} onRetry={() => loadDrains()} />}

      {loading ? (
        <LoadingState message="Loading drain telemetry directory..." />
      ) : filteredDrains.length === 0 ? (
        <EmptyState
          title="No drainage telemetry nodes available"
          description="Switch the data provenance filter or register a drainage asset & ESP32 sensor in Settings."
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left Asset Directory */}
          <div className="lg:col-span-4 xl:col-span-3 space-y-2.5">
            {filteredDrains.map((d) => (
              <button
                key={d.drainId}
                type="button"
                onClick={() => setSelectedCode(d.drainId)}
                className={`w-full text-left dc-card p-3.5 transition-all ${
                  selectedCode === d.drainId
                    ? 'ring-2 ring-[#1769AA] border-[#1769AA]'
                    : 'hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-bold text-[#1769AA]">{d.drainId}</span>
                  <ConnectivityBadge status={d.connectivity} />
                </div>
                <div className="mt-1 text-xs font-semibold text-[#102A43] break-words">{d.name}</div>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5">
                  <RiskBadge category={d.latestRiskCategory} score={d.latestRiskScore} />
                  <ProvenanceBadge provenance={d.provenance} />
                </div>
              </button>
            ))}
          </div>

          {/* Right Sensor Workspace */}
          <div className="lg:col-span-8 xl:col-span-9 space-y-5">
            {detailError ? (
              <ErrorBanner message={detailError} onRetry={() => loadDetail(selectedCode)} />
            ) : !detail || detail.drain.drainId !== selectedCode ? (
              <LoadingState message="Select a drainage asset to inspect sensor telemetry..." />
            ) : (
              <>
                <div className="dc-card flex flex-wrap items-center gap-2 px-4 py-3 text-xs text-slate-600">
                  <ConnectivityBadge status={detail.connectivity} />
                  {detail.device?.isDemo && <span>Simulated device</span>}
                  <span>Last heartbeat or reading · {detail.device?.lastSeenAt
                    ? new Date(detail.device.lastSeenAt).toLocaleString() : 'None'}</span>
                  <span>Last sensor reading · {latestReading
                    ? new Date(latestReading.recordedAt).toLocaleString() : 'None'}</span>
                </div>
                {detail.offlineBanner && (
                  <div className="flex items-center gap-3 rounded-xl border border-[#DC4545]/40 bg-red-50 px-4 py-3 text-xs font-semibold text-[#991B1B]">
                    <WifiOff className="h-4 w-4 shrink-0" />
                    <span>{detail.device?.isDemo
                      ? latestReading ? 'Offline demo scenario. Showing historical readings.' : 'Demo scenario with no sensor readings.'
                      : detail.offlineBanner + ' — Live telemetry halted until ESP32 reconnects.'}</span>
                  </div>
                )}

                {detail.drain.latestRiskCategory === 'INSUFFICIENT_DATA' && (
                  <div className="flex items-center gap-3 rounded-xl border border-slate-300 bg-slate-100 px-4 py-3 text-xs font-semibold text-slate-800">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-slate-600" />
                    <span>INSUFFICIENT DATA FOR RISK ASSESSMENT — Waiting for authenticated sensor packets.</span>
                  </div>
                )}

                {/* Sensor Telemetry Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 2xl:grid-cols-4 gap-3 [overflow-wrap:anywhere]">
                  <div className="dc-card p-4">
                    <div className="text-[11px] font-semibold uppercase text-slate-500">Derived Water Depth</div>
                    <div className="mt-1.5 text-2xl font-bold font-mono text-[#102A43]">
                      {latestReading ? `${latestReading.derivedWaterDepthCm} cm` : '—'}
                    </div>
                    <div className="mt-1 text-[11px] text-slate-500">
                      {latestReading
                        ? `${latestReading.waterFillPercent}% of ${detail.drain.depthCm}cm (raw dist: ${latestReading.waterLevelDistanceCm}cm)`
                        : 'No reading available'}
                    </div>
                  </div>

                  <div className="dc-card p-4">
                    <div className="text-[11px] font-semibold uppercase text-slate-500">Rain Moisture Sensor</div>
                    <div className="mt-1.5 text-xl font-bold font-mono text-[#0D9488]">
                      {latestReading ? latestReading.rainIndicatorLevel.replace(/_/g, ' ') : '—'}
                    </div>
                    <div className="mt-1 text-[11px] text-slate-500">
                      {latestReading
                        ? `Raw ADC: ${latestReading.rainSensorRaw} (uncalibrated proxy)`
                        : 'No reading available'}
                    </div>
                  </div>

                  <div className="dc-card p-4">
                    <div className="text-[11px] font-semibold uppercase text-slate-500">Behaviour Status</div>
                    <div className="mt-1.5 flex items-center gap-1.5 text-sm font-bold">
                      {latestReading?.anomalyFlag ? (
                        <span className="text-[#DC4545] flex items-center gap-1">
                          <AlertTriangle className="h-4 w-4" /> ABNORMAL
                        </span>
                      ) : latestReading ? (
                        <span className="text-[#16A36A] flex items-center gap-1">
                          <CheckCircle2 className="h-4 w-4" /> NORMAL
                        </span>
                      ) : (
                        <span className="text-slate-400">NO DATA</span>
                      )}
                    </div>
                    <div className="mt-1 text-[11px] text-slate-500 break-words">
                      {latestReading ? latestReading.anomalyReason || 'Within expected drainage baseline' : 'No readings to assess'}
                    </div>
                  </div>

                  <div className="dc-card p-4">
                    <div className="text-[11px] font-semibold uppercase text-slate-500">ESP32 Hardware</div>
                    <div className="mt-1.5 font-mono text-sm font-bold text-[#102A43]">
                      {detail.device?.deviceId || 'Unassigned'}
                    </div>
                    <div className="mt-1 text-[11px] text-slate-500">
                      {detail.device
                        ? `${detail.device.hardwareType} · FW ${detail.device.firmwareVersion}`
                        : 'No device linked'}
                    </div>
                  </div>
                </div>

                {/* Historical Graph */}
                <div className="dc-card p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                    <div>
                      <h2 className="text-sm font-bold text-[#102A43] flex items-center gap-2">
                        <Activity className="h-4 w-4 text-[#1769AA]" /> Historical Water Depth &amp; Thresholds
                      </h2>
                      <p className="text-xs text-slate-500">
                        Warning threshold: {detail.drain.warningLevelCm} cm &middot; Critical threshold:{' '}
                        {detail.drain.criticalLevelCm} cm
                      </p>
                    </div>
                    <ProvenanceBadge provenance={latestReading?.provenance ?? detail.drain.provenance} />
                  </div>
                  <div className="h-64 w-full">
                    {chartData.length === 0 ? (
                      <div className="h-full flex items-center justify-center text-xs text-slate-400">
                        No historical readings recorded for this device yet.
                      </div>
                    ) : (
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={chartData}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                          <XAxis dataKey="time" tick={{ fontSize: 11, fill: '#64748B' }} />
                          <YAxis domain={[0, detail.drain.depthCm]} unit="cm" tick={{ fontSize: 11 }} />
                          <Tooltip />
                          <ReferenceLine
                            y={detail.drain.warningLevelCm}
                            stroke="#E9A23B"
                            strokeDasharray="4 4"
                            label={{ value: 'Warning', fill: '#9A5B06', fontSize: 10 }}
                          />
                          <ReferenceLine
                            y={detail.drain.criticalLevelCm}
                            stroke="#DC4545"
                            strokeDasharray="4 4"
                            label={{ value: 'Critical', fill: '#B42323', fontSize: 10 }}
                          />
                          <Line
                            type="monotone"
                            dataKey="waterDepthCm"
                            name="Water Depth (cm)"
                            stroke="#1769AA"
                            strokeWidth={2.5}
                            dot={{ r: 3 }}
                          />
                        </LineChart>
                      </ResponsiveContainer>
                    )}
                  </div>
                </div>

                {/* Measurement Methodology & Calibration Form */}
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
                  <div className="dc-card p-5 xl:col-span-5 space-y-3">
                    <h3 className="text-sm font-bold text-[#102A43] flex items-center gap-2">
                      <Cpu className="h-4 w-4 text-[#0D9488]" /> Measurement &amp; Calibration Method
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {detail.device?.calibration?.measurementMethodNote ||
                        'Ultrasonic sensor distance is converted using sensor mount height. Rain ADC values are uncalibrated moisture proxies.'}
                    </p>
                    <div className="rounded-lg bg-sky-50 border border-sky-200 p-3 text-[11px] text-[#102A43] space-y-1">
                      <div className="font-semibold flex items-center gap-1">
                        <Info className="h-3.5 w-3.5 text-[#1769AA]" /> Engineering Safeguards
                      </div>
                      <p>&bull; Raw JSN-SR04T ultrasonic distance is NOT assumed to equal water depth.</p>
                      <p>&bull; Raw rain sensor analog ADC (0–4095) is NOT reported as rainfall in mm.</p>
                      <p>&bull; ESP32 Echo pin requires a 5V-to-3.3V voltage divider or level shifter.</p>
                    </div>
                  </div>

                  <form onSubmit={saveCalibration} className="dc-card p-5 xl:col-span-7 space-y-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-bold text-[#102A43] flex items-center gap-2">
                        <Sliders className="h-4 w-4 text-[#1769AA]" /> Threshold &amp; Calibration Settings
                      </h3>
                      {!canConfigure && (
                        <span className="text-[11px] text-slate-500">Read-only for your role</span>
                      )}
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="dc-label" htmlFor="cal-mount-height">Mount Height (cm)</label>
                        <input
                          id="cal-mount-height"
                          type="number"
                          min={20}
                          max={1000}
                          value={mountHeight}
                          onChange={(e) => setMountHeight(Number(e.target.value))}
                          disabled={!canConfigure}
                          className="dc-input font-mono text-xs"
                        />
                      </div>
                      <div>
                        <label className="dc-label" htmlFor="cal-warn-cm">Warning Depth (cm)</label>
                        <input
                          id="cal-warn-cm"
                          type="number"
                          min={5}
                          max={950}
                          value={warnCm}
                          onChange={(e) => setWarnCm(Number(e.target.value))}
                          disabled={!canConfigure}
                          className="dc-input font-mono text-xs"
                        />
                      </div>
                      <div>
                        <label className="dc-label" htmlFor="cal-crit-cm">Critical Depth (cm)</label>
                        <input
                          id="cal-crit-cm"
                          type="number"
                          min={10}
                          max={990}
                          value={critCm}
                          onChange={(e) => setCritCm(Number(e.target.value))}
                          disabled={!canConfigure}
                          className="dc-input font-mono text-xs"
                        />
                      </div>
                      <div>
                        <label className="dc-label" htmlFor="cal-rain-dry">Rain Dry ADC</label>
                        <input
                          id="cal-rain-dry"
                          type="number"
                          min={0}
                          max={4095}
                          value={rainDry}
                          onChange={(e) => setRainDry(Number(e.target.value))}
                          disabled={!canConfigure}
                          className="dc-input font-mono text-xs"
                        />
                      </div>
                      <div>
                        <label className="dc-label" htmlFor="cal-rain-wet">Rain Wet ADC</label>
                        <input
                          id="cal-rain-wet"
                          type="number"
                          min={0}
                          max={4095}
                          value={rainWet}
                          onChange={(e) => setRainWet(Number(e.target.value))}
                          disabled={!canConfigure}
                          className="dc-input font-mono text-xs"
                        />
                      </div>
                    </div>
                    {saveError && (
                      <p role="alert" className="text-xs font-medium text-[#DC4545]">
                        {saveError}
                      </p>
                    )}
                    {saveMsg && (
                      <p role="status" className="text-xs font-medium text-[#0D9488]">
                        {saveMsg}
                      </p>
                    )}
                    {canConfigure && (
                      <button type="submit" disabled={savingCal} className="dc-btn-primary text-xs">
                        <Save className="h-3.5 w-3.5" /> {savingCal ? 'Saving...' : 'Save Calibration'}
                      </button>
                    )}
                  </form>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
