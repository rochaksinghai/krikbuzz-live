import { Router } from 'express';
import { z } from 'zod';

import {
  authenticate,
  requireRole,
} from '../middleware/auth.middleware.js';

import {
  validateMatchId,
} from '../controllers/match.controller.js';

import {
  HttpError,
} from '../utils/httpError.js';

import {
  sendChatMessage,
  getChatHistory,
  QUICK_REACTIONS,
} from '../services/chat.service.js';

const router = Router();

const chatSchema = z.object({
  text: z.string()
    .trim()
    .min(1)
    .max(500),
}).strict();

router.get(
  '/:id/chat',
  async (req, res, next) => {
    try {
      const matchId = validateMatchId(
        req.params.id
      );

      const messages = await getChatHistory(
        matchId
      );

      return res.status(200).json({
        messages,
        quickReactions: QUICK_REACTIONS,
      });
    } catch (error) {
      return next(error);
    }
  }
);

router.post(
  '/:id/chat',
  authenticate,
  requireRole('fan'),
  async (req, res, next) => {
    try {
      const matchId = validateMatchId(
        req.params.id
      );

      const parsed = chatSchema.safeParse(
        req.body
      );

      if (!parsed.success) {
        throw new HttpError(
          400,
          'Chat text must contain 1 to 500 characters'
        );
      }

      const message = await sendChatMessage({
        matchId,
        user: req.user,
        text: parsed.data.text,
      });

      return res.status(201).json({
        message,
      });
    } catch (error) {
      if (error.status === 429) {
        res.set('Retry-After', '10');
      }

      return next(error);
    }
  }
);

export default router;
