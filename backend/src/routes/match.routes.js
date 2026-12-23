import { Router } from 'express';
import { z } from 'zod';

import {
  listMatchesController,
  getMatchController,
  getMatchBallsController,
  validateMatchId,
} from '../controllers/match.controller.js';

import {
  authenticate,
  requireRole,
} from '../middleware/auth.middleware.js';

import {
  HttpError,
} from '../utils/httpError.js';

import {
  getPredictionWindow,
  submitPrediction,
  getMyPredictions,
  getLeaderboard,
} from '../services/prediction.service.js';

const router = Router();

const predictionSchema = z.object({
  innings: z.number().int().min(1).max(2),

  over: z.number().int().min(0).max(49),

  bucket: z.enum(['0-5', '6-10', '11+']),

  cycle: z.number().int().positive().optional(),
}).strict();

router.get(
  '/',
  listMatchesController
);

router.get(
  '/:id',
  getMatchController
);

router.get(
  '/:id/balls',
  getMatchBallsController
);

router.get(
  '/:id/predictions/window',
  async (req, res, next) => {
    try {
      const matchId = validateMatchId(
        req.params.id
      );

      const window = await getPredictionWindow(
        matchId
      );

      return res.status(200).json({
        window,
      });
    } catch (error) {
      return next(error);
    }
  }
);

router.get(
  '/:id/predictions',
  authenticate,
  requireRole('fan'),
  async (req, res, next) => {
    try {
      const matchId = validateMatchId(
        req.params.id
      );

      const predictions = await getMyPredictions(
        matchId,
        req.user.id
      );

      return res.status(200).json({
        predictions,
      });
    } catch (error) {
      return next(error);
    }
  }
);

router.post(
  '/:id/predictions',
  authenticate,
  requireRole('fan'),
  async (req, res, next) => {
    try {
      const matchId = validateMatchId(
        req.params.id
      );

      const parsed = predictionSchema.safeParse(
        req.body
      );

      if (!parsed.success) {
        throw new HttpError(
          400,
          'Invalid prediction'
        );
      }

      const prediction = await submitPrediction({
        matchId,
        userId: req.user.id,
        ...parsed.data,
      });

      return res.status(201).json({
        prediction,
      });
    } catch (error) {
      return next(error);
    }
  }
);

router.get(
  '/:id/leaderboard',
  async (req, res, next) => {
    try {
      const matchId = validateMatchId(
        req.params.id
      );

      const leaderboard = await getLeaderboard(
        matchId
      );

      return res.status(200).json({
        leaderboard,
      });
    } catch (error) {
      return next(error);
    }
  }
);

export default router;
