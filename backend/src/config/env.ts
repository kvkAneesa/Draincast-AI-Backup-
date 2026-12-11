import dotenv from 'dotenv';
import path from 'path';
import crypto from 'crypto';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '../.env') });

const nodeEnv = process.env.NODE_ENV || 'development';
const useInMemoryDb =
  process.env.USE_IN_MEMORY_DB === 'true' ||
  nodeEnv === 'test' ||
  (!process.env.MONGODB_URI && nodeEnv !== 'production');

// Never allow a weak static secret in production; generate ephemeral runtime secret only in dev/test
const rawJwtSecret = process.env.JWT_SECRET?.trim() || '';
const isPlaceholderSecret =
  !rawJwtSecret || rawJwtSecret === 'CHANGE_ME_TO_A_STRONG_64_CHAR_RANDOM_SECRET';

if (nodeEnv === 'production') {
  if (isPlaceholderSecret || rawJwtSecret.length < 32) {
    throw new Error(
      'FATAL: JWT_SECRET environment variable must be set to a strong secret (>= 32 characters) in production.'
    );
  }
  if (!useInMemoryDb && !process.env.MONGODB_URI?.trim()) {
    throw new Error('FATAL: MONGODB_URI environment variable must be set in production when USE_IN_MEMORY_DB is false.');
  }
}

const resolvedJwtSecret = !isPlaceholderSecret
  ? rawJwtSecret
  : crypto.createHash('sha256').update(`draincast-dev-ephemeral-${process.cwd()}`).digest('hex');

function normalizeServiceUrl(rawUrl: string | undefined, fallback: string): string {
  const trimmed = (rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) return fallback;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  // Support Render fromService hostport values (e.g. draincast-ai-intelligence:10000)
  return `http://${trimmed}`;
}

export const env = {
  nodeEnv,
  port: Number(process.env.PORT || 5000),
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',
  mongodbUri: process.env.MONGODB_URI?.trim() || 'mongodb://127.0.0.1:27017/draincast_ai',
  useInMemoryDb,
  jwtSecret: resolvedJwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '12h',
  bcryptRounds: Number(process.env.BCRYPT_ROUNDS || 10),
  rateLimitWindowMs: Number(process.env.RATE_LIMIT_WINDOW_MS || 15 * 60 * 1000),
  rateLimitMaxRequests: Number(process.env.RATE_LIMIT_MAX_REQUESTS || 500),
  iotRateLimitMaxRequests: Number(process.env.IOT_RATE_LIMIT_MAX_REQUESTS || 120),
  uploadDir: path.resolve(process.cwd(), process.env.UPLOAD_DIR || 'uploads'),
  maxUploadSizeMb: Number(process.env.MAX_UPLOAD_SIZE_MB || 5),
  aiServiceUrl: normalizeServiceUrl(process.env.AI_SERVICE_URL, 'http://127.0.0.1:8000'),
  aiServiceTimeoutMs: Number(process.env.AI_SERVICE_TIMEOUT_MS || 12000),
  weatherApiKey: (process.env.WEATHER_API_KEY || '').trim(),
  weatherApiBaseUrl: normalizeServiceUrl(process.env.WEATHER_API_BASE_URL, 'https://api.weatherapi.com/v1'),
  weatherDefaultQuery: (process.env.WEATHER_DEFAULT_QUERY || '12.9716,77.5946').trim(),
  weatherCacheTtlMs: Math.max(15000, Number(process.env.WEATHER_CACHE_TTL_MS || 300000) || 300000),
  enableDemoMode: process.env.ENABLE_DEMO_MODE !== 'false',
};
