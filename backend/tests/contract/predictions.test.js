import {
  describe,
  it,
  expect,
  beforeAll,
  beforeEach,
  afterEach,
  afterAll,
} from 'vitest';

import request from 'supertest';
import { randomUUID } from 'node:crypto';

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

import {
  simulateNextBall,
} from '../../src/simulator/simulator.service.js';

import * as repository
  from '../../src/simulator/simulator.repository.js';

import {
  getRunsBucket,
  calculatePredictionPoints,
} from '../../src/services/prediction.service.js';

describe('Prediction scoring rules', () => {
  it.each([
    [0, '0-5'],
    [5, '0-5'],
    [6, '6-10'],
    [10, '6-10'],
    [11, '11+'],
    [36, '11+'],
  ])('maps %i runs to %s', (runs, bucket) => {
    expect(getRunsBucket(runs)).toBe(bucket);
  });

  it.each([
    ['0-5', 4, 10],
    ['6-10', 7, 10],
    ['11+', 12, 10],
    ['0-5', 7, 3],
    ['6-10', 3, 3],
    ['6-10', 12, 3],
    ['11+', 8, 3],
    ['0-5', 12, 0],
    ['11+', 3, 0],
  ])(
    'scores %s against %i runs with %i points',
    (bucket, runs, points) => {
      expect(
        calculatePredictionPoints(bucket, runs)
      ).toBe(points);
    }
  );
});

