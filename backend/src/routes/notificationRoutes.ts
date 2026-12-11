import { Router, Request, Response, NextFunction } from 'express';
import { Types } from 'mongoose';
import { Notification } from '../models/Notification';
import { requireAuth } from '../middleware/auth';
import { sendError, sendSuccess } from '../utils/apiResponse';

const router = Router();

router.get('/', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const notifications = await Notification.find({
      $or: [{ userRef: req.user!.userId }, { targetRoles: req.user!.role }],
    })
      .sort({ createdAt: -1 })
      .limit(30)
      .lean();

    const mapped = notifications.map((n) => ({
      ...n,
      id: String(n._id),
      isRead: (n.readBy || []).some((id) => String(id) === req.user!.userId),
    }));

    return sendSuccess(res, mapped);
  } catch (err) {
    return next(err);
  }
});

router.patch('/:id/read', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = String(req.params.id);
    if (!Types.ObjectId.isValid(id)) {
      return sendError(res, 'Invalid notification identifier format', 400, 'INVALID_ID');
    }

    const updated = await Notification.findOneAndUpdate(
      {
        _id: id,
        $or: [{ userRef: req.user!.userId }, { targetRoles: req.user!.role }],
      },
      { $addToSet: { readBy: req.user!.userId } },
      { new: true }
    );
    if (!updated) return sendError(res, 'Notification not found', 404, 'NOT_FOUND');

    return sendSuccess(res, { read: true });
  } catch (err) {
    return next(err);
  }
});

export default router;
