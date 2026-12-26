import {
  describe,
  it,
  expect,
  vi,
  beforeAll,
  beforeEach,
  afterEach,
  afterAll,
} from 'vitest';

import {
  randomUUID,
} from 'node:crypto';

import {
  query,
  withTransaction,
  closePool,
} from '../../src/db/pool.js';

import {
  simulateNextBall,
} from '../../src/simulator/simulator.service.js';

import * as simulatorRepository
  from '../../src/simulator/simulator.repository.js';

import {
  getMatchBalls,
} from '../../src/services/match.service.js';

import {
  buildCommentaryOptions,
} from '../../src/ai/commentary.service.js';

import {
  claimCommentaryJob,
  completeCommentaryJob,
  failCommentaryJob,
} from '../../src/ai/commentary.repository.js';

import {
  processNextCommentary,
} from '../../src/ai/commentary.worker.js';

import {
  processNextCommentaryBatch,
} from '../../src/ai/commentary.batch.worker.js';

import {
  claimCommentaryJobs,
  completeCommentaryBatch,
} from '../../src/ai/commentary.repository.js';

import {
  processNextCommentaryEnrichment,
} from '../../src/ai/commentary.enrichment.js';

function batchFixture(balls) {
  return balls.map((ball) => ({
    ballId: ball.id,

    seq: ball.seq,

    commentary:
      buildCommentaryOptions(ball)[0],
  }));
}

import {
  getInningsFacts,
  claimInningsSummaryJob,
  completeInningsSummaryJob,
} from '../../src/ai/innings.summary.repository.js';

import {
  generateInningsSummary,
} from '../../src/ai/innings.summary.service.js';

import {
  processNextInningsSummary,
} from '../../src/ai/innings.summary.worker.js';

async function summaryFixture(facts) {
  return generateInningsSummary(
    facts,

    async () => ({
      blocked: false,

      data: {
        keys: [
          'score',
          'top_scorer',
          'best_over',
        ],
      },
    })
  );
}

async function finishFirstInnings() {
  await query(
    `
      UPDATE matches

      SET overs_limit = 1

      WHERE id = $1
    `,
    [matchId]
  );

  for (let index = 0; index < 6; index++) {
    await addBall();
  }

  const result = await query(
    `
      SELECT id

      FROM innings

      WHERE match_id = $1

        AND innings_number = 1

        AND status = 'completed'
    `,
    [matchId]
  );

  expect(result.rows).toHaveLength(1);

  return result.rows[0].id;
}

let matchId;

let databaseVerified = false;

async function addBall() {
  const event = await simulateNextBall(
    matchId,
    {
      force: true,
      random: () => 0.40,
    }
  );

  expect(event.ball.id).toBeTruthy();

  return {
    id: event.ball.id,
    seq: event.seq,
  };
}

async function getJob(ballId) {
  const result = await query(
    `
      SELECT *

      FROM ai_jobs

      WHERE ball_id = $1
        AND job_type = 'ball_commentary'
    `,
    [ballId]
  );

  return result.rows[0];
}

async function fixtureGenerator(ball) {
  return buildCommentaryOptions(ball)[0];
}

async function makeJobAvailable(ballId) {
  await query(
    `
      UPDATE ai_jobs

      SET available_at =
        clock_timestamp() - INTERVAL '1 second'

      WHERE ball_id = $1
    `,
    [ballId]
  );
}

