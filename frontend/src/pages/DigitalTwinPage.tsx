import { useDeviceRefresh } from '../services/useDeviceRefresh';
import { IndiaLocation, useLivePosition, type Position } from '../components/common/IndiaLocation';
import { DrainMap, useGoogleMaps } from '../components/common/GoogleLocation';
import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { MapContainer, TileLayer, CircleMarker, Popup, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Search,
  RefreshCw,
  Info,
  AlertTriangle,
  WifiOff,
  ClipboardCheck,
  MessageSquareWarning,
  X,
} from 'lucide-react';
import { api, getApiErrorMessage } from '../services/api';
import { useDataMode } from '../contexts/DataModeContext';
import { DrainAsset, RiskCategory } from '../types';
import { PageHeader, LoadingState, ErrorBanner } from '../components/common/StateBlocks';
import { ConnectivityBadge, ProvenanceBadge, RiskBadge, StatusBadge } from '../components/common/Badges';

const RISK_COLORS: Record<RiskCategory, string> = {
  LOW: '#16A36A',
  MEDIUM: '#1769AA',
  HIGH: '#E9A23B',
  CRITICAL: '#DC4545',
  INSUFFICIENT_DATA: '#64748B',
};

function LocationFocus({ point, focused, live }: { point?: Position; focused: boolean; live: boolean }) {
  const map = useMap();
  useEffect(() => {
    if (point && focused) map.panTo(point);
  }, [map, point, focused]);
  return point && live ? (
    <CircleMarker center={point} radius={8} pathOptions={{ color: 'white', fillColor: '#3666da', fillOpacity: 1 }}>
      <Popup>My live location</Popup>
    </CircleMarker>
  ) : null;
}

function FlyToAsset({ coords }: { coords: [number, number] | null }) {
  const map = useMap();
  useEffect(() => {
    if (coords) {
      map.flyTo([coords[1], coords[0]], 13, { duration: 0.7 });
    }
  }, [coords, map]);
  return null;
}

