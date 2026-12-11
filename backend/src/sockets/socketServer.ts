import { Server as HttpServer } from 'http';
import { Server as SocketIOServer } from 'socket.io';
import { env } from '../config/env';
import { verifyJwtAndLoadUser } from '../middleware/auth';

let io: SocketIOServer | null = null;

export function initSocketServer(httpServer: HttpServer): SocketIOServer {
  const allowedOrigins = env.corsOrigin
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  io = new SocketIOServer(httpServer, {
    cors: {
      origin: allowedOrigins.includes('*') ? '*' : allowedOrigins,
      methods: ['GET', 'POST'],
      credentials: !allowedOrigins.includes('*'),
    },
  });

  // Require valid JWT authentication before accepting WebSocket subscriptions
  io.use(async (socket, next) => {
    try {
      const authToken =
        (typeof socket.handshake.auth?.token === 'string' && socket.handshake.auth.token) ||
        (typeof socket.handshake.headers.authorization === 'string' &&
        socket.handshake.headers.authorization.startsWith('Bearer ')
          ? socket.handshake.headers.authorization.slice(7).trim()
          : '');

      if (!authToken) {
        return next(new Error('Authentication required for realtime stream'));
      }

      const verified = await verifyJwtAndLoadUser(authToken);
      if (!verified) {
        return next(new Error('Invalid or revoked authentication token'));
      }

      socket.data.user = verified;
      return next();
    } catch {
      return next(new Error('Invalid or expired authentication token'));
    }
  });

  io.on('connection', (socket) => {
    const userRole = socket.data.user?.role;
    const userId = socket.data.user?.userId;
    if (userId) {
      socket.join(`user:${userId}`);
    }
    if (userRole && ['SUPER_ADMIN', 'MUNICIPAL_ADMIN', 'FIELD_OFFICER', 'TECHNICAL_OPERATOR'].includes(userRole)) {
      socket.join('role:staff');
    } else {
      socket.join('role:citizen');
    }

    socket.on('subscribe:drain', (drainCode: string) => {
      if (typeof drainCode !== 'string') return;
      const clean = drainCode.trim().toUpperCase();
      if (/^[A-Z0-9_-]{3,40}$/.test(clean)) {
        socket.join(`drain:${clean}`);
      }
    });

    socket.on('unsubscribe:drain', (drainCode: string) => {
      if (typeof drainCode !== 'string') return;
      const clean = drainCode.trim().toUpperCase();
      if (clean) {
        socket.leave(`drain:${clean}`);
      }
    });
  });

  return io;
}

export function getSocketServer(): SocketIOServer | null {
  return io;
}

export function emitRealtimeEvent(
  event: string,
  payload: unknown,
  drainCode?: string,
  options?: { staffOnly?: boolean; citizenSummary?: unknown }
) {
  if (!io) return;
  // Emit to disjoint role rooms so no client receives duplicate broadcasts and private payloads stay staff-scoped
  io.to('role:staff').emit(event, payload);
  if (!options?.staffOnly && options?.citizenSummary !== undefined) {
    io.to('role:citizen').emit(event, options.citizenSummary);
  } else if (!options?.staffOnly && drainCode && event === 'sensor:reading') {
    io.to('role:citizen').emit(event, { drainCode: drainCode.toUpperCase(), updated: true });
  }
}
