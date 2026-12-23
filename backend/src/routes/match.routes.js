import { Router } from 'express';

import {
  listMatchesController,
  getMatchController,
  getMatchBallsController,
} from '../controllers/match.controller.js';

const router = Router();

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

export default router;