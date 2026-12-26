import {
  createServer,
} from 'node:http';

import app from './app.js';

import {
  env,
} from './config/env.js';

import {
  query,
  closePool,
} from './db/pool.js';

import {
  createSimulatorScheduler,
} from './simulator/simulator.scheduler.js';

import {
  publishBall,
} from './simulator/simulator.events.js';

import {
  attachWebSocketHub,
} from './websocket/websocket.hub.js';

import {
  createCommentaryWorker,
} from './ai/commentary.worker.js';

import {
  processNextCommentaryBatch,
} from './ai/commentary.batch.worker.js';

import {
  processNextCommentaryEnrichment,
} from './ai/commentary.enrichment.js';

import {
  publishCommentary,
} from './ai/commentary.events.js';

import {
  createRedisBridge,
} from './redis/redis.bridge.js';

import {
  processNextInningsSummary,
} from './ai/innings.summary.worker.js';

import {
  getPushConfig,
} from './push/push.config.js';

import {
  createWicketPushWorker,
} from './push/push.worker.js';

const pushConfig = getPushConfig();

const pushWorker = createWicketPushWorker({
  matchId: env.DEMO_MATCH_ID,
  config: pushConfig,
});

const server = createServer(app);

const redisBridge = env.REDIS_URL
  ? createRedisBridge({
      url: env.REDIS_URL,
      channel: env.REDIS_CHANNEL,
    })
  : null;

const commentaryWorker = createCommentaryWorker({
  matchId: env.DEMO_MATCH_ID,

  processJob: (options) => processNextCommentaryBatch({
    ...options,

    useProvider: !env.AI_COMPACT_COMMENTARY_ENABLED,
  }),

  minJobIntervalMs: env.AI_COMMENTARY_INTERVAL_MS,

  onCommentary: publishCommentary,
});

const commentaryEnrichmentWorker = createCommentaryWorker({
  matchId: env.DEMO_MATCH_ID,

  processJob: processNextCommentaryEnrichment,

  minJobIntervalMs: 480000,

  idlePollIntervalMs: 30000,
});

const inningsSummaryWorker = createCommentaryWorker({
  matchId: env.DEMO_MATCH_ID,

  processJob: processNextInningsSummary,

  minJobIntervalMs: 30000,

  idlePollIntervalMs: 15000,
});

const websocketHub =
  attachWebSocketHub(server, {
    remoteEvents: redisBridge?.remoteEvents,
  });

let shuttingDown = false;

const scheduler = createSimulatorScheduler({
  matchId: env.DEMO_MATCH_ID,

  onBall: (event) => {
    publishBall(event);

    console.log(
      `[Simulator] ` +
      `Match: ${event.matchId} | ` +
      `Seq: ${event.seq} | ` +
      `Cycle: ${event.cycle} | ` +
      `Innings: ${event.innings} | ` +
      `Score: ${event.scoreboard.runs}/` +
      `${event.scoreboard.wickets} | ` +
      `Overs: ${event.scoreboard.overs}`
    );

    if (event.transition) {
      console.log(
        '[Simulator] Transition:',
        JSON.stringify(event.transition)
      );
    }
  },

  onError: (error) => {
    console.error(
      '[Simulator] Error:',
      error.code || error.message
    );
  },
});

async function startServer() {
  await query('SELECT 1');

  await query(`
    SELECT
      m.next_ball_at,
      s.free_hit
    FROM matches m

    JOIN innings i
      ON i.match_id = m.id
      AND i.status = 'active'

    JOIN innings_simulation_state s
      ON s.innings_id = i.id

    LIMIT 1
  `);

  const demo = await query(
    `
      SELECT m.id

      FROM matches m

      JOIN innings i
        ON i.match_id = m.id
        AND i.status = 'active'

      JOIN innings_simulation_state s
        ON s.innings_id = i.id

      WHERE m.id = $1
        AND m.status = 'live'
    `,
    [env.DEMO_MATCH_ID]
  );

  if (demo.rows.length !== 1) {
    throw new Error(
      'Live demo simulation state is missing'
    );
  }

  if (redisBridge) {
    await redisBridge.start();

    console.log(
      '[Redis] Distributed event bridge connected'
    );
  } else {
    console.log(
      '[Redis] Distributed event bridge disabled'
    );
  }

  server.listen(
    env.PORT,
    '0.0.0.0',
    () => {
      console.log(
        `Krikbuzz Live API running on port ${env.PORT}`
      );

      console.log(
        `Environment: ${env.NODE_ENV}`
      );

      console.log(
        `Health: http://localhost:${env.PORT}/api/health`
      );

      console.log(
        `WebSocket: ws://localhost:${env.PORT}/ws?matchId=demo&since=0`
      );

      if (env.NODE_ENV !== 'test') {
        if (pushConfig) {
          pushWorker.start();

          console.log(
            '[Push] Wicket notification worker started'
          );
        }
        if (env.SIMULATOR_ENABLED) {
          scheduler.start();

          console.log(
            `Simulator started for match: ${env.DEMO_MATCH_ID}`
          );

          console.log(
            `Ball interval: ${env.BALL_INTERVAL_MS}ms`
          );
        } else {
          console.log(
            '[Simulator] Disabled on this instance'
          );
        }

        if (
          env.AI_COMMENTARY_ENABLED &&
          env.GEMINI_API_KEY
        ) {
          commentaryWorker.start();

          if (env.AI_COMPACT_COMMENTARY_ENABLED) {
            commentaryEnrichmentWorker.start();

            console.log(
              '[AI] Compact commentary enrichment worker started'
            );
          }

          inningsSummaryWorker.start();

          console.log(
            '[AI] Innings summary worker started'
          );

          console.log(
            '[AI] Commentary worker started'
          );
        } else {
          console.log(
            '[AI] Commentary worker disabled'
          );
        }


      }
    }
  );
}

async function shutdown(
  signal,
  exitCode = 0
) {
  if (shuttingDown) {
    return;
  }

  shuttingDown = true;

  console.log(
    `Received ${signal}. Shutting down...`
  );

  const timeout = setTimeout(() => {
    console.error(
      'Graceful shutdown timed out'
    );

    process.exit(1);
  }, 25000);

  timeout.unref();

  try {
    await Promise.all([
      scheduler.stop(),

      commentaryWorker.stop(),

      commentaryEnrichmentWorker.stop(),

      inningsSummaryWorker.stop(),

      pushWorker.stop(),
    ]);

    await websocketHub.close();

    if (server.listening) {
      await new Promise(
        (resolve, reject) => {
          server.close((error) => {
            if (error) {
              reject(error);
            } else {
              resolve();
            }
          });
        }
      );
    }

    redisBridge?.close();

    await closePool();

    clearTimeout(timeout);

    console.log(
      'Server shutdown completed'
    );

    process.exit(exitCode);
  } catch (error) {
    console.error(
      'Shutdown failed:',
      error.code || error.message
    );

    process.exit(1);
  }
}

server.on('error', (error) => {
  console.error(
    'HTTP server error:',
    error.code || error.message
  );

  void shutdown(
    'HTTP_SERVER_ERROR',
    1
  );
});

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});

process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});

startServer().catch((error) => {
  console.error(
    'Server startup failed:',
    error.code || error.message
  );

  void shutdown(
    'STARTUP_FAILURE',
    1
  );
});
