import express from 'express';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import qaRoutes
  from './routes/qa.routes.js';

import pushRoutes
  from './routes/push.routes.js';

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

if (env.NODE_ENV === 'production') {
  const frontendOrigin = new URL(env.CORS_ORIGIN);

  const socketOrigin = new URL(
    frontendOrigin.origin
  );

  socketOrigin.protocol =
    frontendOrigin.protocol === 'https:'
      ? 'wss:'
      : 'ws:';

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          connectSrc: [
            "'self'",
            socketOrigin.origin,
          ],
          upgradeInsecureRequests:
            frontendOrigin.protocol === 'https:'
              ? []
              : null,
        },
      },
    })
  );
} else {
  app.use(helmet());
}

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

app.use(
  '/api/matches',
  pushRoutes
);

if (env.NODE_ENV === 'production') {
  const frontendDist = fileURLToPath(
    new URL(
      '../../frontend/dist/',
      import.meta.url
    )
  );

  if (
    !existsSync(
      join(frontendDist, 'index.html')
    )
  ) {
    throw new Error(
      'Production frontend build is missing'
    );
  }

  const serveFrontend = express.static(
    frontendDist,
    {
      index: 'index.html',
      redirect: false,
      fallthrough: true,
    }
  );

  app.use((req, res, next) => {
    if (
      req.path === '/api' ||
      req.path.startsWith('/api/') ||
      req.path === '/ws'
    ) {
      return next();
    }

    return serveFrontend(req, res, next);
  });
}

app.use(notFoundHandler);

app.use(errorHandler);

export default app;
