import express from 'express';
import cors from 'cors';
import helmet from 'helmet';

import { env } from './config/env.js';

import healthRoutes from './routes/health.routes.js';
import authRoutes from './routes/auth.routes.js';

import {
  notFoundHandler,
  errorHandler,
} from './middleware/error.middleware.js';

const app = express();

app.disable('x-powered-by');

app.use(helmet());

app.use(
  cors({
    origin: env.CORS_ORIGIN,
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
    ],
  })
);

app.use(
  express.json({
    limit: '32kb',
  })
);

// API routes
app.use('/api', healthRoutes);
app.use('/api/auth', authRoutes);

// Centralized error handling
app.use(notFoundHandler);
app.use(errorHandler);

export default app;