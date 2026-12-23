import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
} from 'vitest';

import request from 'supertest';

import {
  randomUUID,
} from 'node:crypto';

import app from '../../src/app.js';

import {
  query,
  withTransaction,
  closePool,
} from '../../src/db/pool.js';

import {
  hashPassword,
} from '../../src/utils/password.js';

import {
  generateToken,
} from '../../src/utils/token.js';

import * as repository
  from '../../src/simulator/simulator.repository.js';

describe('Match API contract', () => {
  const testId = randomUUID();

  const matchId = `api-${testId}`;

  let databaseVerified = false;

  let fanToken;

  let adminToken;

  beforeAll(async () => {
    const database = await query(
      'SELECT current_database() AS name'
    );

    if (
      database.rows[0].name !==
      'krikbuzz_live_test'
    ) {
      throw new Error(
        'Unsafe match API test database'
      );
    }

    databaseVerified = true;

    const passwordHash =
      await hashPassword(
        'ContractTest@123'
      );

    await withTransaction(
      async (client) => {
        const users = await client.query(
          `
            INSERT INTO users (
              name,
              email,
              password_hash,
              role
            )
            VALUES
              ($1, $2, $3, 'fan'),
              ($4, $5, $3, 'admin')
            RETURNING id, role
          `,
          [
            'API Test Fan',
            `fan-${testId}@example.test`,
            passwordHash,
            'API Test Admin',
            `admin-${testId}@example.test`,
          ]
        );

        fanToken = generateToken(
          users.rows.find(
            (user) => user.role === 'fan'
          )
        );

        adminToken = generateToken(
          users.rows.find(
            (user) => user.role === 'admin'
          )
        );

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
              'API contract test',
              'india',
              'australia',
              'live',
              20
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
            client,
            'india'
          );

        const bowlers =
          await repository.getTeamPlayerIds(
            client,
            'australia'
          );

        await repository.createSimulationState(
          client,
          {
            inningsId: innings.id,
            battingOrder,
            bowlingOrder: bowlers.slice(0, 5),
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

            await client.query(
              `
                DELETE FROM users
                WHERE email LIKE $1
              `,
              [`%${testId}@example.test`]
            );
          }
        );
      }
    } finally {
      await closePool();
    }
  });

  it('lists matches including the live demo', async () => {
    const response = await request(app)
      .get('/api/matches')
      .expect(200);

    expect(
      response.body.matches
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'demo',
          status: 'live',
          simulated: true,
        }),
      ])
    );
  });

  it('returns match details and scoreboard', async () => {
    const response = await request(app)
      .get(`/api/matches/${matchId}`)
      .expect(200);

    expect(response.body.match.id)
      .toBe(matchId);

    expect(
      response.body.match.activeInnings.scoreboard
    ).toMatchObject({
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      overs: '0.0',
    });
  });

  it('returns 404 for unknown matches', async () => {
    await request(app)
      .get('/api/matches/unknown-test-match')
      .expect(404);
  });

  it('returns an empty ball history initially', async () => {
    const response = await request(app)
      .get(`/api/matches/${matchId}/balls`)
      .expect(200);

    expect(response.body).toEqual({
      balls: [],
    });
  });

  it('rejects negative sequence cursors', async () => {
    await request(app)
      .get(
        `/api/matches/${matchId}/balls?since=-1`
      )
      .expect(400);
  });

  it('rejects nonnumeric sequence cursors', async () => {
    await request(app)
      .get(
        `/api/matches/${matchId}/balls?since=abc`
      )
      .expect(400);
  });

  it('rejects fractional sequence cursors', async () => {
    await request(app)
      .get(
        `/api/matches/${matchId}/balls?since=1.5`
      )
      .expect(400);
  });

  it('rejects unauthenticated simulation requests', async () => {
    await request(app)
      .post(`/api/matches/${matchId}/simulate`)
      .expect(401);
  });

  it('rejects invalid admin tokens', async () => {
    await request(app)
      .post(`/api/matches/${matchId}/simulate`)
      .set('Authorization', 'Bearer invalid')
      .expect(401);
  });

  it('rejects simulation requests from fans', async () => {
    await request(app)
      .post(`/api/matches/${matchId}/simulate`)
      .set(
        'Authorization',
        `Bearer ${fanToken}`
      )
      .expect(403);
  });

  it('allows admins to simulate a ball', async () => {
    const response = await request(app)
      .post(`/api/matches/${matchId}/simulate`)
      .set(
        'Authorization',
        `Bearer ${adminToken}`
      )
      .expect(200);

    expect(response.body).toMatchObject({
      type: 'ball',
      matchId,
      seq: 1,
    });
  });

  it('returns persisted balls in sequence order', async () => {
    await request(app)
      .post(`/api/matches/${matchId}/simulate`)
      .set(
        'Authorization',
        `Bearer ${adminToken}`
      )
      .expect(200);

    const response = await request(app)
      .get(
        `/api/matches/${matchId}/balls?since=0`
      )
      .expect(200);

    expect(
      response.body.balls.map(
        (ball) => ball.seq
      )
    ).toEqual([1, 2]);
  });

  it('returns only balls after the requested sequence', async () => {
    const response = await request(app)
      .get(
        `/api/matches/${matchId}/balls?since=1`
      )
      .expect(200);

    expect(
      response.body.balls.map(
        (ball) => ball.seq
      )
    ).toEqual([2]);
  });

  it('returns no balls after the latest sequence', async () => {
    const response = await request(app)
      .get(
        `/api/matches/${matchId}/balls?since=2`
      )
      .expect(200);

    expect(response.body).toEqual({
      balls: [],
    });
  });

  it('returns 404 for an unknown match history', async () => {
    await request(app)
      .get(
        '/api/matches/unknown-test-match/balls'
      )
      .expect(404);
  });

  it('returns 404 for admin simulation of unknown matches', async () => {
    await request(app)
      .post(
        '/api/matches/unknown-test-match/simulate'
      )
      .set(
        'Authorization',
        `Bearer ${adminToken}`
      )
      .expect(404);
  });
});