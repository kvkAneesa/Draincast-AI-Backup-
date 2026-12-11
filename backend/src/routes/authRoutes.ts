import { Router, Request, Response, NextFunction } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { User } from '../models/User';
import { env } from '../config/env';
import { requireAuth, signAuthToken } from '../middleware/auth';
import { authLimiter } from '../middleware/rateLimit';
import { sendError, sendSuccess } from '../utils/apiResponse';
import { recordAudit } from '../services/auditService';
import { DEMO_ACCOUNTS_METADATA } from '../services/demoSeedService';

const router = Router();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
});

const registerSchema = z.object({
  name: z.string().min(2).max(100),
  email: z.string().email(),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .regex(/[A-Z]/, 'Password must include an uppercase letter')
    .regex(/[a-z]/, 'Password must include a lowercase letter')
    .regex(/[0-9]/, 'Password must include a digit'),
  department: z.string().max(100).optional(),
  phone: z.string().max(30).optional(),
});

router.post('/login', authLimiter, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = loginSchema.parse(req.body);
    const email = parsed.email.toLowerCase().trim();

    const user = await User.findOne({ email }).select('+passwordHash');
    if (!user || !user.isActive) {
      await recordAudit({
        action: 'AUTH_LOGIN_FAILED',
        actorEmail: email,
        actorRole: 'UNKNOWN',
        targetType: 'AUTH',
        summary: `Failed login attempt for ${email}`,
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
        outcome: 'DENIED',
      });
      return sendError(res, 'Invalid email or password', 401, 'INVALID_CREDENTIALS');
    }

    const match = await bcrypt.compare(parsed.password, user.passwordHash);
    if (!match) {
      await recordAudit({
        action: 'AUTH_LOGIN_FAILED',
        actorId: String(user._id),
        actorEmail: user.email,
        actorRole: user.role,
        targetType: 'AUTH',
        summary: `Incorrect password provided for ${user.email}`,
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
        outcome: 'DENIED',
      });
      return sendError(res, 'Invalid email or password', 401, 'INVALID_CREDENTIALS');
    }

    user.lastLoginAt = new Date();
    await user.save();

    const token = signAuthToken({
      userId: String(user._id),
      email: user.email,
      role: user.role,
      name: user.name,
      tokenVersion: user.tokenVersion ?? 0,
    });

    await recordAudit({
      action: 'AUTH_LOGIN_SUCCESS',
      actorId: String(user._id),
      actorEmail: user.email,
      actorRole: user.role,
      targetType: 'AUTH',
      summary: `User ${user.email} signed in (${user.role})`,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      outcome: 'SUCCESS',
    });

    return sendSuccess(
      res,
      {
        token,
        expiresIn: env.jwtExpiresIn,
        user: {
          id: String(user._id),
          name: user.name,
          email: user.email,
          role: user.role,
          department: user.department,
          isDemo: user.isDemo,
          lastLoginAt: user.lastLoginAt,
        },
      },
      'Authentication successful'
    );
  } catch (err) {
    return next(err);
  }
});

router.post('/register', authLimiter, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = registerSchema.parse(req.body);
    const email = parsed.email.toLowerCase().trim();

    const exists = await User.findOne({ email });
    if (exists) {
      return sendError(res, 'An account with this email already exists', 409, 'EMAIL_EXISTS');
    }

    const passwordHash = await bcrypt.hash(parsed.password, env.bcryptRounds);
    // Public self-registration is strictly restricted to CITIZEN role to prevent privilege escalation
    const user = await User.create({
      name: parsed.name.trim(),
      email,
      passwordHash,
      role: 'CITIZEN',
      department: parsed.department || 'Community Member',
      phone: parsed.phone,
      isActive: true,
      isDemo: false,
    });

    const token = signAuthToken({
      userId: String(user._id),
      email: user.email,
      role: user.role,
      name: user.name,
      tokenVersion: user.tokenVersion ?? 0,
    });

    await recordAudit({
      action: 'USER_REGISTERED',
      actorId: String(user._id),
      actorEmail: user.email,
      actorRole: user.role,
      targetType: 'USER',
      targetId: String(user._id),
      summary: `New citizen account registered: ${user.email}`,
      ipAddress: req.ip,
      outcome: 'SUCCESS',
    });

    return sendSuccess(
      res,
      {
        token,
        expiresIn: env.jwtExpiresIn,
        user: {
          id: String(user._id),
          name: user.name,
          email: user.email,
          role: user.role,
          department: user.department,
          isDemo: user.isDemo,
        },
      },
      'Account created successfully',
      201
    );
  } catch (err) {
    return next(err);
  }
});

router.get('/me', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = await User.findById(req.user!.userId).lean();
    if (!user) return sendError(res, 'User not found', 404, 'NOT_FOUND');
    return sendSuccess(res, {
      id: String(user._id),
      name: user.name,
      email: user.email,
      role: user.role,
      department: user.department,
      phone: user.phone,
      isDemo: user.isDemo,
      lastLoginAt: user.lastLoginAt,
      createdAt: user.createdAt,
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/logout', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    await User.findByIdAndUpdate(req.user!.userId, { $inc: { tokenVersion: 1 } });
    await recordAudit({
      action: 'AUTH_LOGOUT',
      actorId: req.user!.userId,
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      targetType: 'AUTH',
      summary: `User ${req.user!.email} logged out (session token revoked)`,
      ipAddress: req.ip,
      outcome: 'SUCCESS',
    });
    return sendSuccess(res, { loggedOut: true }, 'Logged out');
  } catch (err) {
    return next(err);
  }
});

// Returns non-secret role directory for development demo banner (never returns passwords)
router.get('/demo-info', (_req: Request, res: Response) => {
  return sendSuccess(res, {
    demoModeEnabled: env.enableDemoMode,
    accounts: env.enableDemoMode ? DEMO_ACCOUNTS_METADATA : [],
    note: 'Demo accounts are available solely in development/demonstration environments. Never use demo accounts in production.',
  });
});

export default router;
