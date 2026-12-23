import { Router } from 'express';
import { z } from 'zod';
import { rateLimit } from 'express-rate-limit';

import { env } from '../config/env.js';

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
  getPushConfig,
} from '../push/push.config.js';

import {
  isAllowedPushEndpoint,
  pushSubscriptionSchema,
} from '../push/push.validation.js';

import {
  savePushSubscription,
  deletePushSubscription,
} from '../push/push.repository.js';

const unsubscribeSchema = z.object({
  endpoint: z.string()
    .max(2048)
    .refine(isAllowedPushEndpoint),
}).strict();

export function createPushRouter({
  getConfig = getPushConfig,
} = {}) {
  const router = Router();

  const limiter = rateLimit({
    windowMs: 60000,

    limit: 10,

    keyGenerator: (req) => req.user.id,

    standardHeaders: 'draft-8',

    legacyHeaders: false,

    skip: () => env.NODE_ENV === 'test',

    message: {
      error: 'Too many notification requests',
    },
  });

  router.get(
    '/:id/push-key',

    (req, res) => {
      validateMatchId(req.params.id);

      const config = getConfig();

      res.set('Cache-Control', 'no-store');

      return res.json({
        enabled: Boolean(config),

        publicKey: config?.publicKey ?? null,
      });
    }
  );

  router.post(
    '/:id/push-subscriptions',

    authenticate,
    requireRole('fan'),
    limiter,

    async (req, res) => {
      const matchId = validateMatchId(
        req.params.id
      );

      if (!getConfig()) {
        throw new HttpError(
          503,
          'Push notifications are disabled'
        );
      }

      const parsed =
        pushSubscriptionSchema.safeParse(req.body);

      if (!parsed.success) {
        throw new HttpError(
          400,
          'Invalid push subscription'
        );
      }

      await savePushSubscription({
        userId: req.user.id,

        matchId,

        subscription: parsed.data,
      });

      res.set('Cache-Control', 'no-store');

      return res.status(201).json({
        subscribed: true,
      });
    }
  );

  router.post(
    '/:id/push-subscriptions/unsubscribe',

    authenticate,
    requireRole('fan'),
    limiter,

    async (req, res) => {
      const matchId = validateMatchId(
        req.params.id
      );

      const parsed =
        unsubscribeSchema.safeParse(req.body);

      if (!parsed.success) {
        throw new HttpError(
          400,
          'Invalid subscription endpoint'
        );
      }

      await deletePushSubscription({
        userId: req.user.id,

        matchId,

        endpoint: parsed.data.endpoint,
      });

      res.set('Cache-Control', 'no-store');

      return res.json({
        subscribed: false,
      });
    }
  );

  return router;
}

export default createPushRouter();