export function DigitalTwinPage() {
  const { dataMode, globalSearch } = useDataMode();
  const [searchParams, setSearchParams] = useSearchParams();

  const [drains, setDrains] = useState<DrainAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [riskFilter, setRiskFilter] = useState('ALL');
  const [connFilter, setConnFilter] = useState('ALL');

  const [selectedCode, setSelectedCode] = useState<string | null>(searchParams.get('drain'));
  const [detail, setDetail] = useState<any>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const fetchCounterRef = useRef(0);
  const detailCounterRef = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 250);
    return () => clearTimeout(timer);
  }, [search]);

  const effectiveSearch = (debouncedSearch || globalSearch).trim();

  const loadDrains = useCallback(async (background = false) => {
    const reqId = ++fetchCounterRef.current;
    if (!background) setLoading(true);
    setError(null);
    try {
      const res = await api.get('/drains', {
        params: {
          dataMode,
          riskCategory: riskFilter,
          connectivity: connFilter,
          search: effectiveSearch || undefined,
        },
      });
      if (reqId === fetchCounterRef.current) {
        const next: DrainAsset[] = res.data.data || [];
        setDrains(previous => background && JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
      }
    } catch (err) {
      if (reqId === fetchCounterRef.current) {
        setError(getApiErrorMessage(err, 'Failed to load geospatial drainage assets.'));
      }
    } finally {
      if (reqId === fetchCounterRef.current) {
        setLoading(false);
      }
    }
  }, [dataMode, riskFilter, connFilter, effectiveSearch]);

  useEffect(() => {
    loadDrains();
  }, [loadDrains]);

  useDeviceRefresh(useCallback(() => {
    loadDrains(true);
    if (!selectedCode) return;
    const id = detailCounterRef.current;
    api.get('/drains/' + selectedCode).then(res => {
      if (id === detailCounterRef.current) setDetail(res.data.data);
    }).catch(err => {
      if (id === detailCounterRef.current) setDetailError(getApiErrorMessage(err, 'Could not refresh asset.'));
    });
  }, [loadDrains, selectedCode]));

  const openDrainDetail = useCallback(
    async (drainId: string) => {
      const reqId = ++detailCounterRef.current;
      setSelectedCode(drainId);
      setSearchParams({ drain: drainId });
      setDetailLoading(true);
      setDetailError(null);
      try {
        const res = await api.get(`/drains/${drainId}`);
        if (reqId === detailCounterRef.current) {
          setDetail(res.data.data);
        }
      } catch (err) {
        if (reqId === detailCounterRef.current) {
          setDetail(null);
          setDetailError(getApiErrorMessage(err, `Failed to load telemetry for ${drainId}.`));
        }
      } finally {
        if (reqId === detailCounterRef.current) {
          setDetailLoading(false);
        }
      }
    },
    [setSearchParams]
  );

  useEffect(() => {
    const paramDrain = searchParams.get('drain');
    if (paramDrain && paramDrain !== selectedCode) {
      openDrainDetail(paramDrain);
    } else if (paramDrain && !detail && !detailLoading && !detailError) {
      openDrainDetail(paramDrain);
    } else if (!paramDrain && selectedCode) {
      setSelectedCode(null);
      setDetail(null);
      setDetailError(null);
    }
  }, [searchParams, selectedCode, detail, detailLoading, detailError, openDrainDetail]);

  const defaultCenter: [number, number] =
    drains.length > 0 ? [drains[0].location.coordinates[1], drains[0].location.coordinates[0]] : [12.9716, 77.5946];

  const maps = useGoogleMaps();
  const [city, setCity] = useState<Position>();
  const { position, status } = useLivePosition(!city);
  const focus = city || position;
  const assetPopup = (drain: DrainAsset) => (
    <div className="min-w-[200px] space-y-1.5 text-xs">
      <div className="font-mono font-bold text-[#1769AA]">{drain.drainId}</div>
      <div className="font-semibold text-[#102A43]">{drain.name}</div>
      <div className="text-[11px] text-slate-600">
        Risk: <strong>{drain.latestRiskCategory}</strong>{' '}
        {drain.latestRiskScore !== null ? `(${drain.latestRiskScore}/100)` : ''}
      </div>
      <div className="text-[11px] text-slate-600">
        Status: <strong>{drain.connectivity}</strong> &middot;{' '}
        <span className="font-mono">{drain.coordinateProvenance}</span>
      </div>
      <button
        onClick={() => openDrainDetail(drain.drainId)}
        className="mt-1 w-full rounded bg-[#1769AA] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#13568D]"
      >
        Open Full Asset Panel
      </button>
    </div>
  );
  const selectedDrainObj = drains.find((d) => d.drainId === selectedCode);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Drainage Digital Twin & GIS"
        subtitle="Geospatial asset monitoring with risk classification, sensor connectivity, and field evidence inspection."
        actions={
          <button onClick={() => loadDrains()} className="dc-btn-secondary py-1.5 px-3 text-xs">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh Map
          </button>
        }
      />

      <div className="dc-card p-4">
        <IndiaLocation live={!city} status={city ? 'City centre · Drain markers show configured asset coordinates.' : status}
          onPick={choice => {
            setSelectedCode(null);
            setSearchParams({});
            setCity(choice ? [choice[1], choice[2]] : undefined);
          }} />
      </div>

      {/* Coordinate Transparency Notice */}
      <div className="flex items-start gap-2.5 rounded-xl border border-sky-200 bg-sky-50/70 px-4 py-2.5 text-xs text-[#102A43]">
        <Info className="h-4 w-4 shrink-0 text-[#1769AA] mt-0.5" />
        <span>
          <strong>Geospatial Provenance Notice:</strong> Demonstration nodes use clearly labelled{' '}
          <code className="font-mono text-[11px]">DEMO_COORDINATES</code> until municipal field coordinates are configured. Markers represent monitored surface locations — no unverified underground pipe network is implied.
        </span>
      </div>

      {/* Filters Toolbar */}
      <div className="dc-card p-3 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by Drain ID, name, or zone..."
            className="dc-input pl-9 py-1.5 text-xs"
          />
        </div>
        <select
          aria-label="Filter map by risk"
          value={riskFilter}
          onChange={(e) => setRiskFilter(e.target.value)}
          className="dc-input w-auto py-1.5 text-xs"
        >
          <option value="ALL">All Risk Categories</option>
          <option value="CRITICAL">Critical</option>
          <option value="HIGH">High</option>
          <option value="MEDIUM">Medium</option>
          <option value="LOW">Low</option>
          <option value="INSUFFICIENT_DATA">Insufficient Data</option>
        </select>
        <select
          aria-label="Filter map by connectivity"
          value={connFilter}
          onChange={(e) => setConnFilter(e.target.value)}
          className="dc-input w-auto py-1.5 text-xs"
        >
          <option value="ALL">All Connectivity</option>
          <option value="ONLINE">Online</option>
          <option value="OFFLINE">Offline</option>
          <option value="MAINTENANCE">Maintenance</option>
        </select>
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600 ml-auto">
          {(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INSUFFICIENT_DATA'] as RiskCategory[]).map((cat) => (
            <span key={cat} className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: RISK_COLORS[cat] }} />
              {cat === 'INSUFFICIENT_DATA' ? 'No Data' : cat}
            </span>
          ))}
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => loadDrains()} />}

      {/* Map + Side Detail Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className={`${selectedCode ? 'lg:col-span-7 xl:col-span-8' : 'lg:col-span-12'} dc-card overflow-hidden`}>
          {loading ? (
            <LoadingState message="Rendering geospatial map layers..." />
          ) : (
            <div className="h-[520px] w-full relative">
              {maps ? (
                <DrainMap maps={maps} drains={drains} center={defaultCenter} selected={selectedDrainObj}
                  focus={focus} live={!city} colors={RISK_COLORS} onOpen={openDrainDetail}>
                  {selectedDrainObj && assetPopup(selectedDrainObj)}
                </DrainMap>
              ) : (
                <MapContainer center={defaultCenter} zoom={12} className="h-full w-full">
                  <TileLayer
                    attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                    url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                  />
                  <LocationFocus point={focus} focused={!selectedDrainObj} live={!city} />
                  <FlyToAsset coords={selectedDrainObj ? selectedDrainObj.location.coordinates : null} />
                  {drains.map((drain) => {
                    const [lng, lat] = drain.location.coordinates;
                    const color = RISK_COLORS[drain.latestRiskCategory] || '#64748B';
                    const isSelected = drain.drainId === selectedCode;
                    return (
                      <CircleMarker
                        key={drain.drainId}
                        center={[lat, lng]}
                        radius={isSelected ? 13 : 10}
                        pathOptions={{
                          color: '#102A43',
                          weight: isSelected ? 3 : 1.5,
                          fillColor: color,
                          fillOpacity: 0.9,
                        }}
                        eventHandlers={{
                          click: () => openDrainDetail(drain.drainId),
                        }}
                      >
                        <Popup>
                          {assetPopup(drain)}
                        </Popup>
                      </CircleMarker>
                    );
                  })}
                </MapContainer>
              )}
            </div>
          )}

          {/* Compact Asset Selector Bar Below Map */}
          <div className="border-t border-slate-200 p-3 bg-slate-50/70">
            <div className="flex flex-wrap gap-2">
              {drains.map((d) => (
                <button
                  key={d.drainId}
                  onClick={() => openDrainDetail(d.drainId)}
                  className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs transition-colors ${
                    selectedCode === d.drainId
                      ? 'border-[#1769AA] bg-[#1769AA] text-white'
                      : 'border-slate-200 bg-white text-[#102A43] hover:border-[#1769AA]/50'
                  }`}
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: RISK_COLORS[d.latestRiskCategory] }}
                  />
                  <span className="font-mono font-semibold">{d.drainId}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Detailed Side Panel */}
        {selectedCode && (
          <div className="lg:col-span-5 xl:col-span-4 dc-card p-5 space-y-4 max-h-[620px] overflow-y-auto">
            <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-sm font-bold text-[#1769AA]">{selectedCode}</span>
                  {detail?.drain && <ProvenanceBadge provenance={detail.drain.provenance} />}
                </div>
                <h2 className="mt-1 text-sm font-bold text-[#102A43]">
                  {detail?.drain?.name || 'Loading asset...'}
                </h2>
              </div>
              <button
                onClick={() => {
                  setSelectedCode(null);
                  setSearchParams({});
                }}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Close asset detail panel"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {detailLoading ? (
              <LoadingState message="Loading asset telemetry & evidence..." />
            ) : detailError || !detail ? (
              <ErrorBanner
                message={detailError || `Drainage asset ${selectedCode} could not be loaded.`}
                onRetry={() => openDrainDetail(selectedCode)}
              />
            ) : (
              <>
                {detail.offlineBanner && (
                  <div className="flex items-start gap-2 rounded-lg border border-[#DC4545]/30 bg-red-50 p-3 text-xs font-medium text-[#991B1B]">
                    <WifiOff className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{detail.offlineBanner}</span>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="rounded-lg bg-slate-50 p-3 border border-slate-200/70">
                    <div className="text-[10px] font-semibold uppercase text-slate-500">Risk Assessment</div>
                    <div className="mt-1.5">
                      <RiskBadge
                        category={detail.drain.latestRiskCategory}
                        score={detail.drain.latestRiskScore}
                      />
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3 border border-slate-200/70">
                    <div className="text-[10px] font-semibold uppercase text-slate-500">Device Status</div>
                    <div className="mt-1.5">
                      <ConnectivityBadge status={detail.connectivity} />
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3 border border-slate-200/70">
                    <div className="text-[10px] font-semibold uppercase text-slate-500">Water Depth</div>
                    <div className="mt-1 font-mono text-sm font-bold text-[#102A43]">
                      {detail.drain.latestWaterDepthCm !== null
                        ? `${detail.drain.latestWaterDepthCm} / ${detail.drain.depthCm} cm`
                        : 'Unavailable'}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3 border border-slate-200/70">
                    <div className="text-[10px] font-semibold uppercase text-slate-500">Rain ADC (Raw)</div>
                    <div className="mt-1 font-mono text-sm font-bold text-[#102A43]">
                      {detail.drain.latestRainRaw !== null ? detail.drain.latestRainRaw : 'Unavailable'}
                    </div>
                  </div>
                </div>

                {/* Coordinates */}
                <div className="text-xs text-slate-600 space-y-1">
                  <div>
                    <strong>Zone / Ward:</strong> {detail.drain.zone} &middot; {detail.drain.ward}
                  </div>
                  <div className="font-mono text-[11px]">
                    Lat {detail.drain.location.coordinates[1].toFixed(4)}, Lng{' '}
                    {detail.drain.location.coordinates[0].toFixed(4)} ({detail.drain.coordinateProvenance})
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Last updated:{' '}
                    {detail.drain.lastReadingAt
                      ? new Date(detail.drain.lastReadingAt).toLocaleString()
                      : 'No reading received'}
                  </div>
                </div>

                {/* Explainable Risk Explanation */}
                <div className="rounded-xl border border-slate-200 bg-[#F4F7FB] p-3.5 text-xs space-y-1.5">
                  <div className="font-bold text-[#102A43] flex items-center gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5 text-[#1769AA]" /> Explainable Risk Rationale
                  </div>
                  <p className="text-slate-700 leading-relaxed">
                    {detail.latestRiskAssessment?.explanation || 'INSUFFICIENT DATA FOR RISK ASSESSMENT.'}
                  </p>
                </div>

                {/* Inspection Tasks */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-[#102A43]">
                    <span className="flex items-center gap-1.5">
                      <ClipboardCheck className="h-3.5 w-3.5 text-[#0D9488]" /> Inspection History (
                      {detail.inspectionTasks.length})
                    </span>
                    <Link to="/officer-workspace" className="text-[#1769AA] hover:underline font-medium">
                      Workspace &rarr;
                    </Link>
                  </div>
                  {detail.inspectionTasks.length === 0 ? (
                    <p className="text-xs text-slate-500">No inspection tasks linked yet.</p>
                  ) : (
                    detail.inspectionTasks.slice(0, 3).map((t: any) => (
                      <div key={t._id} className="rounded-lg border border-slate-200 p-2.5 text-xs space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-mono font-semibold text-[#102A43]">{t.taskId}</span>
                          <StatusBadge status={t.status} />
                        </div>
                        <div className="text-slate-700 font-medium">{t.title}</div>
                      </div>
                    ))
                  )}
                </div>

                {/* Citizen Reports */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-[#102A43]">
                    <span className="flex items-center gap-1.5">
                      <MessageSquareWarning className="h-3.5 w-3.5 text-[#E9A23B]" /> Citizen Reports (
                      {detail.citizenReports.length})
                    </span>
                  </div>
                  {detail.citizenReports.length === 0 ? (
                    <p className="text-xs text-slate-500">No citizen reports for this location.</p>
                  ) : (
                    detail.citizenReports.slice(0, 2).map((r: any) => (
                      <div key={r._id} className="rounded-lg border border-slate-200 p-2.5 text-xs">
                        <div className="font-semibold text-[#102A43]">{r.title}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {r.reportId} &middot; {r.category} &middot; {r.status}
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div className="pt-2 flex gap-2">
                  <Link
                    to={`/drain-intelligence?drain=${selectedCode}`}
                    className="dc-btn-primary flex-1 text-xs py-2"
                  >
                    Open Live Telemetry
                  </Link>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
