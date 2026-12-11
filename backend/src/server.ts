import { pulseDemoDevices } from './services/demoHeartbeat';
import http from 'http';
import { createApp } from './app';
import { connectDatabase, disconnectDatabase } from './config/database';
import { env } from './config/env';
import { initSocketServer } from './sockets/socketServer';
import { seedDemoData } from './services/demoSeedService';

async function bootstrap() {
  try {
    await connectDatabase();
    await seedDemoData(false);

    let demoTimer: NodeJS.Timeout | undefined;
    if (env.enableDemoMode && env.nodeEnv === 'development') {
      const pulse = () => pulseDemoDevices().catch(err => {
        console.warn('[DRAINCAST AI] Demo heartbeat failed', err);
      });
      await pulse();
      demoTimer = setInterval(pulse, 60_000);
      demoTimer.unref();
    }

    const app = createApp();
    const httpServer = http.createServer(app);
    const io = initSocketServer(httpServer);

    httpServer.on('error', async (err: NodeJS.ErrnoException) => {
      if (err.code === 'EADDRINUSE') {
        console.error(
          `[DRAINCAST AI] Port ${env.port} is already in use. Check running processes with "lsof -nP -iTCP:${env.port} -sTCP:LISTEN" or set PORT in backend/.env.`
        );
      } else {
        console.error('[DRAINCAST AI] HTTP server error:', err);
      }
      clearInterval(demoTimer);
      io.close();
      await disconnectDatabase();
      process.exit(1);
    });

    httpServer.listen(env.port, () => {
      console.log(`[DRAINCAST AI] Backend API & Socket.IO listening on port ${env.port} (${env.nodeEnv})`);
    });

    const shutdown = async (signal: string) => {
      console.log(`[DRAINCAST AI] Received ${signal}. Shutting down gracefully...`);
      clearInterval(demoTimer);
      io.close();
      httpServer.closeAllConnections?.();
      httpServer.close(async () => {
        await disconnectDatabase();
        process.exit(0);
      });
      setTimeout(() => process.exit(1), 5000).unref();
    };

    process.on('SIGTERM', () => void shutdown('SIGTERM'));
    process.on('SIGINT', () => void shutdown('SIGINT'));
  } catch (err) {
    console.error('[DRAINCAST AI] Failed to start backend server:', err);
    process.exit(1);
  }
}

bootstrap();
