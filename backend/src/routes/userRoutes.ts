import { Router, Request, Response, NextFunction } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { User } from '../models/User';
import { requireAuth, requireRoles } from '../middleware/auth';
import { parsePagination, sendError, sendSuccess } from '../utils/apiResponse';
import { USER_ROLES } from '../types/common';
import { recordAudit } from '../services/auditService';

const router = Router();

router.get(
  '/',
  requireAuth,
  requireRoles('SUPER_ADMIN', 'MUNICIPAL_ADMIN', 'FIELD_OFFICER', 'TECHNICAL_OPERATOR'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const roleFilter = typeof req.query.role === 'string' ? req.query.role : undefined;
      const filter: Record<string, unknown> = {};
      if (roleFilter && USER_ROLES.includes(roleFilter as any)) {
        filter.role = roleFilter;
      }

      const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
      const [users, total] = await Promise.all([
        User.find(filter)
          .select('name email role department isActive isDemo lastLoginAt createdAt')
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(limit)
          .lean(),
        User.countDocuments(filter),
      ]);

      return sendSuccess(
        res,
        users.map((u) => ({
          id: String(u._id),
          name: u.name,
          email: u.email,
          role: u.role,
          department: u.department,
          isActive: u.isActive,
          isDemo: u.isDemo,
          lastLoginAt: u.lastLoginAt,
          createdAt: u.createdAt,
        })),
        'OK',
        200,
        { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) }
      );
    } catch (err) {
      return next(err);
    }
  }
);

const updateProfileSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  department: z.string().trim().max(100).optional(),
  phone: z.string().trim().max(30).optional(),
});

router.patch('/me', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = updateProfileSchema.parse(req.body);
    const user = await User.findByIdAndUpdate(req.user!.userId, parsed, { new: true }).lean();
    if (!user) return sendError(res, 'User not found', 404, 'NOT_FOUND');

    await recordAudit({
      action: 'PROFILE_UPDATED',
      actorId: req.user!.userId,
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      targetType: 'USER',
      targetId: String(user._id),
      summary: `User ${user.email} updated profile settings`,
      ipAddress: req.ip,
    });

    return sendSuccess(res, {
      id: String(user._id),
      name: user.name,
      email: user.email,
      role: user.role,
      department: user.department,
      phone: user.phone,
    });
  } catch (err) {
    return next(err);
  }
});

const adminUpdateUserSchema = z.object({
  role: z.enum(USER_ROLES).optional(),
  isActive: z.boolean().optional(),
  department: z.string().trim().max(100).optional(),
});

router.patch(
  '/:id',
  requireAuth,
  requireRoles('SUPER_ADMIN', 'MUNICIPAL_ADMIN'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const targetId = String(req.params.id);
      if (!Types.ObjectId.isValid(targetId)) {
        return sendError(res, 'Invalid user identifier format', 400, 'INVALID_ID');
      }

      const parsed = adminUpdateUserSchema.parse(req.body);
      const targetUser = await User.findById(targetId);
      if (!targetUser) return sendError(res, 'User not found', 404, 'NOT_FOUND');

      if (
        (targetUser.role === 'SUPER_ADMIN' || parsed.role === 'SUPER_ADMIN') &&
        req.user!.role !== 'SUPER_ADMIN'
      ) {
        await recordAudit({
          action: 'ACCESS_DENIED',
          actorId: req.user!.userId,
          actorEmail: req.user!.email,
          actorRole: req.user!.role,
          targetType: 'USER',
          targetId,
          summary: `Blocked attempt by ${req.user!.role} to modify SUPER_ADMIN privileges`,
          ipAddress: req.ip,
          outcome: 'DENIED',
        });
        return sendError(res, 'Only Super Admin can manage or assign SUPER_ADMIN accounts', 403, 'FORBIDDEN');
      }

      if (targetId === req.user!.userId) {
        if (parsed.isActive === false || (parsed.role && parsed.role !== req.user!.role)) {
          return sendError(
            res,
            'Administrators cannot deactivate or change the role of their own active session',
            400,
            'SELF_LOCKOUT_PREVENTED'
          );
        }
      }

      const privilegeChanged =
        (parsed.role !== undefined && parsed.role !== targetUser.role) ||
        (parsed.isActive !== undefined && parsed.isActive !== targetUser.isActive);

      if (parsed.role !== undefined) targetUser.role = parsed.role;
      if (parsed.isActive !== undefined) targetUser.isActive = parsed.isActive;
      if (parsed.department !== undefined) targetUser.department = parsed.department;
      if (privilegeChanged) {
        targetUser.tokenVersion = (targetUser.tokenVersion ?? 0) + 1;
      }

      await targetUser.save();

      await recordAudit({
        action: 'USER_ROLE_OR_STATUS_UPDATED',
        actorId: req.user!.userId,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        targetType: 'USER',
        targetId: String(targetUser._id),
        summary: `Updated user ${targetUser.email} (role=${targetUser.role}, active=${targetUser.isActive})`,
        ipAddress: req.ip,
      });

      return sendSuccess(res, {
        id: String(targetUser._id),
        name: targetUser.name,
        email: targetUser.email,
        role: targetUser.role,
        department: targetUser.department,
        isActive: targetUser.isActive,
      });
    } catch (err) {
      return next(err);
    }
  }
);

export default router;
