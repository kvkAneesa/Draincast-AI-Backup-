import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CloudRain, Droplets, Wind, RefreshCw, MapPin, AlertTriangle } from 'lucide-react';
import { api, getApiErrorMessage } from '../../services/api';

import { IndiaLocation, useLivePosition } from './IndiaLocation';

interface LocationOption {
  drainId: string;
  name: string;
}

interface LiveWeatherWidgetProps {
  locations?: LocationOption[];
}

export function LiveWeatherWidget({ locations = [] }: LiveWeatherWidgetProps) {
  const [network, setNetwork] = useState<string>();
  const [city, setCity] = useState<string>();
  const live = !network && !city;
  const { position, unavailable, status } = useLivePosition(live);
  // Weather only needs an approximate position. Avoid sending precise GPS or refetching for tiny movements.
  const query = city ?? (live ? position?.map(n => n.toFixed(2)).join(',') : undefined);
  const waiting = live && !query && !unavailable;
  const selectedDrainId = network === 'corridor' ? undefined : network;
  const latest = useRef(0);
  const [weather, setWeather] = useState<any>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const fetchWeather = useCallback(
    async (refresh = false) => {
      const id = ++latest.current;
      if (!refresh) setWeather(null);
      setLoading(true);
      setError(null);
      if (waiting) return;
      try {
        const params: Record<string, string> = {};
        if (selectedDrainId) params.drainId = selectedDrainId;
        if (query) params.q = query;
        if (refresh) params.refresh = 'true';
        const res = await api.get('/weather/current', { params });
        if (id === latest.current) setWeather(res.data?.data || null);
      } catch (err) {
        if (id === latest.current) setError(getApiErrorMessage(err, 'Unable to load live weather telemetry.'));
      } finally {
        if (id === latest.current) setLoading(false);
      }
    },
    [selectedDrainId, query, waiting]
  );

  useEffect(() => {
    if (selectedDrainId && !locations.some((loc) => loc.drainId === selectedDrainId)) {
      setNetwork(undefined);
    }
  }, [locations, selectedDrainId]);

  useEffect(() => {
    fetchWeather(false);
    return () => { latest.current++; };
  }, [fetchWeather]);

  if (!loading && !error && (!weather || weather.status === 'NOT_CONFIGURED')) {
    return null;
  }

  return (
    <section
      aria-label="Live Meteorological Weather Telemetry"
      className="dc-card p-5 border-[#1769AA]/20"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2.5">
          <div className="rounded-lg p-2 bg-[#1769AA]/10 text-[#1769AA]">
            <CloudRain className="h-4 w-4" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-bold text-[#102A43]">Live Weather &amp; Precipitation Context</h2>
              {weather?.status === 'LIVE' && (
                <span className="inline-flex items-center rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                  LIVE &middot; {weather.provider}
                </span>
              )}
              {weather?.status === 'DEGRADED' && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-300 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                  <AlertTriangle className="h-3 w-3" /> DEGRADED
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500">
              {weather?.location
                ? `${weather.location.name}${weather.location.region ? `, ${weather.location.region}` : ''} • Local time ${weather.location.localtime}`
                : 'External meteorological feed for municipal drainage corridor rainfall comparison'}
            </p>
          </div>
        </div>

        <div className="flex w-full flex-wrap items-start gap-2 xl:w-auto">
          <div className="min-w-0 flex-1 basis-80 xl:w-[25rem]">
            <IndiaLocation
              label="Weather location selector"
              live={live}
              status={live ? unavailable ? 'GPS unavailable. Showing Default City Corridor.' : status : undefined}
              onPick={choice => {
                setNetwork(undefined);
                setCity(choice ? [choice[1], choice[2]].join(',') : undefined);
              }}
              extra={{
                value: network,
                options: [
                  { value: 'corridor', label: 'Default City Corridor' },
                  ...locations.map(loc => ({ value: loc.drainId, label: loc.drainId + ' — ' + loc.name })),
                ],
                onSelect: value => {
                  setCity(undefined);
                  setNetwork(value);
                },
              }}
            />
          </div>
          <button
            type="button"
            onClick={() => fetchWeather(true)}
            disabled={loading}
            className="dc-btn-secondary py-1.5 px-3 text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Sync Weather
          </button>
        </div>
      </div>

      {error ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          {error}
        </div>
      ) : loading && !weather ? (
        <div className="text-xs text-slate-500 py-2">{waiting ? 'Waiting for location permission or a city selection…' : 'Fetching live meteorological conditions...'}</div>
      ) : weather?.current ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="rounded-lg border border-slate-200/80 bg-white p-3 flex items-center gap-3">
              {weather.current.conditionIconUrl && (
                <img
                  src={weather.current.conditionIconUrl}
                  alt={weather.current.conditionText}
                  className="h-10 w-10 shrink-0"
                />
              )}
              <div className="min-w-0">
                <div className="text-lg font-bold font-mono text-[#102A43]">
                  {weather.current.tempC}&deg;C
                </div>
                <div className="text-[11px] font-medium text-slate-600 truncate">
                  {weather.current.conditionText}
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200/80 bg-white p-3">
              <div className="text-[11px] text-slate-500 flex items-center gap-1">
                <CloudRain className="h-3 w-3 text-[#1769AA]" /> Live Precip
              </div>
              <div className="mt-1 text-base font-bold font-mono text-[#102A43]">
                {weather.current.precipMm} mm
              </div>
              <div className="text-[10px] text-slate-500">
                Today total: {weather.todayForecast?.totalPrecipMm ?? 0} mm
              </div>
            </div>

            <div className="rounded-lg border border-slate-200/80 bg-white p-3">
              <div className="text-[11px] text-slate-500">Rain Probability</div>
              <div className="mt-1 text-base font-bold font-mono text-[#1769AA]">
                {weather.current.chanceOfRain}%
              </div>
              <div className="text-[10px] text-slate-500">
                Daily max: {weather.todayForecast?.dailyChanceOfRain ?? 0}%
              </div>
            </div>

            <div className="rounded-lg border border-slate-200/80 bg-white p-3">
              <div className="text-[11px] text-slate-500 flex items-center gap-1">
                <Droplets className="h-3 w-3 text-[#0D9488]" /> Humidity &amp; Cloud
              </div>
              <div className="mt-1 text-base font-bold font-mono text-[#102A43]">
                {weather.current.humidity}%
              </div>
              <div className="text-[10px] text-slate-500">
                Cloud cover: {weather.current.cloudPercent}%
              </div>
            </div>

            <div className="rounded-lg border border-slate-200/80 bg-white p-3">
              <div className="text-[11px] text-slate-500 flex items-center gap-1">
                <Wind className="h-3 w-3 text-slate-600" /> Wind Speed
              </div>
              <div className="mt-1 text-base font-bold font-mono text-[#102A43]">
                {weather.current.windKph} kph
              </div>
              <div className="text-[10px] text-slate-500">
                Gusts: {weather.current.gustKph} kph
              </div>
            </div>

            <div className="rounded-lg border border-[#1769AA]/30 bg-[#1769AA]/5 p-3">
              <div className="text-[11px] font-semibold text-[#1769AA]">Weather Guidance Rf</div>
              <div className="mt-1 text-base font-bold font-mono text-[#102A43]">
                {weather.derivedRainfallRiskRf ?? 'N/A'}{' '}
                <span className="text-xs font-normal text-slate-500">/ 100</span>
              </div>
              <div className="text-[10px] text-slate-500">Compare vs. ESP32 wetness ADC</div>
            </div>
          </div>

          {Array.isArray(weather.nextHours) && weather.nextHours.length > 0 && (
            <div>
              <div className="text-[11px] font-semibold text-slate-600 mb-2 flex items-center gap-1.5">
                <MapPin className="h-3 w-3 text-[#0D9488]" /> Upcoming Hourly Precipitation Window
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                {weather.nextHours.map((slot: any) => (
                  <div
                    key={slot.time}
                    className="rounded-lg border border-slate-200/70 bg-white px-2.5 py-2 text-xs flex items-center justify-between gap-2"
                  >
                    <div>
                      <div className="font-mono font-semibold text-[#102A43]">
                        {String(slot.time).slice(11, 16) || slot.time}
                      </div>
                      <div className="text-[10px] text-slate-500 truncate max-w-[90px]">
                        {slot.conditionText}
                      </div>
                    </div>
                    <div className="text-right font-mono">
                      <div className="font-semibold text-[#102A43]">{slot.tempC}&deg;</div>
                      <div className="text-[10px] text-[#1769AA]">{slot.chanceOfRain}% / {slot.precipMm}mm</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {Array.isArray(weather.alerts) && weather.alerts.length > 0 && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
              <strong>Active Weather Advisory:</strong> {weather.alerts[0].headline || weather.alerts[0].event}
            </div>
          )}
        </div>
      ) : (
        <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
          {weather?.errorMessage || weather?.guidanceNote || 'Weather data temporarily unavailable.'}
        </div>
      )}
    </section>
  );
}
