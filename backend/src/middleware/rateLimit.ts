import rateLimit from 'express-rate-limit';
import { env } from '../config/env';

const isTest = env.nodeEnv === 'test';

export const generalLimiter = rateLimit({
  windowMs: env.rateLimitWindowMs,
  max: isTest ? 10000 : env.rateLimitMaxRequests,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: { code: 'RATE_LIMITED', message: 'Too many requests. Please try again later.' },
  },
});

export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isTest ? 1000 : 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: { code: 'AUTH_RATE_LIMITED', message: 'Too many authentication attempts. Try again shortly.' },
  },
});

export const iotLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: isTest ? 5000 : env.iotRateLimitMaxRequests,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: { code: 'IOT_RATE_LIMITED', message: 'Device ingestion rate limit exceeded.' },
  },
});

export const assistantLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: () => (env.nodeEnv === 'test' ? Number(process.env.TEST_ASSISTANT_RATE_LIMIT || 1000) : 30),
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: 'ASSISTANT_RATE_LIMITED',
      message: 'Too many AI assistant requests. Please wait a minute and try again.',
    },
  },
});
