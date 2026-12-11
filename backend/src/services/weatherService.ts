import axios from 'axios';
import { env } from '../config/env';

export interface WeatherHourSlot {
  time: string;
  tempC: number;
  precipMm: number;
  chanceOfRain: number;
  humidity: number;
  conditionText: string;
  conditionIconUrl: string | null;
}

export interface WeatherAlertItem {
  headline: string;
  severity: string;
  event: string;
  effective: string;
  expires: string;
  desc: string;
}

export interface WeatherForecastResult {
  configured: boolean;
  status: 'LIVE' | 'DEGRADED' | 'NOT_CONFIGURED';
  provider: string;
  query: string;
  cached: boolean;
  fetchedAt: string;
  location: {
    name: string;
    region: string;
    country: string;
    lat: number;
    lon: number;
    tzId: string;
    localtime: string;
  } | null;
  current: {
    tempC: number;
    feelsLikeC: number;
    conditionText: string;
    conditionIconUrl: string | null;
    humidity: number;
    precipMm: number;
    cloudPercent: number;
    windKph: number;
    gustKph: number;
    pressureMb: number;
    visKm: number;
    willItRain: boolean;
    chanceOfRain: number;
    lastUpdated: string;
  } | null;
  todayForecast: {
    maxTempC: number;
    minTempC: number;
    totalPrecipMm: number;
    dailyWillItRain: boolean;
    dailyChanceOfRain: number;
    avgHumidity: number;
    maxWindKph: number;
  } | null;
  nextHours: WeatherHourSlot[];
  alerts: WeatherAlertItem[];
  derivedRainfallRiskRf: number | null;
  guidanceNote: string;
  errorMessage?: string;
}

interface CacheEntry {
  result: WeatherForecastResult;
  expiresAt: number;
}

const MAX_CACHE_ENTRIES = 50;
const weatherCache = new Map<string, CacheEntry>();
const inFlightRequests = new Map<string, Promise<WeatherForecastResult>>();

export function clearWeatherCache(): void {
  weatherCache.clear();
  inFlightRequests.clear();
}

export function sanitizeWeatherQuery(rawQuery?: string): string {
  const candidate = (rawQuery || env.weatherDefaultQuery || '12.9716,77.5946').trim();
  if (!/^[a-zA-Z0-9\s,.\-+]{2,80}$/.test(candidate)) {
    throw Object.assign(
      new Error('Weather query must be a valid city name or "lat,lng" coordinate pair.'),
      { statusCode: 400 }
    );
  }
  return candidate;
}

export function normalizeWeatherIconUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return null;
  const trimmed = rawUrl.trim();
  const normalized = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
  try {
    const parsed = new URL(normalized);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'cdn.weatherapi.com') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Computes an explainable 0-100 meteorological rainfall risk guidance score (Rf)
 * combining instantaneous precipitation rate, rain probability, and 24h forecast volume.
 */
export function deriveWeatherRainfallRisk(
  precipMm: number,
  chanceOfRain: number,
  dailyTotalPrecipMm: number
): number {
  const safePrecip = Number.isFinite(precipMm) ? Math.max(0, precipMm) : 0;
  const safeChance = Number.isFinite(chanceOfRain) ? Math.max(0, Math.min(100, chanceOfRain)) : 0;
  const safeDaily = Number.isFinite(dailyTotalPrecipMm) ? Math.max(0, dailyTotalPrecipMm) : 0;

  const instantScore = Math.min(100, (safePrecip / 15) * 100);
  const dailyScore = Math.min(100, (safeDaily / 50) * 100);
  const composite = 0.5 * instantScore + 0.3 * safeChance + 0.2 * dailyScore;
  return Math.round(Math.max(0, Math.min(100, composite)) * 10) / 10;
}

function selectUpcomingHours(hours: any[], localtimeEpoch?: number): WeatherHourSlot[] {
  if (!Array.isArray(hours) || hours.length === 0) return [];
  const nowEpoch = Number.isFinite(localtimeEpoch) ? Number(localtimeEpoch) : Math.floor(Date.now() / 1000);
  const startIdx = hours.findIndex((h) => Number(h?.time_epoch || 0) >= nowEpoch - 1800);
  const sliceStart = startIdx >= 0 ? startIdx : 0;

  return hours.slice(sliceStart, sliceStart + 6).map((h) => ({
    time: String(h?.time || ''),
    tempC: Number(h?.temp_c ?? 0),
    precipMm: Number(h?.precip_mm ?? 0),
    chanceOfRain: Number(h?.chance_of_rain ?? 0),
    humidity: Number(h?.humidity ?? 0),
    conditionText: String(h?.condition?.text || 'Unknown'),
    conditionIconUrl: normalizeWeatherIconUrl(h?.condition?.icon),
  }));
}

