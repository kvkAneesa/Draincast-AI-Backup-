import { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import multer from 'multer';
import { env } from '../config/env';
import { sendError } from '../utils/apiResponse';
import { safeUnlinkUploadedFile } from './upload';

export function notFoundHandler(req: Request, res: Response) {
  return sendError(res, `Route not found: ${req.method} ${req.originalUrl}`, 404, 'NOT_FOUND');
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  safeUnlinkUploadedFile(req.file?.path);

  if (err instanceof ZodError) {
    return sendError(
      res,
      'Request validation failed',
      400,
      'VALIDATION_ERROR',
      err.errors.map((e) => ({ path: e.path.join('.'), message: e.message }))
    );
  }

  if (err instanceof multer.MulterError) {
    const msg =
      err.code === 'LIMIT_FILE_SIZE'
        ? `File exceeds maximum allowed size (${env.maxUploadSizeMb} MB)`
        : `File upload error: ${err.message}`;
    return sendError(res, msg, 400, 'UPLOAD_ERROR');
  }

  const errorObj = err as { statusCode?: number; code?: number | string; message?: string; name?: string };

  if (errorObj.code === 11000) {
    return sendError(res, 'A record with this unique identifier already exists', 409, 'DUPLICATE_KEY');
  }

  if (errorObj.name === 'CastError') {
    return sendError(res, 'Invalid resource identifier format', 400, 'INVALID_ID');
  }

  if (errorObj.statusCode && errorObj.statusCode >= 400 && errorObj.statusCode < 500) {
    return sendError(res, errorObj.message || 'Request failed', errorObj.statusCode, 'CLIENT_ERROR');
  }

  if (env.nodeEnv !== 'test') {
    console.error('[ERROR]', err);
  }

  return sendError(
    res,
    env.nodeEnv === 'production'
      ? 'An internal server error occurred'
      : errorObj.message || 'Internal server error',
    500,
    'INTERNAL_ERROR'
  );
}
