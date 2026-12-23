import {
  describe,
  it,
  expect,
  beforeAll,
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

import * as repository
  from '../../src/simulator/simulator.repository.js';

describe('Database-backed cricket simulator', () => {
  const matchId =
    `test-${randomUUID()}`;

  let databaseVerified = false;

  let initialInningsId;

  beforeAll(async () => {
    const database = await query(
      'SELECT current_database() AS name'
    );

    if (
      database.rows[0].name !==
      'krikbuzz_live_test'
    ) {
      throw new Error(
        'Unsafe simulator test database'
      );
    }

    databaseVerified = true;

    await withTransaction(
      async (client) => {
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
              'Simulator integration test',
              'india',
              'australia',
              'live',
              1
            )
          `,
          [matchId]
        );

        const innings =
          await repository.createInnings(
            client,
            {
              matchId,
              cycle: 1,
              inningsNumber: 1,
              battingTeamId: 'india',
              bowlingTeamId: 'australia',
            }
          );

        initialInningsId = innings.id;

        const battingOrder =
          await repository.getTeamPlayerIds(
            client,
            'india'
          );

        const bowlingPlayers =
          await repository.getTeamPlayerIds(
            client,
            'australia'
          );

        await repository.createSimulationState(
          client,
          {
            inningsId: innings.id,
            battingOrder,
            bowlingOrder:
              bowlingPlayers.slice(0, 5),
          }
        );
      }
    );
  });

  afterAll(async () => {
    try {
      if (databaseVerified) {
        await withTransaction(
          async (client) => {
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
                DELETE FROM innings_simulation_state
                WHERE innings_id IN (
                  SELECT id FROM innings
                  WHERE match_id = $1
                )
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
          }
        );
      }
    } finally {
      await closePool();
    }
  });

  it('persists a ball and updates the scoreboard', async () => {
    const event = await simulateNextBall(
      matchId,
      {
        force: true,
        random: () => 0.40,
      }
    );

    expect(event.type).toBe('ball');
    expect(event.seq).toBe(1);
    expect(event.scoreboard.runs).toBe(1);
    expect(event.scoreboard.legalBalls).toBe(1);

    const stored = await query(
      `
        SELECT
          seq,
          total_runs,
          score_runs
        FROM balls
        WHERE match_id = $1
      `,
      [matchId]
    );

    expect(stored.rows).toHaveLength(1);

    expect(stored.rows[0]).toEqual({
      seq: 1,
      total_runs: 1,
      score_runs: 1,
    });
  });

  it('creates a durable AI commentary job', async () => {
    const result = await query(
      `
        SELECT
          j.job_type,
          j.status
        FROM ai_jobs j
        JOIN balls b ON b.id = j.ball_id
        WHERE b.match_id = $1
          AND b.seq = 1
      `,
      [matchId]
    );

    expect(result.rows).toEqual([
      {
        job_type: 'ball_commentary',
        status: 'pending',
      },
    ]);
  });

  it('skips a scheduled delivery that is not due', async () => {
    await query(
      `
        UPDATE matches
        SET next_ball_at =
          NOW() + INTERVAL '1 minute'
        WHERE id = $1
      `,
      [matchId]
    );

    const event = await simulateNextBall(
      matchId
    );

    expect(event).toBeNull();
  });

  it('persists a no-ball and activates a free hit', async () => {
    const event = await simulateNextBall(
      matchId,
      {
        force: true,
        random: () => 0.985,
      }
    );

    expect(event.seq).toBe(2);
    expect(event.ball.isLegal).toBe(false);
    expect(event.scoreboard.runs).toBe(2);
    expect(event.scoreboard.legalBalls).toBe(1);

    const state = await query(
      `
        SELECT free_hit
        FROM innings_simulation_state
        WHERE innings_id = $1
      `,
      [initialInningsId]
    );

    expect(state.rows[0].free_hit).toBe(true);
  });

  it('preserves the free hit across a wide', async () => {
    const event = await simulateNextBall(
      matchId,
      {
        force: true,
        random: () => 0.96,
      }
    );

    expect(event.seq).toBe(3);
    expect(event.ball.freeHit).toBe(true);
    expect(event.ball.isLegal).toBe(false);

    const state = await query(
      `
        SELECT free_hit
        FROM innings_simulation_state
        WHERE innings_id = $1
      `,
      [initialInningsId]
    );

    expect(state.rows[0].free_hit).toBe(true);
  });

  it('prevents an ordinary wicket on a free hit', async () => {
    const event = await simulateNextBall(
      matchId,
      {
        force: true,
        random: () => 0.92,
      }
    );

    expect(event.seq).toBe(4);
    expect(event.ball.freeHit).toBe(true);
    expect(event.ball.isWicket).toBe(false);
    expect(event.scoreboard.wickets).toBe(0);

    const state = await query(
      `
        SELECT free_hit
        FROM innings_simulation_state
        WHERE innings_id = $1
      `,
      [initialInningsId]
    );

    expect(state.rows[0].free_hit).toBe(false);
  });

  it('serializes concurrent simulation requests', async () => {
    const events = await Promise.all(
      Array.from(
        { length: 3 },
        () => simulateNextBall(
          matchId,
          {
            force: true,
            random: () => 0.10,
          }
        )
      )
    );

    const sequences = events
      .map((event) => event.seq)
      .sort((a, b) => a - b);

    expect(sequences).toEqual([5, 6, 7]);

    const result = await query(
      `
        SELECT
          COUNT(*)::integer AS total,
          COUNT(DISTINCT seq)::integer
            AS unique_sequences
        FROM balls
        WHERE match_id = $1
      `,
      [matchId]
    );

    expect(result.rows[0]).toEqual({
      total: 7,
      unique_sequences: 7,
    });
  });

  it('transitions to the second innings', async () => {
    const event = await simulateNextBall(
      matchId,
      {
        force: true,
        random: () => 0.10,
      }
    );

    expect(event.seq).toBe(8);
    expect(event.inningsCompleted).toBe(true);

    expect(event.transition.type)
      .toBe('innings_transition');

    expect(event.transition.targetRuns)
      .toBe(4);

    const result = await query(
      `
        SELECT
          current_cycle,
          current_innings,
          last_seq
        FROM matches
        WHERE id = $1
      `,
      [matchId]
    );

    expect(result.rows[0]).toEqual({
      current_cycle: 1,
      current_innings: 2,
      last_seq: 8,
    });
  });

  it('creates an innings summary job', async () => {
    const result = await query(
      `
        SELECT job_type, status
        FROM ai_jobs
        WHERE innings_id = $1
      `,
      [initialInningsId]
    );

    expect(result.rows).toEqual([
      {
        job_type: 'innings_summary',
        status: 'pending',
      },
    ]);
  });

  it('starts a new cycle after a successful chase', async () => {
    const event = await simulateNextBall(
      matchId,
      {
        force: true,
        random: () => 0.80,
      }
    );

    expect(event.seq).toBe(9);
    expect(event.inningsCompleted).toBe(true);

    expect(event.transition.type)
      .toBe('cycle_transition');

    expect(event.transition.cycle).toBe(2);

    expect(
      event.transition.result.winnerTeamId
    ).toBe('australia');

    expect(
      event.transition.result.margin
    ).toBe(10);
  });

  it('keeps sequence numbers increasing across cycles', async () => {
    const event = await simulateNextBall(
      matchId,
      {
        force: true,
        random: () => 0.10,
      }
    );

    expect(event.seq).toBe(10);
    expect(event.cycle).toBe(2);
    expect(event.innings).toBe(1);
    expect(event.scoreboard.legalBalls).toBe(1);
  });

  it('allows only one due scheduled delivery concurrently', async () => {
    await query(
      `
        UPDATE matches
        SET next_ball_at =
          NOW() - INTERVAL '1 second'
        WHERE id = $1
      `,
      [matchId]
    );

    const events = await Promise.all(
      Array.from(
        { length: 3 },
        () => simulateNextBall(
          matchId,
          {
            random: () => 0.10,
          }
        )
      )
    );

    const committedEvents =
      events.filter(Boolean);

    expect(committedEvents).toHaveLength(1);

    expect(committedEvents[0].seq).toBe(11);
  });

  it('rejects an unknown match', async () => {
    await expect(
      simulateNextBall(
        'nonexistent-test-match',
        { force: true }
      )
    ).rejects.toMatchObject({
      status: 404,
    });
  });

  it('does not advance the sequence on invalid outcomes', async () => {
    await expect(
      simulateNextBall(
        matchId,
        {
          force: true,
          random: () => NaN,
        }
      )
    ).rejects.toThrow();

    const result = await query(
      `
        SELECT last_seq
        FROM matches
        WHERE id = $1
      `,
      [matchId]
    );

    expect(result.rows[0].last_seq).toBe(11);
  });
});