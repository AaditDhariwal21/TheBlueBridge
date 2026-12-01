import type { RequestHandler } from 'express';
import multer from 'multer';

import { AVATAR_LIMITS } from '../../../shared/limits.ts';
import { AVATAR_TOO_LARGE } from '../lib/avatarImage.ts';
import { AppError, validationError } from '../lib/errors.ts';

/**
 * Receives one profile photo as multipart/form-data, field `avatar`, into memory (never to
 * disk). Stops reading at AVATAR_LIMITS.maxBytes (413), and refuses any other field or file,
 * so nothing else can ride along. The file's type is checked afterwards from its content
 * (lib/avatarImage.ts); the name and the MIME type the browser sent are ignored.
 * Mount after requireAuth and the rate limit, so only allowed requests are read at all.
 */
const receive = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: AVATAR_LIMITS.maxBytes, files: 1, fields: 0, parts: 1 },
}).single('avatar');

const ONE_IMAGE = 'Send one image, as the field “avatar”.';

export const receiveAvatar: RequestHandler = (req, res, next) => {
  receive(req, res, (error: unknown) => {
    if (error instanceof multer.MulterError) {
      next(
        error.code === 'LIMIT_FILE_SIZE'
          ? new AppError('PAYLOAD_TOO_LARGE', AVATAR_TOO_LARGE, { avatar: AVATAR_TOO_LARGE })
          : validationError({ avatar: ONE_IMAGE }),
      );
      return;
    }
    // Malformed multipart (no boundary, cut off): the request, not the server, is at fault.
    if (error !== undefined && error !== null) {
      next(validationError({ avatar: ONE_IMAGE }));
      return;
    }
    if (!req.file) {
      next(validationError({ avatar: 'Choose an image.' }));
      return;
    }
    next();
  });
};
