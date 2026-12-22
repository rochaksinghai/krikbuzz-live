import { rateLimit } from 'express-rate-limit';

import { env } from '../config/env.js';

export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,

  limit: 20,

  standardHeaders: 'draft-8',

  legacyHeaders: false,

  skip: () => env.NODE_ENV === 'test',

  message: {
    error: 'Too many authentication attempts. Try again later.',
  },
});