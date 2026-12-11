import { Router, Request, Response, NextFunction } from 'express';
import { requireAuth } from '../middleware/auth';
import { Drain } from '../models/Drain';
import { sendError, sendSuccess } from '../utils/apiResponse';
import { getWeatherForecast, sanitizeWeatherQuery } from '../services/weatherService';

const router = Router();

router.get('/current', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const drainIdParam =
      typeof req.query.drainId === 'string' ? req.query.drainId.trim().toUpperCase() : '';
    const rawQuery = typeof req.query.q === 'string' ? req.query.q : undefined;
    const forceRefresh = req.query.refresh === 'true';

    let resolvedQuery: string | undefined = rawQuery;
    let drainContext: { drainId: string; name: string; zone: string } | null = null;

    if (drainIdParam) {
      const drain = await Drain.findOne({ drainId: drainIdParam })
        .select('drainId name zone location')
        .lean();
      if (!drain) {
        return sendError(res, `Drain '${drainIdParam}' not found`, 404, 'DRAIN_NOT_FOUND');
      }
      const coords = drain.location?.coordinates;
      if (Array.isArray(coords) && coords.length === 2) {
        resolvedQuery = `${coords[1]},${coords[0]}`;
      }
      drainContext = {
        drainId: drain.drainId,
        name: drain.name,
        zone: drain.zone,
      };
    }

    const safeQuery = sanitizeWeatherQuery(resolvedQuery);
    const weather = await getWeatherForecast(safeQuery, { forceRefresh });

    return sendSuccess(
      res,
      {
        ...weather,
        drainContext,
      },
      weather.status === 'LIVE'
        ? 'Live weather telemetry fetched'
        : weather.status === 'NOT_CONFIGURED'
          ? 'Weather API key not configured'
          : 'Weather telemetry degraded'
    );
  } catch (err) {
    return next(err);
  }
});

export default router;
