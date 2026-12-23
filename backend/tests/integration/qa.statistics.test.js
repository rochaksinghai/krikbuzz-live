import {
  describe,
  it,
  expect,
  afterAll,
} from 'vitest';

import { randomUUID } from 'node:crypto';

import request from 'supertest';

import app from '../../src/app.js';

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

import {
  getMatchBalls,
} from '../../src/services/match.service.js';

describe('Database-grounded player statistics', () => {
  afterAll(async () => {
    await closePool();
  });

  it('calculates top scorers across innings and resets between cycles', async () => {
    const database = await query(
      'SELECT current_database() AS name'
    );

    expect(process.env.NODE_ENV).toBe('test');

    expect(database.rows[0].name)
      .toBe('krikbuzz_live_test');

    const matchId = `qa-${randomUUID()}`;

    async function ask() {
      const response = await request(app)
        .post(`/api/matches/${matchId}/ask`)
        .send({
          question: 'Who is the top scorer?',
        });

      expect(response.status).toBe(200);

      return response.body;
    }

    async function deliver(value) {
      return simulateNextBall(matchId, {
        force: true,
        random: () => value,
      });
    }

    try {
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
              'Q&A statistics integration test',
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

        const battingOrder =
          await repository.getTeamPlayerIds(
            client, 'india'
          );

        const bowlers =
          await repository.getTeamPlayerIds(
            client, 'australia'
          );

        await repository.createSimulationState(
          client,
          {
            inningsId: innings.id,
            battingOrder,
            bowlingOrder: bowlers.slice(0, 5),
          }
        );
      });

      const empty = await ask();

      expect(empty.supported).toBe(false);

      // Two different batters score one run each.
      await deliver(0.40);
      await deliver(0.40);

      const firstTwo = await getMatchBalls(
        matchId, 0
      );

      expect(firstTwo[0].batterId)
        .not.toBe(firstTwo[1].batterId);

      const tied = await ask();

      expect(tied.supported).toBe(true);
      expect(tied.answer).toContain('1 runs each');
      expect(tied.answer)
        .toContain(firstTwo[0].batterName);
      expect(tied.answer)
        .toContain(firstTwo[1].batterName);

      // A wide must not count as a batter run.
      await deliver(0.97);

      expect((await ask()).answer)
        .toBe(tied.answer);

      // First batter now scores four more runs.
      await deliver(0.80);

      const leading = await ask();

      expect(leading.answer)
        .toBe(
          `${firstTwo[0].batterName} is the top scorer with 5 runs in the current match cycle.`
        );

      // Complete the first innings.
      await deliver(0.10);
      await deliver(0.10);
      await deliver(0.10);

      // Australian batter scores six.
      const secondInningsBall =
        await deliver(0.87);

      const secondInningsHistory =
        await getMatchBalls(
          matchId,
          secondInningsBall.seq - 1,
          1
        );

      const secondInningsLeader =
        await ask();

      expect(secondInningsLeader.answer)
        .toBe(
          `${secondInningsHistory[0].batterName} is the top scorer with 6 runs in the current match cycle.`
        );

      // Another six completes the chase.
      await deliver(0.87);

      const newCycle = await ask();

      expect(newCycle.cycle).toBe(2);
      expect(newCycle.supported).toBe(false);
    } finally {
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
          'DELETE FROM balls WHERE match_id = $1',
          [matchId]
        );

        await client.query(
          'DELETE FROM innings WHERE match_id = $1',
          [matchId]
        );

        await client.query(
          'DELETE FROM matches WHERE id = $1',
          [matchId]
        );
      });
    }
  });
});
