import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { env } from '../config/env';
import { AuthUserPayload, UserRole } from '../types/common';
import { sendError } from '../utils/apiResponse';
import { User } from '../models/User';
import { Device, IDevice } from '../models/Device';
import { recordAudit } from '../services/auditService';

declare global {
  namespace Express {
    interface Request {
      user?: AuthUserPayload;
      device?: IDevice;
    }
  }
}

export function signAuthToken(payload: AuthUserPayload): string {
  return jwt.sign(payload, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn as jwt.SignOptions['expiresIn'],
  });
}

export function hashDeviceApiKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey).digest('hex');
}

export async function verifyJwtAndLoadUser(token: string): Promise<AuthUserPayload | null> {
  const decoded = jwt.verify(token, env.jwtSecret) as AuthUserPayload;
  const user = await User.findById(decoded.userId).lean();
  if (!user || !user.isActive) return null;

  const currentVersion = user.tokenVersion ?? 0;
  const tokenVersion = decoded.tokenVersion ?? 0;
  if (tokenVersion !== currentVersion) return null;

  return {
    userId: String(user._id),
    email: user.email,
    role: user.role,
    name: user.name,
    tokenVersion: currentVersion,
  };
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return sendError(res, 'Authentication token required', 401, 'UNAUTHORIZED');
    }

    const token = authHeader.slice(7).trim();
    const verifiedUser = await verifyJwtAndLoadUser(token);
    if (!verifiedUser) {
      return sendError(res, 'Account inactive, revoked, or not found', 401, 'UNAUTHORIZED');
    }

    req.user = verifiedUser;
    return next();
  } catch {
    return sendError(res, 'Invalid or expired authentication token', 401, 'INVALID_TOKEN');
  }
}

export async function optionalAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim();
      const verifiedUser = await verifyJwtAndLoadUser(token);
      if (verifiedUser) {
        req.user = verifiedUser;
      }
    }
  } catch {
    // Ignore invalid optional token
  }
  return next();
}

export function requireRoles(...allowedRoles: UserRole[]) {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      return sendError(res, 'Authentication required', 401, 'UNAUTHORIZED');
    }

    if (!allowedRoles.includes(req.user.role)) {
      await recordAudit({
        action: 'ACCESS_DENIED',
        actorId: req.user.userId,
        actorEmail: req.user.email,
        actorRole: req.user.role,
        targetType: 'ROUTE',
        targetId: `${req.method} ${req.originalUrl}`,
        summary: `Role ${req.user.role} attempted unauthorized access to ${req.originalUrl}`,
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
        outcome: 'DENIED',
      });
      return sendError(
        res,
        `Insufficient permissions. Required role: ${allowedRoles.join(' or ')}`,
        403,
        'FORBIDDEN'
      );
    }

    return next();
  };
}

export async function requireDeviceAuth(req: Request, res: Response, next: NextFunction) {
  try {
    const apiKey = (req.headers['x-device-api-key'] as string) || '';
    const deviceId = (
      (req.body?.deviceId as string) ||
      (req.headers['x-device-id'] as string) ||
      ''
    )
      .trim()
      .toUpperCase();

    if (!apiKey || !deviceId) {
      return sendError(
        res,
        'Both x-device-api-key header and deviceId are required for IoT ingestion',
        401,
        'DEVICE_AUTH_REQUIRED'
      );
    }

    const device = await Device.findOne({ deviceId }).select('+apiKeyHash');
    if (!device) {
      await recordAudit({
        action: 'IOT_AUTH_FAILED',
        actorEmail: `device:${deviceId}`,
        actorRole: 'IOT_DEVICE',
        targetType: 'DEVICE',
        targetId: deviceId,
        summary: `Unregistered device attempted IoT ingestion: ${deviceId}`,
        ipAddress: req.ip,
        outcome: 'DENIED',
      });
      return sendError(res, `Device ${deviceId} is not registered`, 401, 'DEVICE_NOT_REGISTERED');
    }

    const incomingHash = hashDeviceApiKey(apiKey);
    const valid =
      device.apiKeyHash.length === incomingHash.length &&
      crypto.timingSafeEqual(Buffer.from(device.apiKeyHash), Buffer.from(incomingHash));

    if (!valid) {
      await recordAudit({
        action: 'IOT_AUTH_FAILED',
        actorEmail: `device:${deviceId}`,
        actorRole: 'IOT_DEVICE',
        targetType: 'DEVICE',
        targetId: deviceId,
        summary: `Invalid API key presented by device ${deviceId}`,
        ipAddress: req.ip,
        outcome: 'DENIED',
      });
      return sendError(res, 'Invalid device API key', 401, 'INVALID_DEVICE_KEY');
    }

    req.device = device;
    return next();
  } catch (err) {
    return next(err);
  }
}
