import { Router } from 'express';

import {
  signupController,
  loginController,
} from '../controllers/auth.controller.js';

import {
  authRateLimiter,
} from '../middleware/rateLimit.middleware.js';

import {
  authenticate,
} from '../middleware/auth.middleware.js';

const router = Router();

router.post(
  '/signup',
  authRateLimiter,
  signupController
);

router.post(
  '/login',
  authRateLimiter,
  loginController
);

router.get(
  '/me',
  authenticate,
  (req, res) => {
    return res.status(200).json({
      user: req.user,
    });
  }
);

export default router;