describe('Prediction API and settlement', () => {
  let matchId;
  let inningsId;
  let users;
  let passwordHash;
  let databaseVerified = false;

  beforeAll(async () => {
    const database = await query(
      'SELECT current_database() AS name'
    );

    if (
      database.rows[0].name !==
      'krikbuzz_live_test'
    ) {
      throw new Error(
        'Unsafe prediction test database'
      );
    }

    databaseVerified = true;

    passwordHash = await hashPassword(
      'PredictionTest@123'
    );
  });

  beforeEach(async () => {
    matchId = `pred-${randomUUID()}`;
    users = [];

    await withTransaction(async (client) => {
      for (let index = 0; index < 4; index++) {
        const role = index === 3
          ? 'admin'
          : 'fan';

        const result = await client.query(
          `
            INSERT INTO users (
              name,
              email,
              password_hash,
              role
            )
            VALUES ($1, $2, $3, $4)
            RETURNING id, role
          `,
          [
            `Prediction Tester ${index}`,
            `${index}-${matchId}@example.test`,
            passwordHash,
            role,
          ]
        );

        const user = result.rows[0];

        users.push({
          ...user,
          token: generateToken(user),
        });
      }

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
            'Prediction contract test',
            'india',
            'australia',
            'live',
            2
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

      inningsId = innings.id;

      const battingOrder =
        await repository.getTeamPlayerIds(
          client,
          'india'
        );

      const bowlingOrder =
        await repository.getTeamPlayerIds(
          client,
          'australia'
        );

      await repository.createSimulationState(
        client,
        {
          inningsId,
          battingOrder,
          bowlingOrder: bowlingOrder.slice(0, 5),
        }
      );
    });
  });

  afterEach(async () => {
    if (!databaseVerified || !matchId) return;

    await withTransaction(async (client) => {
      await client.query(
        'DELETE FROM predictions WHERE match_id = $1',
        [matchId]
      );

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
        'DELETE FROM innings WHERE match_id = $1',
        [matchId]
      );

      await client.query(
        'DELETE FROM matches WHERE id = $1',
        [matchId]
      );

      await client.query(
        'DELETE FROM users WHERE email LIKE $1',
        [`%${matchId}@example.test`]
      );
    });

    matchId = null;
  });

  afterAll(async () => {
    await closePool();
  });

  function submit(userIndex = 0, overrides = {}) {
    return request(app)
      .post(`/api/matches/${matchId}/predictions`)
      .set(
        'Authorization',
        `Bearer ${users[userIndex].token}`
      )
      .send({
        cycle: 1,
        innings: 1,
        over: 0,
        bucket: '6-10',
        ...overrides,
      });
  }

  function ball(randomValue = 0.40) {
    return simulateNextBall(
      matchId,
      {
        force: true,
        random: () => randomValue,
      }
    );
  }

  async function deliver(
    count,
    randomValue = 0.40
  ) {
    for (let i = 0; i < count; i++) {
      await ball(randomValue);
    }
  }

  it('opens the first over prediction window', async () => {
    const response = await request(app)
      .get(`/api/matches/${matchId}/predictions/window`)
      .expect(200);

    expect(response.body.window).toMatchObject({
      cycle: 1,
      innings: 1,
      over: 0,
      displayOver: 1,
      open: true,
    });
  });

  it('accepts a fan prediction', async () => {
    const response = await submit().expect(201);

    expect(response.body.prediction).toMatchObject({
      bucket: '6-10',
      status: 'pending',
      points: 0,
      inningsId,
    });
  });

  it('rejects unauthenticated predictions', async () => {
    await request(app)
      .post(`/api/matches/${matchId}/predictions`)
      .send({
        innings: 1,
        over: 0,
        bucket: '6-10',
      })
      .expect(401);
  });

  it('rejects administrator predictions', async () => {
    await submit(3).expect(403);
  });

  it('rejects invalid buckets', async () => {
    await submit(0, {
      bucket: 'invalid',
    }).expect(400);
  });

  it('rejects a stale simulation cycle', async () => {
    await submit(0, {
      cycle: 99,
    }).expect(409);
  });

  it('rejects duplicate predictions', async () => {
    await submit().expect(201);
    await submit().expect(409);
  });

  it('serializes concurrent duplicate predictions', async () => {
    const responses = await Promise.all([
      submit(),
      submit(),
    ]);

    const statuses = responses
      .map((response) => response.status)
      .sort((a, b) => a - b);

    expect(statuses).toEqual([201, 409]);

    const result = await query(
      `
        SELECT COUNT(*)::integer AS count
        FROM predictions
        WHERE match_id = $1
      `,
      [matchId]
    );

    expect(result.rows[0].count).toBe(1);
  });

  it('locks predictions on the first wide', async () => {
    await submit().expect(201);

    const event = await ball(0.96);

    expect(event.ball.isLegal).toBe(false);

    const stored = await query(
      `
        SELECT status, locked_at
        FROM predictions
        WHERE match_id = $1
      `,
      [matchId]
    );

    expect(stored.rows[0].status).toBe('locked');
    expect(stored.rows[0].locked_at).not.toBeNull();

    await submit(1).expect(409);
  });

  it('allows a prediction for the upcoming over', async () => {
    await ball();

    const response = await request(app)
      .get(`/api/matches/${matchId}/predictions/window`)
      .expect(200);

    expect(response.body.window.over).toBe(1);

    await submit(0, {
      over: 1,
    }).expect(201);
  });

  it('prevents a prediction from racing the first delivery', async () => {
    const [response] = await Promise.all([
      submit(),
      ball(0.96),
    ]);

    expect([201, 409]).toContain(response.status);

    const stored = await query(
      `
        SELECT status
        FROM predictions
        WHERE match_id = $1
      `,
      [matchId]
    );

    if (response.status === 201) {
      expect(stored.rows).toEqual([
        { status: 'locked' },
      ]);
    } else {
      expect(stored.rows).toEqual([]);
    }
  });

  it('scores predictions including extra runs', async () => {
    await submit(0, {
      bucket: '6-10',
    }).expect(201);

    await submit(1, {
      bucket: '0-5',
    }).expect(201);

    await submit(2, {
      bucket: '11+',
    }).expect(201);

    await ball(0.96);
    await deliver(6);

    const result = await query(
      `
        SELECT
          bucket,
          points,
          actual_runs,
          status
        FROM predictions
        WHERE match_id = $1
        ORDER BY points DESC, bucket
      `,
      [matchId]
    );

    expect(result.rows).toEqual([
      {
        bucket: '6-10',
        points: 10,
        actual_runs: 7,
        status: 'scored',
      },
      {
        bucket: '0-5',
        points: 3,
        actual_runs: 7,
        status: 'scored',
      },
      {
        bucket: '11+',
        points: 3,
        actual_runs: 7,
        status: 'scored',
      },
    ]);
  });

  it('returns a points-ranked leaderboard', async () => {
    await submit(0, {
      bucket: '0-5',
    }).expect(201);

    await submit(1, {
      bucket: '6-10',
    }).expect(201);

    await submit(2, {
      bucket: '11+',
    }).expect(201);

    await deliver(6, 0.10);

    const response = await request(app)
      .get(`/api/matches/${matchId}/leaderboard`)
      .expect(200);

    expect(
      response.body.leaderboard.map(
        (entry) => entry.points
      )
    ).toEqual([10, 3, 0]);

    expect(
      response.body.leaderboard.map(
        (entry) => entry.rank
      )
    ).toEqual([1, 2, 3]);
  });

  it('returns only the authenticated fans predictions', async () => {
    await submit(0).expect(201);
    await submit(1).expect(201);

    const response = await request(app)
      .get(`/api/matches/${matchId}/predictions`)
      .set(
        'Authorization',
        `Bearer ${users[0].token}`
      )
      .expect(200);

    expect(
      response.body.predictions
    ).toHaveLength(1);
  });

  it('voids incomplete and unplayed overs after a chase', async () => {
    await deliver(12);

    await submit(0, {
      innings: 2,
      over: 0,
      bucket: '11+',
    }).expect(201);

    await ball(0.87);

    await submit(1, {
      innings: 2,
      over: 1,
      bucket: '6-10',
    }).expect(201);

    await deliver(2, 0.87);

    const result = await query(
      `
        SELECT status, points
        FROM predictions
        WHERE match_id = $1
      `,
      [matchId]
    );

    expect(result.rows).toHaveLength(2);

    for (const prediction of result.rows) {
      expect(prediction).toEqual({
        status: 'void',
        points: 0,
      });
    }
  });
});
