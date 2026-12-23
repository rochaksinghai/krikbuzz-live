import { Router } from 'express';
import { z } from 'zod';
import { rateLimit } from 'express-rate-limit';

import { env } from '../config/env.js';

import {
  validateMatchId,
} from '../controllers/match.controller.js';

import {
  HttpError,
} from '../utils/httpError.js';

import {
  answerMatchQuestion,
} from '../ai/qa.service.js';

const router = Router();

const questionSchema = z.object({
  question: z.string()
    .trim()
    .min(1)
    .max(300),
}).strict();

const qaRateLimiter = rateLimit({
  windowMs: 60000,

  limit: 10,

  standardHeaders: 'draft-8',

  legacyHeaders: false,

  skip: () => env.NODE_ENV === 'test',

  message: {
    error: 'Too many questions. Please try again later.',
  },
});

router.post(
  ['/:id/ask', '/:id/qa'],

  qaRateLimiter,

  async (req, res, next) => {
    try {
      const matchId = validateMatchId(
        req.params.id
      );

      const parsed = questionSchema.safeParse(
        req.body
      );

      if (!parsed.success) {
        throw new HttpError(
          400,
          'Question must contain 1 to 300 characters'
        );
      }

      const answer =
        await answerMatchQuestion({
          matchId,

          question:
            parsed.data.question,
        });

      res.set('Cache-Control', 'no-store');

      return res.status(200).json(answer);
    } catch (error) {
      return next(error);
    }
  }
);

export default router;
