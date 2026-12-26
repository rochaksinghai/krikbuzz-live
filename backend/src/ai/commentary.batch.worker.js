import { env } from '../config/env.js';

import {
  fallbackCommentaryBatch,
} from './grounded.fallback.js';

import {
  generateCommentaryBatch,
  MAX_COMMENTARY_BATCH_SIZE,
} from './commentary.batch.service.js';

import {
  buildCommentaryOptions,
} from './commentary.service.js';

import {
  claimCommentaryJobs,
  getBallFactsBatch,
  completeCommentaryBatch,
  failCommentaryJob,
} from './commentary.repository.js';

export async function processNextCommentaryBatch({
  matchId = env.DEMO_MATCH_ID,

  batchSize = MAX_COMMENTARY_BATCH_SIZE,

  generate = generateCommentaryBatch,

  useProvider = true,
} = {}) {
  const jobs = await claimCommentaryJobs(
    matchId,
    batchSize
  );

  if (jobs.length === 0) {
    return null;
  }

  try {
    const jobsByBallId = new Map(
      jobs.map((job) => [
        job.ball_id,
        job,
      ])
    );

    const balls = await getBallFactsBatch(
      jobs.map((job) => job.ball_id)
    );

    if (
      balls.length !== jobs.length ||
      balls.some(
        (ball) =>
          ball.matchId !== matchId ||
          !jobsByBallId.has(ball.id)
      )
    ) {
      throw new Error(
        'Commentary batch facts incomplete'
      );
    }

    let generated;

    let source = 'match-data';

    if (!useProvider) {
      generated = fallbackCommentaryBatch(balls);
    } else {
      try {
        generated = await generate(balls);
        source = 'gemini';

      } catch (error) {
        if (error?.status !== 503) {
          throw error;
        }

        generated = fallbackCommentaryBatch(balls);
      }
    }

    if (
      !Array.isArray(generated) ||
      generated.length !== balls.length
    ) {
      throw new Error(
        'Invalid generated commentary batch'
      );
    }

    const generatedByBallId = new Map(
      generated.map((entry) => [
        entry.ballId,
        entry,
      ])
    );

    if (
      generatedByBallId.size !== balls.length
    ) {
      throw new Error(
        'Duplicate generated commentary'
      );
    }

    const items = balls.map((ball) => {
      const entry = generatedByBallId.get(
        ball.id
      );

      if (
        !entry ||
        entry.seq !== ball.seq ||
        !buildCommentaryOptions(ball)
          .includes(entry.commentary)
      ) {
        throw new Error(
          'Ungrounded commentary result'
        );
      }

      return {
        job: jobsByBallId.get(ball.id),

        commentary: entry.commentary,

        source,
      };
    });

    const completed =
      await completeCommentaryBatch(items);

    const completedIds = new Set(
      completed.map((row) => row.id)
    );

    const events = balls
      .filter((ball) =>
        completedIds.has(ball.id)
      )
      .map((ball) => ({
        type: 'commentary',

        matchId: ball.matchId,

        ballId: ball.id,

        seq: ball.seq,

        commentary:
          generatedByBallId.get(ball.id)
            .commentary,

        commentarySource: source,
      }))
      .sort((a, b) => a.seq - b.seq);

    if (source === 'gemini' && events.length > 0) {
      console.info(
        '[Gemini] Grounded commentary persisted:',
        events.length
      );
    }

    return {
      status: events.length > 0
        ? 'completed'
        : 'superseded',

      events,
    };
  } catch {
    const statuses = await Promise.all(
      jobs.map((job) =>
        failCommentaryJob(job)
      )
    );

    return {
      status: statuses.includes('pending')
        ? 'pending'
        : statuses.includes('failed')
          ? 'failed'
          : 'superseded',

      events: [],
    };
  }
}
