import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config/env';
import { generalLimiter } from './middleware/rateLimit';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { getDatabaseMode } from './config/database';

import authRoutes from './routes/authRoutes';
import userRoutes from './routes/userRoutes';
import dashboardRoutes from './routes/dashboardRoutes';
import drainRoutes from './routes/drainRoutes';
import iotRoutes from './routes/iotRoutes';
import deviceRoutes from './routes/deviceRoutes';
import analyticsRoutes from './routes/analyticsRoutes';
import aiRoutes from './routes/aiRoutes';
import reportRoutes from './routes/reportRoutes';
import alertRoutes from './routes/alertRoutes';
import taskRoutes from './routes/taskRoutes';
import notificationRoutes from './routes/notificationRoutes';
import auditRoutes from './routes/auditRoutes';
import settingsRoutes from './routes/settingsRoutes';
import weatherRoutes from './routes/weatherRoutes';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  // Prevent nested NoSQL query operators (e.g. ?field[$ne]=x) in Express query strings
  app.set('query parser', 'simple');

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  const allowedOrigins = env.corsOrigin
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin) {
          return cb(null, true);
        }
        if (allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
          return cb(null, true);
        }
        return cb(Object.assign(new Error(`CORS origin not allowed: ${origin}`), { statusCode: 403 }));
      },
      credentials: !allowedOrigins.includes('*'),
    })
  );

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));

  if (env.nodeEnv !== 'test') {
    app.use(morgan('dev'));
  }

  app.use('/api', generalLimiter);

  // Serve validated uploaded images safely
  app.use(
    '/uploads',
    express.static(env.uploadDir, {
      maxAge: '1d',
      index: false,
      dotfiles: 'deny',
    })
  );

  // Health probe
  app.get('/api/health', (_req, res) => {
    res.json({
      success: true,
      service: 'draincast-ai-backend',
      team: 'AQUA KAVACHA AI',
      status: 'HEALTHY',
      databaseMode: getDatabaseMode(),
      demoModeEnabled: env.enableDemoMode,
      weatherConfigured: Boolean(env.weatherApiKey),
      timestamp: new Date().toISOString(),
    });
  });

  // 14 Modular API Groups
  app.use('/api/auth', authRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/drains', drainRoutes);
  app.use('/api/iot', iotRoutes);
  app.use('/api/devices', deviceRoutes);
  app.use('/api/analytics', analyticsRoutes);
  app.use('/api/ai', aiRoutes);
  app.use('/api/reports', reportRoutes);
  app.use('/api/alerts', alertRoutes);
  app.use('/api/tasks', taskRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/audit', auditRoutes);
  app.use('/api/settings', settingsRoutes);
  app.use('/api/weather', weatherRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
