import { Router, Request, Response, NextFunction } from 'express';
import { AuditLog } from '../models/AuditLog';
import { Device } from '../models/Device';
import { User } from '../models/User';
import { requireAuth, requireRoles } from '../middleware/auth';
import { parsePagination, sendSuccess } from '../utils/apiResponse';
import { env } from '../config/env';
import { getDatabaseMode } from '../config/database';

const router = Router();

router.get(
  '/',
  requireAuth,
  requireRoles('SUPER_ADMIN', 'MUNICIPAL_ADMIN', 'TECHNICAL_OPERATOR'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const filter: Record<string, unknown> = {};
      const outcome = typeof req.query.outcome === 'string' ? req.query.outcome : undefined;
      const action = typeof req.query.action === 'string' ? req.query.action : undefined;
      if (outcome && ['SUCCESS', 'DENIED', 'ERROR'].includes(outcome)) filter.outcome = outcome;
      if (action && action.trim()) filter.action = action.trim();

      const { page, limit, skip } = parsePagination({
        page: req.query.page,
        limit: req.query.limit ?? 100,
      });

      const [logs, totalLogs, totalUsers, activeDevices, deniedCount] = await Promise.all([
        AuditLog.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
        AuditLog.countDocuments(filter),
        User.countDocuments(),
        Device.countDocuments(),
        AuditLog.countDocuments({ outcome: 'DENIED' }),
      ]);

      return sendSuccess(
        res,
        {
          securityPosture: {
            rbacEnforced: true,
            jwtExpiry: env.jwtExpiresIn,
            bcryptRounds: env.bcryptRounds,
            helmetHeadersEnabled: true,
            rateLimitingEnabled: true,
            deviceApiKeysHashed: true,
            uploadValidationEnabled: true,
            databaseMode: getDatabaseMode(),
            totalUsers,
            registeredDevices: activeDevices,
            deniedAccessEvents: deniedCount,
          },
          logs,
        },
        'OK',
        200,
        { page, limit, total: totalLogs, totalPages: Math.max(1, Math.ceil(totalLogs / limit)) }
      );
    } catch (err) {
      return next(err);
    }
  }
);

export default router;