function mapProviderPayload(query: string, data: any): WeatherForecastResult {
  const loc = data?.location || {};
  const cur = data?.current || {};
  const dayWrapper = data?.forecast?.forecastday?.[0] || {};
  const day = dayWrapper?.day || {};
  const hours = dayWrapper?.hour || [];
  const alertList = Array.isArray(data?.alerts?.alert) ? data.alerts.alert : [];

  const precipMm = Number(cur.precip_mm ?? 0);
  const chanceOfRain = Number(cur.chance_of_rain ?? day.daily_chance_of_rain ?? 0);
  const totalPrecipMm = Number(day.totalprecip_mm ?? 0);

  return {
    configured: true,
    status: 'LIVE',
    provider: 'WeatherAPI.com',
    query,
    cached: false,
    fetchedAt: new Date().toISOString(),
    location: {
      name: String(loc.name || query),
      region: String(loc.region || ''),
      country: String(loc.country || ''),
      lat: Number(loc.lat ?? 0),
      lon: Number(loc.lon ?? 0),
      tzId: String(loc.tz_id || 'UTC'),
      localtime: String(loc.localtime || ''),
    },
    current: {
      tempC: Number(cur.temp_c ?? 0),
      feelsLikeC: Number(cur.feelslike_c ?? cur.temp_c ?? 0),
      conditionText: String(cur.condition?.text || 'Unknown'),
      conditionIconUrl: normalizeWeatherIconUrl(cur.condition?.icon),
      humidity: Number(cur.humidity ?? 0),
      precipMm,
      cloudPercent: Number(cur.cloud ?? 0),
      windKph: Number(cur.wind_kph ?? 0),
      gustKph: Number(cur.gust_kph ?? 0),
      pressureMb: Number(cur.pressure_mb ?? 0),
      visKm: Number(cur.vis_km ?? 0),
      willItRain: Boolean(cur.will_it_rain),
      chanceOfRain,
      lastUpdated: String(cur.last_updated || ''),
    },
    todayForecast: {
      maxTempC: Number(day.maxtemp_c ?? 0),
      minTempC: Number(day.mintemp_c ?? 0),
      totalPrecipMm,
      dailyWillItRain: Boolean(day.daily_will_it_rain),
      dailyChanceOfRain: Number(day.daily_chance_of_rain ?? 0),
      avgHumidity: Number(day.avghumidity ?? 0),
      maxWindKph: Number(day.maxwind_kph ?? 0),
    },
    nextHours: selectUpcomingHours(hours, loc.localtime_epoch),
    alerts: alertList.slice(0, 5).map((a: any) => ({
      headline: String(a?.headline || ''),
      severity: String(a?.severity || 'Moderate'),
      event: String(a?.event || ''),
      effective: String(a?.effective || ''),
      expires: String(a?.expires || ''),
      desc: String(a?.desc || ''),
    })),
    derivedRainfallRiskRf: deriveWeatherRainfallRisk(precipMm, chanceOfRain, totalPrecipMm),
    guidanceNote:
      'Live meteorological forecast from WeatherAPI.com; compare derived weather Rf against local ESP32 surface moisture ADC.',
  };
}

function setCacheEntry(cacheKey: string, result: WeatherForecastResult): void {
  if (weatherCache.size >= MAX_CACHE_ENTRIES && !weatherCache.has(cacheKey)) {
    const oldestKey = weatherCache.keys().next().value;
    if (oldestKey) weatherCache.delete(oldestKey);
  }
  weatherCache.set(cacheKey, {
    result,
    expiresAt: Date.now() + env.weatherCacheTtlMs,
  });
}

export async function getWeatherForecast(
  rawQuery?: string,
  options: { forceRefresh?: boolean; apiKeyOverride?: string } = {}
): Promise<WeatherForecastResult> {
  const query = sanitizeWeatherQuery(rawQuery);
  const apiKey = (options.apiKeyOverride ?? env.weatherApiKey ?? '').trim();

  if (!apiKey) {
    return {
      configured: false,
      status: 'NOT_CONFIGURED',
      provider: 'WeatherAPI.com',
      query,
      cached: false,
      fetchedAt: new Date().toISOString(),
      location: null,
      current: null,
      todayForecast: null,
      nextHours: [],
      alerts: [],
      derivedRainfallRiskRf: null,
      guidanceNote: 'WEATHER_API_KEY is not configured in backend/.env.',
    };
  }

  const cacheKey = query.toLowerCase();
  const cached = weatherCache.get(cacheKey);
  if (!options.forceRefresh && cached && cached.expiresAt > Date.now()) {
    return { ...cached.result, cached: true };
  }

  if (!options.forceRefresh) {
    const existingFlight = inFlightRequests.get(cacheKey);
    if (existingFlight) {
      return existingFlight;
    }
  }

  const requestPromise = (async (): Promise<WeatherForecastResult> => {
    try {
      const url = `${env.weatherApiBaseUrl}/forecast.json`;
      const response = await axios.get(url, {
        params: {
          key: apiKey,
          q: query,
          days: 1,
          aqi: 'no',
          alerts: 'yes',
        },
        timeout: 6000,
      });

      const mapped = mapProviderPayload(query, response.data);
      setCacheEntry(cacheKey, mapped);
      return mapped;
    } catch (err: any) {
      // Never leak request query parameters / API key in error messages or logs
      const providerMsg = err?.response?.data?.error?.message;
      const statusCode = err?.response?.status;
      const safeMessage = providerMsg
        ? `WeatherAPI error (${statusCode || 'upstream'}): ${String(providerMsg)}`
        : `Weather service unavailable (${statusCode || err?.code || 'NETWORK_ERROR'})`;

      if (cached) {
        return {
          ...cached.result,
          status: 'DEGRADED',
          cached: true,
          errorMessage: safeMessage,
        };
      }

      return {
        configured: true,
        status: 'DEGRADED',
        provider: 'WeatherAPI.com',
        query,
        cached: false,
        fetchedAt: new Date().toISOString(),
        location: null,
        current: null,
        todayForecast: null,
        nextHours: [],
        alerts: [],
        derivedRainfallRiskRf: null,
        guidanceNote: 'Weather provider request failed; check WEATHER_API_KEY or upstream availability.',
        errorMessage: safeMessage,
      };
    } finally {
      inFlightRequests.delete(cacheKey);
    }
  })();

  inFlightRequests.set(cacheKey, requestPromise);
  return requestPromise;
}
