import { z } from 'zod';

import { verifyToken } from '../utils/token.js';
import { HttpError } from '../utils/httpError.js';

import {
  findUserById,
} from '../services/auth.service.js';

const userIdSchema = z.string().uuid();

export async function authenticate(
  req,
  res,
  next
) {
  const authorization = req.get('authorization');

  if (!authorization) {
    return next(
      new HttpError(
        401,
        'Authentication required'
      )
    );
  }

  const match = authorization.match(
    /^Bearer\s+(\S+)$/i
  );

  if (!match) {
    return next(
      new HttpError(
        401,
        'Invalid authorization header'
      )
    );
  }

  let payload;

  try {
    payload = verifyToken(match[1]);
  } catch {
    return next(
      new HttpError(
        401,
        'Invalid or expired token'
      )
    );
  }

  if (
    typeof payload !== 'object' ||
    !userIdSchema.safeParse(payload.sub).success
  ) {
    return next(
      new HttpError(
        401,
        'Invalid token identity'
      )
    );
  }

  try {
    const user = await findUserById(payload.sub);

    if (!user) {
      return next(
        new HttpError(
          401,
          'User account not found'
        )
      );
    }

    req.user = user;

    return next();
  } catch (error) {
    return next(error);
  }
}

export function requireRole(...allowedRoles) {
  return function authorize(req, res, next) {
    if (!req.user) {
      return next(
        new HttpError(
          401,
          'Authentication required'
        )
      );
    }

    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new HttpError(
          403,
          'Insufficient permissions'
        )
      );
    }

    return next();
  };
}