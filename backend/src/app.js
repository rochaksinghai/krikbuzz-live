import express from 'express';

import qaRoutes
  from './routes/qa.routes.js';

import chatRoutes
  from './routes/chat.routes.js';

import cors from 'cors';

import helmet from 'helmet';

import {
  env,
} from './config/env.js';

import healthRoutes
  from './routes/health.routes.js';

import authRoutes
  from './routes/auth.routes.js';

import matchRoutes
  from './routes/match.routes.js';

import simulatorRoutes
  from './routes/simulator.routes.js';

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

    methods: [
      'GET',
      'POST',
      'OPTIONS',
    ],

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

app.use(
  '/api',
  healthRoutes
);

app.use(
  '/api/auth',
  authRoutes
);

app.use(
  '/api/matches',
  matchRoutes
);

app.use(
  '/api/matches',
  simulatorRoutes
);

app.use(
  '/api/matches',
  chatRoutes
);

app.use(
  '/api/matches',
  qaRoutes
);

app.use(notFoundHandler);

app.use(errorHandler);

export default app;