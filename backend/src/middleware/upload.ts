import fs from 'fs';
import path from 'path';
import { Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';
import { env } from '../config/env';

fs.mkdirSync(env.uploadDir, { recursive: true });

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const EXT_MAP: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, env.uploadDir);
  },
  filename: (_req, file, cb) => {
    const ext = EXT_MAP[file.mimetype] || '.bin';
    cb(null, `${Date.now()}-${uuidv4().slice(0, 8)}${ext}`);
  },
});

export const imageUpload = multer({
  storage,
  limits: {
    fileSize: env.maxUploadSizeMb * 1024 * 1024,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      const err = Object.assign(
        new Error('Unsupported image format. Only JPEG, PNG, and WEBP images are permitted.'),
        { statusCode: 400 }
      );
      return cb(err);
    }
    const ext = path.extname(file.originalname).toLowerCase();
    if (ext && !['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) {
      const err = Object.assign(new Error('Invalid file extension for image upload.'), {
        statusCode: 400,
      });
      return cb(err);
    }
    return cb(null, true);
  },
});

function hasValidImageSignature(header: Buffer, mimeType: string): boolean {
  if (mimeType === 'image/jpeg') {
    return header.length >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    return (
      header.length >= 8 &&
      header[0] === 0x89 &&
      header[1] === 0x50 &&
      header[2] === 0x4e &&
      header[3] === 0x47 &&
      header[4] === 0x0d &&
      header[5] === 0x0a &&
      header[6] === 0x1a &&
      header[7] === 0x0a
    );
  }
  if (mimeType === 'image/webp') {
    return (
      header.length >= 12 &&
      header.subarray(0, 4).toString('ascii') === 'RIFF' &&
      header.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

export function safeUnlinkUploadedFile(filePath?: string): void {
  if (!filePath) return;
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch {
    // Best-effort cleanup
  }
}

export function validateImageMagicBytes(req: Request, _res: Response, next: NextFunction) {
  if (!req.file) return next();
  try {
    const fd = fs.openSync(req.file.path, 'r');
    const buf = Buffer.alloc(12);
    const bytesRead = fs.readSync(fd, buf, 0, 12, 0);
    fs.closeSync(fd);

    if (!hasValidImageSignature(buf.subarray(0, bytesRead), req.file.mimetype)) {
      safeUnlinkUploadedFile(req.file.path);
      return next(
        Object.assign(
          new Error('Uploaded file signature does not match declared JPEG, PNG, or WEBP image format.'),
          { statusCode: 400 }
        )
      );
    }
    return next();
  } catch (err) {
    safeUnlinkUploadedFile(req.file.path);
    return next(err);
  }
}
