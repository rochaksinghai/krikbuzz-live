import { env } from '../config/env.js';

import {
  fallbackCommentary,
} from './grounded.fallback.js';

import {
  generateBallCommentary,
} from './commentary.service.js';

import {
  claimCommentaryJob,
  getBallFacts,
  completeCommentaryJob,
  failCommentaryJob,
} from './commentary.repository.js';

export async function processNextCommentary({
  matchId = env.DEMO_MATCH_ID,

  generate = generateBallCommentary,
} = {}) {
  const job = await claimCommentaryJob(
    matchId
  );

  if (!job) {
    return null;
  }

  try {
    const ball = await getBallFacts(
      job.ball_id
    );

    if (!ball) {
      throw new Error('Ball not found');
    }

    let commentary;

    let source = 'gemini';

    try {
      commentary = await generate(ball);

    } catch (error) {
      if (error?.status !== 503) {
        throw error;
      }

      source = 'match-data';

      commentary = fallbackCommentary(ball);
    }

    if (
      typeof commentary !== 'string' ||
      commentary.trim().length === 0 ||
      commentary.length > 500
    ) {
      throw new Error(
        'Invalid commentary result'
      );
    }

    const completed =
      await completeCommentaryJob(
        job,
        commentary,
        source
      );

    if (!completed) {
      return {
        status: 'superseded',
      };
    }

    return {
      status: 'completed',

      event: {
        type: 'commentary',

        matchId: ball.matchId,

        ballId: ball.id,

        seq: ball.seq,

        commentary,

        commentarySource: source,
      },
    };
  } catch {
    const status = await failCommentaryJob(
      job
    );

    return {
      status: status ?? 'superseded',
    };
  }
}

export function createCommentaryWorker({
  matchId = env.DEMO_MATCH_ID,

  processJob = processNextCommentary,

  minJobIntervalMs = 250,

  idlePollIntervalMs = 1000,

  onCommentary = () => {},

  onError = (error) => {
    console.error(
      '[Commentary worker]',
      error.code || error.name
    );
  },
} = {}) {
  let running = false;

  let timer = null;

  let inFlight = null;

  function schedule(delayMs) {
    if (!running) return;

    timer = setTimeout(
      tick,
      delayMs
    );
  }

  async function tick() {
    if (!running || inFlight) {
      return;
    }

    let nextDelay = idlePollIntervalMs;

    inFlight = Promise.resolve()
      .then(async () => {
        const result = await processJob({
          matchId,
        });

        if (result) {
          nextDelay = minJobIntervalMs;
        }

        if (
          result?.status === 'completed'
        ) {
          nextDelay = minJobIntervalMs;

          const events =
            result.events ?? [result.event];

          for (const event of events) {
            await onCommentary(event);
          }
        } else if (
          result?.status === 'pending' ||
          result?.status === 'failed'
        ) {
          nextDelay = Math.max(30000, minJobIntervalMs);
        }
      });

    try {
      await inFlight;
    } catch (error) {
      nextDelay = Math.max(30000, minJobIntervalMs);

      onError(error);
    } finally {
      inFlight = null;

      schedule(nextDelay);
    }
  }

  function start() {
    if (running) {
      return false;
    }

    running = true;

    void tick();

    return true;
  }

  async function stop() {
    running = false;

    clearTimeout(timer);

    timer = null;

    if (inFlight) {
      try {
        await inFlight;
      } catch {
        // The running tick handles the error.
      }
    }
  }

  return {
    start,
    stop,
    isRunning: () => running,
  };
}