describe('Database-backed commentary worker', () => {
  beforeAll(async () => {
    if (process.env.NODE_ENV !== 'test') {
      throw new Error(
        'Commentary tests require NODE_ENV=test'
      );
    }

    const result = await query(
      'SELECT current_database() AS name'
    );

    if (
      result.rows[0].name !==
      'krikbuzz_live_test'
    ) {
      throw new Error(
        'Unsafe commentary test database'
      );
    }

    databaseVerified = true;
  });

  beforeEach(async () => {
    matchId = `ai-${randomUUID()}`;

    await withTransaction(async (client) => {
      await client.query(
        `
          INSERT INTO matches (
            id,
            title,
            team_a_id,
            team_b_id,
            status,
            overs_limit
          )

          VALUES (
            $1,
            'Commentary integration test',
            'india',
            'australia',
            'live',
            20
          )
        `,
        [matchId]
      );

      const innings =
        await simulatorRepository.createInnings(
          client,
          {
            matchId,
            cycle: 1,
            inningsNumber: 1,
            battingTeamId: 'india',
            bowlingTeamId: 'australia',
          }
        );

      const battingOrder =
        await simulatorRepository.getTeamPlayerIds(
          client,
          'india'
        );

      const bowlers =
        await simulatorRepository.getTeamPlayerIds(
          client,
          'australia'
        );

      await simulatorRepository.createSimulationState(
        client,
        {
          inningsId: innings.id,
          battingOrder,
          bowlingOrder: bowlers.slice(0, 5),
        }
      );
    });
  });

  afterEach(async () => {
    if (!databaseVerified || !matchId) {
      return;
    }

    await withTransaction(async (client) => {
      await client.query(
        `
          DELETE FROM ai_jobs

          WHERE ball_id IN (
            SELECT id FROM balls
            WHERE match_id = $1
          )

          OR innings_id IN (
            SELECT id FROM innings
            WHERE match_id = $1
          )
        `,
        [matchId]
      );

      await client.query(
        `
          DELETE FROM balls
          WHERE match_id = $1
        `,
        [matchId]
      );

      await client.query(
        `
          DELETE FROM innings
          WHERE match_id = $1
        `,
        [matchId]
      );

      await client.query(
        `
          DELETE FROM matches
          WHERE id = $1
        `,
        [matchId]
      );
    });

    matchId = null;
  });

  afterAll(async () => {
    await closePool();
  });

  it('returns null for an empty batch queue', async () => {
    const generate = vi.fn(batchFixture);

    await expect(
      processNextCommentaryBatch({
        matchId,
        generate,
      })
    ).resolves.toBeNull();

    expect(generate).not.toHaveBeenCalled();
  });

  async function unavailableProvider() {
    const error = new Error(
      'Simulated provider quota exhaustion'
    );

    error.status = 503;

    throw error;
  }

  it('stores grounded commentary without contacting the provider', async () => {
    await addBall();

    const generate = vi.fn(batchFixture);

    const result = await processNextCommentaryBatch({
      matchId,
      useProvider: false,
      generate,
    });

    expect(generate).not.toHaveBeenCalled();

    expect(result.status).toBe('completed');

    expect(result.events[0].commentarySource)
      .toBe('match-data');
  });

  it('upgrades completed fallback commentary atomically', async () => {
    await addBall();
    await addBall();

    await processNextCommentaryBatch({
      matchId,
      useProvider: false,
    });

    const generate = vi.fn(batchFixture);

    const result = await processNextCommentaryEnrichment({
      matchId,
      generate,
    });

    expect(result.status).toBe('completed');

    expect(result.updatedCount).toBe(2);

    expect(generate).toHaveBeenCalledTimes(1);

    const history = await getMatchBalls(matchId, 0);

    for (const ball of history) {
      expect(ball.commentarySource).toBe('gemini');

      const job = await getJob(ball.id);

      expect(job.status).toBe('completed');
      expect(job.result).toBe(ball.commentary);
    }

    await expect(
      processNextCommentaryEnrichment({
        matchId,
        generate,
      })
    ).resolves.toBeNull();

    expect(generate).toHaveBeenCalledTimes(1);
  });

  it('preserves existing commentary during provider failure', async () => {
    await addBall();

    await processNextCommentaryBatch({
      matchId,
      useProvider: false,
    });

    const before = await getMatchBalls(matchId, 0);

    const result = await processNextCommentaryEnrichment({
      matchId,
      generate: unavailableProvider,
    });

    expect(result.status).toBe('unavailable');

    expect(result.updatedCount).toBe(0);

    expect(await getMatchBalls(matchId, 0))
      .toEqual(before);
  });

  it('rejects ungrounded enrichment without modifying stored facts', async () => {
    await addBall();

    await processNextCommentaryBatch({
      matchId,
      useProvider: false,
    });

    const before = await getMatchBalls(matchId, 0);

    await expect(
      processNextCommentaryEnrichment({
        matchId,

        generate: async balls => [{
          ballId: balls[0].id,
          seq: balls[0].seq,
          commentary: 'Invented score 999/0',
        }],
      })
    ).rejects.toThrow('Ungrounded compact commentary');

    expect(await getMatchBalls(matchId, 0))
      .toEqual(before);
  });

  it('does not replace already Gemini-selected commentary', async () => {
    await addBall();

    await processNextCommentaryBatch({
      matchId,
      generate: batchFixture,
    });

    const generate = vi.fn(batchFixture);

    await expect(
      processNextCommentaryEnrichment({
        matchId,
        generate,
      })
    ).resolves.toBeNull();

    expect(generate).not.toHaveBeenCalled();
  });

  it('prevents duplicate concurrent enrichment writes', async () => {
    await addBall();
    await addBall();

    await processNextCommentaryBatch({
      matchId,
      useProvider: false,
    });

    const results = await Promise.all([
      processNextCommentaryEnrichment({
        matchId,
        generate: batchFixture,
      }),

      processNextCommentaryEnrichment({
        matchId,
        generate: batchFixture,
      }),
    ]);

    const updated = results.reduce(
      (sum, result) =>
        sum + (result?.updatedCount ?? 0),
      0
    );

    expect(updated).toBe(2);

    const history = await getMatchBalls(matchId, 0);

    expect(
      history.every(ball =>
        ball.commentarySource === 'gemini'
      )
    ).toBe(true);
  });

  it('persists grounded single-ball fallback when Gemini is unavailable', async () => {
    const ball = await addBall();

    const result = await processNextCommentary({
      matchId,

      generate: unavailableProvider,
    });

    expect(result.status).toBe('completed');

    expect(result.event.ballId).toBe(ball.id);

    expect(result.event.commentarySource)
      .toBe('match-data');

    expect(result.event.commentary.length)
      .toBeGreaterThan(0);

    const job = await getJob(ball.id);

    expect(job.status).toBe('completed');

    const history = await getMatchBalls(
      matchId,
      0
    );

    expect(history[0].commentarySource)
      .toBe('match-data');

    expect(history[0].commentary)
      .toBe(result.event.commentary);
  });

  it('atomically stores source-labelled fallback commentary batches', async () => {
    const balls = [];

    for (let index = 0; index < 6; index++) {
      balls.push(await addBall());
    }

    const result = await processNextCommentaryBatch({
      matchId,

      generate: unavailableProvider,
    });

    expect(result.status).toBe('completed');

    expect(result.events).toHaveLength(6);

    expect(
      result.events.map((event) => event.seq)
    ).toEqual(
      balls.map((ball) => ball.seq)
    );

    const history = await getMatchBalls(
      matchId,
      0
    );

    for (const event of result.events) {
      expect(event.commentarySource)
        .toBe('match-data');

      const persisted = history.find(
        (ball) => ball.id === event.ballId
      );

      expect(persisted.commentarySource)
        .toBe('match-data');

      expect(persisted.commentary)
        .toBe(event.commentary);

      const job = await getJob(event.ballId);

      expect(job.status).toBe('completed');
    }

    await expect(
      processNextCommentaryBatch({
        matchId,
        generate: unavailableProvider,
      })
    ).resolves.toBeNull();
  });

  it('stores three grounded innings highlights during provider failure', async () => {
    await finishFirstInnings();

    const result = await processNextInningsSummary({
      matchId,

      generate: unavailableProvider,
    });

    expect(result.status).toBe('completed');

    expect(result.summary.source)
      .toBe('match-data');

    expect(result.summary.highlights)
      .toHaveLength(3);

    expect(result.summary.highlights[0].key)
      .toBe('score');

    expect(result.summary.highlights[0].text)
      .toContain('6/0');

    expect(
      new Set(
        result.summary.highlights.map(
          (highlight) => highlight.key
        )
      ).size
    ).toBe(3);

    const { default: request } =
      await import('supertest');

    const { default: app } =
      await import('../../src/app.js');

    const response = await request(app)
      .get(`/api/matches/${matchId}/innings-summaries`);

    expect(response.status).toBe(200);

    expect(response.body.summaries[0])
      .toMatchObject({
        status: 'completed',

        source: 'match-data',

        highlights: result.summary.highlights,
      });
  });

  it('atomically processes 24 commentary jobs', async () => {
    const balls = [];

    for (let index = 0; index < 24; index++) {
      balls.push(await addBall());
    }

    const generate = vi.fn(batchFixture);

    const result =
      await processNextCommentaryBatch({
        matchId,
        generate,
      });

    expect(result.status).toBe('completed');

    expect(result.events).toHaveLength(24);

    expect(generate)
      .toHaveBeenCalledTimes(1);

    expect(
      result.events.map((event) => event.seq)
    ).toEqual(
      balls.map((ball) => ball.seq)
    );

    const history = await getMatchBalls(
      matchId,
      0
    );

    for (const event of result.events) {
      const job = await getJob(event.ballId);

      expect(job.status).toBe('completed');

      expect(job.attempts).toBe(1);

      expect(job.result)
        .toBe(event.commentary);

      expect(
        history.find(
          (ball) => ball.id === event.ballId
        ).commentary
      ).toBe(event.commentary);
    }

    await expect(
      processNextCommentaryBatch({
        matchId,
        generate,
      })
    ).resolves.toBeNull();
  });

  it('prevents overlapping concurrent batch claims', async () => {
    for (let index = 0; index < 6; index++) {
      await addBall();
    }

    const batches = await Promise.all([
      claimCommentaryJobs(matchId, 3),

      claimCommentaryJobs(matchId, 3),
    ]);

    expect(batches[0]).toHaveLength(3);

    expect(batches[1]).toHaveLength(3);

    const jobs = batches.flat();

    expect(
      new Set(jobs.map((job) => job.id)).size
    ).toBe(6);
  });

  it('retries failed commentary batches safely', async () => {
    const first = await addBall();

    const second = await addBall();

    const result =
      await processNextCommentaryBatch({
        matchId,

        generate: async () => {
          throw new Error('Provider failure');
        },
      });

    expect(result.status).toBe('pending');

    expect(result.events).toEqual([]);

    for (const ball of [first, second]) {
      const job = await getJob(ball.id);

      expect(job.status).toBe('pending');

      expect(job.attempts).toBe(1);

      expect(job.result).toBeNull();

      await makeJobAvailable(ball.id);
    }

    const recovered =
      await processNextCommentaryBatch({
        matchId,
        generate: batchFixture,
      });

    expect(recovered.status).toBe('completed');

    expect(recovered.events).toHaveLength(2);

    expect(
      (await getJob(first.id)).attempts
    ).toBe(2);
  });

  it('rejects hallucinated commentary before persistence', async () => {
    const ball = await addBall();

    const result =
      await processNextCommentaryBatch({
        matchId,

        generate: async (balls) =>
          balls.map((entry) => ({
            ballId: entry.id,

            seq: entry.seq,

            commentary: 'Invented score 999/0',
          })),
      });

    expect(result.status).toBe('pending');

    expect(result.events).toEqual([]);

    expect(
      (await getJob(ball.id)).result
    ).toBeNull();

    const history = await getMatchBalls(
      matchId,
      0
    );

    expect(history[0].commentary).toBeNull();
  });

  it('prevents stale batch completion from overwriting recovered jobs', async () => {
    const ball = await addBall();

    const [stale] =
      await claimCommentaryJobs(matchId, 1);

    await query(
      `
        UPDATE ai_jobs

        SET locked_at =
          clock_timestamp() - INTERVAL '61 seconds'

        WHERE id = $1
      `,
      [stale.id]
    );

    const [recovered] =
      await claimCommentaryJobs(matchId, 1);

    expect(recovered.attempts).toBe(2);

    const completed =
      await completeCommentaryBatch([
        {
          job: recovered,

          commentary: 'Recovered result',
        },
      ]);

    expect(completed).toHaveLength(1);

    const staleCompletion =
      await completeCommentaryBatch([
        {
          job: stale,

          commentary: 'Stale result',
        },
      ]);

    expect(staleCompletion).toEqual([]);

    expect(
      (await getJob(ball.id)).result
    ).toBe('Recovered result');
  });

  it('automatically queues a completed innings summary and exposes it through the API', async () => {
    const inningsId = await finishFirstInnings();

    const facts = await getInningsFacts(
      inningsId
    );

    expect(facts.runs).toBe(6);

    expect(facts.wickets).toBe(0);

    expect(facts.legalBalls).toBe(6);

    expect(facts.extras).toBe(0);

    expect(facts.bestOver).toBe(1);

    expect(facts.bestOverRuns).toBe(6);

    expect(facts.topScorers.length)
      .toBe(2);

    expect(facts.topScorerRuns)
      .toBe(3);

    const { default: request } =
      await import('supertest');

    const { default: app } =
      await import('../../src/app.js');

    const endpoint =
      `/api/matches/${matchId}/innings-summaries`;

    const pending = await request(app)
      .get(endpoint);

    expect(pending.status).toBe(200);

    expect(pending.body.summaries[0].status)
      .toBe('pending');

    const result =
      await processNextInningsSummary({
        matchId,

        generate: summaryFixture,
      });

    expect(result.status).toBe('completed');

    expect(result.summary.highlights)
      .toHaveLength(3);

    const completed = await request(app)
      .get(endpoint);

    expect(completed.status).toBe(200);

    expect(completed.body.summaries[0].status)
      .toBe('completed');

    expect(
      completed.body.summaries[0].highlights
    ).toEqual(result.summary.highlights);
  });

  it('does not summarize an active innings', async () => {
    const result = await query(
      `
        SELECT id

        FROM innings

        WHERE match_id = $1
          AND status = 'active'
      `,
      [matchId]
    );

    await expect(
      getInningsFacts(result.rows[0].id)
    ).resolves.toBeNull();

    const generate = vi.fn(summaryFixture);

    await expect(
      processNextInningsSummary({
        matchId,
        generate,
      })
    ).resolves.toBeNull();

    expect(generate).not.toHaveBeenCalled();
  });

  it('prevents duplicate concurrent summary claims', async () => {
    await finishFirstInnings();

    const jobs = await Promise.all([
      claimInningsSummaryJob(matchId),

      claimInningsSummaryJob(matchId),

      claimInningsSummaryJob(matchId),
    ]);

    expect(
      jobs.filter(Boolean)
    ).toHaveLength(1);
  });

  it('retries failed innings summary generation', async () => {
    const inningsId = await finishFirstInnings();

    const first =
      await processNextInningsSummary({
        matchId,

        generate: async () => {
          throw new Error('Provider failure');
        },
      });

    expect(first.status).toBe('pending');

    await query(
      `
        UPDATE ai_jobs

        SET available_at =
          clock_timestamp() - INTERVAL '1 second'

        WHERE innings_id = $1

          AND job_type = 'innings_summary'
      `,
      [inningsId]
    );

    const recovered =
      await processNextInningsSummary({
        matchId,

        generate: summaryFixture,
      });

    expect(recovered.status).toBe('completed');

    expect(recovered.summary.highlights)
      .toHaveLength(3);
  });

  it('prevents stale summary jobs from overwriting completed results', async () => {
    const inningsId = await finishFirstInnings();

    const stale =
      await claimInningsSummaryJob(matchId);

    await query(
      `
        UPDATE ai_jobs

        SET locked_at =
          clock_timestamp() - INTERVAL '61 seconds'

        WHERE id = $1
      `,
      [stale.id]
    );

    const recovered =
      await claimInningsSummaryJob(matchId);

    expect(recovered.attempts).toBe(2);

    const facts = await getInningsFacts(
      inningsId
    );

    const summary = await summaryFixture(facts);

    await expect(
      completeInningsSummaryJob(
        recovered,
        summary
      )
    ).resolves.toBe(true);

    await expect(
      completeInningsSummaryJob(
        stale,
        summary
      )
    ).resolves.toBe(false);
  });

  it('returns 404 for unknown match summaries', async () => {
    const { default: request } =
      await import('supertest');

    const { default: app } =
      await import('../../src/app.js');

    const response = await request(app)
      .get('/api/matches/missing-summary-match/innings-summaries');

    expect(response.status).toBe(404);
  });

  it('returns null when no commentary job exists', async () => {
    await expect(
      processNextCommentary({
        matchId,
        generate: fixtureGenerator,
      })
    ).resolves.toBeNull();
  });

  it('processes a simulator-generated commentary job', async () => {
    const ball = await addBall();

    const pending = await getJob(ball.id);

    expect(pending.status).toBe('pending');

    const result =
      await processNextCommentary({
        matchId,
        generate: fixtureGenerator,
      });

    expect(result.status).toBe('completed');

    expect(result.event).toMatchObject({
      type: 'commentary',
      matchId,
      ballId: ball.id,
      seq: ball.seq,
    });

    const job = await getJob(ball.id);

    expect(job.status).toBe('completed');
    expect(job.attempts).toBe(1);
    expect(job.locked_at).toBeNull();
    expect(job.completed_at).toBeTruthy();

    expect(job.result).toBe(
      result.event.commentary
    );

    const history = await getMatchBalls(
      matchId,
      0
    );

    expect(history[0].commentary)
      .toBe(result.event.commentary);
  });

  it('prevents concurrent workers from claiming one job twice', async () => {
    await addBall();

    const claims = await Promise.all([
      claimCommentaryJob(matchId),
      claimCommentaryJob(matchId),
      claimCommentaryJob(matchId),
    ]);

    expect(
      claims.filter(Boolean)
    ).toHaveLength(1);
  });

  it('does not process an already completed job again', async () => {
    await addBall();

    const generate = vi.fn(
      fixtureGenerator
    );

    const first = await processNextCommentary({
      matchId,
      generate,
    });

    const second = await processNextCommentary({
      matchId,
      generate,
    });

    expect(first.status).toBe('completed');

    expect(second).toBeNull();

    expect(generate)
      .toHaveBeenCalledTimes(1);
  });

  it('schedules retry after provider failure', async () => {
    const ball = await addBall();

    const generate = vi.fn(async () => {
      throw new Error('Provider unavailable');
    });

    const result =
      await processNextCommentary({
        matchId,
        generate,
      });

    expect(result.status).toBe('pending');

    const job = await getJob(ball.id);

    expect(job.status).toBe('pending');
    expect(job.attempts).toBe(1);
    expect(job.locked_at).toBeNull();
    expect(job.last_error).toBeTruthy();

    expect(
      new Date(job.available_at).getTime()
    ).toBeGreaterThan(Date.now());

    await expect(
      processNextCommentary({
        matchId,
        generate,
      })
    ).resolves.toBeNull();

    expect(generate)
      .toHaveBeenCalledTimes(1);
  });

  it('fails permanently after three attempts', async () => {
    const ball = await addBall();

    const generate = vi.fn(async () => {
      throw new Error('Provider unavailable');
    });

    for (let attempt = 1; attempt <= 3; attempt++) {
      await makeJobAvailable(ball.id);

      const result =
        await processNextCommentary({
          matchId,
          generate,
        });

      expect(result.status).toBe(
        attempt === 3
          ? 'failed'
          : 'pending'
      );
    }

    const job = await getJob(ball.id);

    expect(job.status).toBe('failed');
    expect(job.attempts).toBe(3);
    expect(job.completed_at).toBeTruthy();

    expect(generate)
      .toHaveBeenCalledTimes(3);

    const history = await getMatchBalls(
      matchId,
      0
    );

    expect(history[0].commentary).toBeNull();

    await expect(
      claimCommentaryJob(matchId)
    ).resolves.toBeNull();
  });

  it('recovers stale jobs and prevents stale worker overwrites', async () => {
    const ball = await addBall();

    const stale = await claimCommentaryJob(
      matchId
    );

    expect(stale.attempts).toBe(1);

    await query(
      `
        UPDATE ai_jobs

        SET locked_at =
          clock_timestamp() - INTERVAL '61 seconds'

        WHERE id = $1
      `,
      [stale.id]
    );

    const recovered =
      await claimCommentaryJob(matchId);

    expect(recovered.id).toBe(stale.id);
    expect(recovered.attempts).toBe(2);

    await expect(
      completeCommentaryJob(
        stale,
        'Stale worker result'
      )
    ).resolves.toBe(false);

    await expect(
      failCommentaryJob(stale)
    ).resolves.toBeNull();

    await expect(
      completeCommentaryJob(
        recovered,
        'Recovered worker result'
      )
    ).resolves.toBe(true);

    const job = await getJob(ball.id);

    expect(job.status).toBe('completed');

    expect(job.result).toBe(
      'Recovered worker result'
    );
  });

  it('marks an exhausted stale job as failed', async () => {
    const ball = await addBall();

    const job =
      await claimCommentaryJob(matchId);

    await query(
      `
        UPDATE ai_jobs

        SET
          attempts = 3,

          locked_at =
            clock_timestamp() - INTERVAL '61 seconds'

        WHERE id = $1
      `,
      [job.id]
    );

    await expect(
      claimCommentaryJob(matchId)
    ).resolves.toBeNull();

    const exhausted = await getJob(ball.id);

    expect(exhausted.status).toBe('failed');
    expect(exhausted.attempts).toBe(3);
  });

  it('does not claim jobs belonging to a different match', async () => {
    await addBall();

    const result = await claimCommentaryJob(
      `unused-${randomUUID()}`
    );

    expect(result).toBeNull();

    const actual =
      await claimCommentaryJob(matchId);

    expect(actual).not.toBeNull();
  });

  it('continues simulation while AI generation is waiting', async () => {
    const first = await addBall();

    let release;
    let notifyEntered;

    const entered = new Promise((resolve) => {
      notifyEntered = resolve;
    });

    const gate = new Promise((resolve) => {
      release = resolve;
    });

    const generate = async (ball) => {
      notifyEntered();

      await gate;

      return fixtureGenerator(ball);
    };

    const processing = processNextCommentary({
      matchId,
      generate,
    });

    try {
      await entered;

      const second = await addBall();

      expect(second.seq).toBe(
        first.seq + 1
      );

      const firstJob = await getJob(first.id);

      expect(firstJob.status)
        .toBe('processing');
    } finally {
      release();
    }

    const completed = await processing;

    expect(completed.status).toBe('completed');
  }, 15000);

  it.each(['gemini', 'match-data'])(
    'broadcasts %s commentary without advancing the ball sequence',
    async (source) => {
    const { createServer } =
      await import('node:http');

    const { once } =
      await import('node:events');

    const { WebSocket } =
      await import('ws');

    const { default: app } =
      await import('../../src/app.js');

    const { attachWebSocketHub } =
      await import(
        '../../src/websocket/websocket.hub.js'
      );

    const { publishCommentary } =
      await import(
        '../../src/ai/commentary.events.js'
      );

    const { getMatch } =
      await import(
        '../../src/services/match.service.js'
      );

    const server = createServer(app);

    const hub = attachWebSocketHub(server);

    const sockets = [];

    function sleep(ms) {
      return new Promise((resolve) => {
        setTimeout(resolve, ms);
      });
    }

    async function waitUntil(condition) {
      const deadline = Date.now() + 5000;

      while (Date.now() < deadline) {
        if (condition()) return;

        await sleep(10);
      }

      throw new Error(
        'Timed out waiting for commentary event'
      );
    }

    try {
      const ball = await addBall();

      await new Promise((resolve) => {
        server.listen(
          0,
          '127.0.0.1',
          resolve
        );
      });

      const base =
        `ws://127.0.0.1:${server.address().port}`;

      async function connect(selectedMatch, since) {
        const socket = new WebSocket(
          `${base}/ws?matchId=${selectedMatch}&since=${since}`
        );

        sockets.push(socket);

        socket.on('error', () => {});

        const messages = [];

        socket.on('message', (data) => {
          messages.push(
            JSON.parse(data.toString())
          );
        });

        await once(socket, 'open');

        return messages;
      }

      const messages = await connect(
        matchId,
        ball.seq
      );

      const demo = await getMatch('demo');

      const otherMessages = await connect(
        'demo',
        demo.lastSeq
      );

      await waitUntil(
        () => hub.getStats().clients === 2
      );

      const result =
        await processNextCommentary({
          matchId,

          generate: source === 'gemini'
            ? fixtureGenerator
            : unavailableProvider,
        });

      expect(result.status).toBe('completed');

      expect(result.event.commentarySource)
        .toBe(source);

      publishCommentary(result.event);

      await waitUntil(
        () => messages.some(
          (event) =>
            event.type === 'commentary'
        )
      );

      expect(
        messages.filter(
          (event) =>
            event.type === 'commentary'
        )
      ).toEqual([result.event]);

      const nextBall = await addBall();

      await waitUntil(
        () => messages.some(
          (event) =>
            event.type === 'ball' &&
            event.seq === nextBall.seq
        )
      );

      expect(nextBall.seq)
        .toBe(ball.seq + 1);

      expect(
        messages
          .filter(
            (event) => event.type === 'ball'
          )
          .map(
            (event) => event.seq
          )
      ).toEqual([nextBall.seq]);

      await sleep(300);

      expect(
        otherMessages.filter(
          (event) =>
            event.type === 'commentary'
        )
      ).toHaveLength(0);

      const history = await getMatchBalls(
        matchId,
        0
      );

      expect(history[0].commentary)
        .toBe(result.event.commentary);
    } finally {
      for (const socket of sockets) {
        socket.terminate();
      }

      await hub.close();

      if (server.listening) {
        await new Promise((resolve) => {
          server.close(resolve);
        });
      }
    }
  }, 15000);

  it('returns bounded history containing persisted commentary', async () => {
    const { default: request } =
      await import('supertest');

    const { default: app } =
      await import('../../src/app.js');

    const first = await addBall();

    await addBall();

    const result =
      await processNextCommentary({
        matchId,
        generate: fixtureGenerator,
      });

    expect(result.status).toBe('completed');

    expect(result.event.ballId).toBe(first.id);

    const response = await request(app)
      .get(
        `/api/matches/${matchId}/balls?since=0&limit=1`
      );

    expect(response.status).toBe(200);

    expect(response.body.balls)
      .toHaveLength(1);

    expect(response.body.balls[0])
      .toMatchObject({
        id: first.id,
        seq: first.seq,
        commentary: result.event.commentary,
      });

    const legacy = await request(app)
      .get(
        `/api/matches/${matchId}/balls?since=0`
      );

    expect(legacy.status).toBe(200);

    expect(legacy.body.balls)
      .toHaveLength(2);
  });

  it.each([
    '0',
    '-1',
    '1.5',
    '1001',
    'abc',
    '',
    '1&limit=2',
  ])(
    'rejects invalid history limit: %s',
    async (limit) => {
      const { default: request } =
        await import('supertest');

      const { default: app } =
        await import('../../src/app.js');

      const response = await request(app)
        .get(
          `/api/matches/${matchId}/balls?since=0&limit=${limit}`
        );

      expect(response.status).toBe(400);
    }
  );

});
