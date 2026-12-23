import { Router } from 'express';

import {
  authenticate,
  requireRole,
} from '../middleware/auth.middleware.js';

import {
  simulateBallController,
} from '../controllers/simulator.controller.js';

const router = Router();

router.post(
  '/:id/simulate',

  authenticate,

  requireRole('admin'),

  simulateBallController
);

export default router;