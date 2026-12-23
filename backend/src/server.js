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

const server = createServer(app);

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
  // Verify database availability.
  await query('SELECT 1');

  // Verify that simulator migrations exist.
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

      if (env.NODE_ENV !== 'test') {
        scheduler.start();

        console.log(
          `Simulator started for match: ${env.DEMO_MATCH_ID}`
        );

        console.log(
          `Ball interval: ${env.BALL_INTERVAL_MS}ms`
        );
      }
    }
  );
}

async function shutdown(signal) {
  if (shuttingDown) {
    return;
  }

  shuttingDown = true;

  console.log(
    `\nReceived ${signal}. Shutting down...`
  );

  const timeout = setTimeout(() => {
    console.error(
      'Graceful shutdown timed out'
    );

    process.exit(1);
  }, 10000);

  timeout.unref();

  try {
    await scheduler.stop();

    if (server.listening) {
      await new Promise((resolve, reject) => {
        server.close((error) => {
          if (error) {
            reject(error);
          } else {
            resolve();
          }
        });
      });
    }

    await closePool();

    clearTimeout(timeout);

    console.log(
      'Server shutdown completed'
    );

    process.exit(0);
  } catch (error) {
    console.error(
      'Shutdown failed:',
      error.code || error.message
    );

    process.exit(1);
  }
}

server.on('error', async (error) => {
  console.error(
    'HTTP server error:',
    error.code || error.message
  );

  await scheduler.stop();

  await closePool();

  process.exit(1);
});

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});

process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});

startServer().catch(async (error) => {
  console.error(
    'Server startup failed:',
    error.code || error.message
  );

  await closePool();

  process.exit(1);
});