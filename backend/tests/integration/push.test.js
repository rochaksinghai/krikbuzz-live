import {
  describe,
  it,
  expect,
  vi,
  beforeAll,
  afterAll,
} from 'vitest';

import {
  randomUUID,
  randomBytes,
} from 'node:crypto';

import express from 'express';
import request from 'supertest';

import {
  query,
  closePool,
} from '../../src/db/pool.js';

import {
  generateToken,
} from '../../src/utils/token.js';

import {
  errorHandler,
} from '../../src/middleware/error.middleware.js';

import {
  createPushRouter,
} from '../../src/routes/push.routes.js';

import {
  generatePushKeys,
} from '../../src/push/push.provider.js';

import {
  claimWicketNotifications,
} from '../../src/push/push.repository.js';

import {
  processWicketNotifications,
} from '../../src/push/push.worker.js';

const matchId = `push-${randomUUID()}`;

const keys = generatePushKeys();

const config = {
  subject: 'mailto:push@example.test',
  publicKey: keys.publicKey,
  privateKey: keys.privateKey,
};

const app = express();

app.use(express.json());

app.use(
  '/api/matches',

  createPushRouter({
    getConfig: () => config,
  })
);

app.use(errorHandler);

const url =
  `/api/matches/${matchId}/push-subscriptions`;

const subscription = {
  endpoint:
    `https://fcm.googleapis.com/fcm/send/${randomUUID()}`,

  expirationTime: null,

  keys: {
    p256dh: keys.publicKey,

    auth: randomBytes(16)
      .toString('base64url'),
  },
};

const users = [];

let inningsId;
let batterId;
let bowlerId;
let safeDatabase = false;

async function createUser(role = 'fan') {
  const result = await query(
    `
      INSERT INTO users (
        name,
        email,
        password_hash,
        role
      )

      VALUES ($1, $2, $3, $4)

      RETURNING id
    `,
    [
      'Push Test User',
      `push-${randomUUID()}@example.test`,
      'unused-test-password',
      role,
    ]
  );

  const user = result.rows[0];

  users.push(user.id);

  return {
    ...user,
    token: generateToken(user),
  };
}

function subscribe(user, body = subscription) {
  return request(app)
    .post(url)
    .set(
      'Authorization',
      `Bearer ${user.token}`
    )
    .send(body);
}

async function addWicket(seq) {
  await query(
    `
      INSERT INTO balls (
        match_id,
        innings_id,
        seq,
        over_number,
        ball_number,
        batter_id,
        bowler_id,
        batter_runs,
        extra_runs,
        extra_type,
        is_legal,
        is_wicket,
        wicket_type,
        dismissed_player_id,
        score_runs,
        score_wickets,
        score_legal_balls
      )

      VALUES (
        $1, $2, $3::integer, 0, $3::integer::smallint,
        $4, $5, 0, 0, 'none',
        TRUE, TRUE, 'bowled',
        $4, 0, $3::integer::smallint, $3::integer
      )
    `,
    [
      matchId,
      inningsId,
      seq,
      batterId,
      bowlerId,
    ]
  );

  await query(
    `
      UPDATE matches

      SET last_seq = $2

      WHERE id = $1
    `,
    [matchId, seq]
  );
}

beforeAll(async () => {
  const database = await query(
    'SELECT current_database() AS name'
  );

  expect(database.rows[0].name)
    .toBe('krikbuzz_live_test');

  safeDatabase = true;

  await query(
    `
      INSERT INTO matches (
        id,
        title,
        team_a_id,
        team_b_id
      )

      VALUES ($1, 'Push Test Match', 'india', 'australia')
    `,
    [matchId]
  );

  const innings = await query(
    `
      INSERT INTO innings (
        match_id,
        cycle,
        innings_number,
        batting_team_id,
        bowling_team_id
      )

      VALUES ($1, 1, 1, 'india', 'australia')

      RETURNING id
    `,
    [matchId]
  );

  inningsId = innings.rows[0].id;

  batterId = (
    await query(
      "SELECT id FROM players WHERE team_id = 'india' LIMIT 1"
    )
  ).rows[0].id;

  bowlerId = (
    await query(
      "SELECT id FROM players WHERE team_id = 'australia' LIMIT 1"
    )
  ).rows[0].id;
});

afterAll(async () => {
  try {
    if (safeDatabase) {
      await query(
        'DELETE FROM balls WHERE match_id = $1',
        [matchId]
      );

      await query(
        'DELETE FROM innings WHERE match_id = $1',
        [matchId]
      );

      await query(
        'DELETE FROM matches WHERE id = $1',
        [matchId]
      );

      for (const id of users) {
        await query(
          'DELETE FROM users WHERE id = $1',
          [id]
        );
      }
    }
  } finally {
    await closePool();
  }
});

describe('Secure wicket push notifications', () => {
  it('exposes only the public VAPID key', async () => {
    const response = await request(app)
      .get(`/api/matches/${matchId}/push-key`);

    expect(response.status).toBe(200);

    expect(response.body).toEqual({
      enabled: true,
      publicKey: config.publicKey,
    });
  });

  it('requires authentication', async () => {
    const response = await request(app)
      .post(url)
      .send(subscription);

    expect(response.status).toBe(401);
  });

  it('rejects admin subscriptions', async () => {
    const admin = await createUser('admin');

    const response = await subscribe(admin);

    expect(response.status).toBe(403);
  });

  it('rejects untrusted notification endpoints', async () => {
    const fan = await createUser();

    const response = await subscribe(fan, {
      ...subscription,

      endpoint: 'https://localhost/internal',
    });

    expect(response.status).toBe(400);
  });

  it('enforces ownership and sends each recorded wicket once', async () => {
    const fan = await createUser();

    const other = await createUser();

    await addWicket(1);

    expect(
      (await subscribe(fan)).status
    ).toBe(201);

    expect(
      (await subscribe(fan)).status
    ).toBe(201);

    expect(
      (await subscribe(other)).status
    ).toBe(409);

    expect(
      (await claimWicketNotifications(matchId))
    ).toEqual([]);

    await request(app)
      .post(`${url}/unsubscribe`)
      .set('Authorization', `Bearer ${other.token}`)
      .send({
        endpoint: subscription.endpoint,
      })
      .expect(200);

    await addWicket(2);

    const batches = await Promise.all([
      claimWicketNotifications(matchId),

      claimWicketNotifications(matchId),
    ]);

    const jobs = batches.flat();

    expect(jobs).toHaveLength(1);

    expect(jobs[0].seq).toBe(2);

    expect(jobs[0].battingTeam).toBe('India');

    await addWicket(3);

    const send = vi.fn()
      .mockResolvedValue({ statusCode: 201 });

    const result =
      await processWicketNotifications({
        matchId,
        config,
        send,
      });

    expect(result).toEqual([
      {
        status: 'accepted',
        seq: 3,
      },
    ]);

    expect(send).toHaveBeenCalledTimes(1);

    const payload = JSON.parse(
      send.mock.calls[0][1]
    );

    expect(payload.type).toBe('wicket');

    expect(payload.seq).toBe(3);

    expect(payload.body).toContain('India 0/3');

    expect(
      await processWicketNotifications({
        matchId,
        config,
        send,
      })
    ).toEqual([]);

    expect(send).toHaveBeenCalledTimes(1);

    await addWicket(4);

    const expiredSend = vi.fn()
      .mockRejectedValue({
        statusCode: 410,
      });

    expect(
      await processWicketNotifications({
        matchId,
        config,
        send: expiredSend,
      })
    ).toEqual([
      {
        status: 'expired',
        seq: 4,
      },
    ]);

    const saved = await query(
      `
        SELECT endpoint
        FROM push_subscriptions
        WHERE endpoint = $1
      `,
      [subscription.endpoint]
    );

    expect(saved.rowCount).toBe(0);

    expect(
      (await subscribe(fan)).status
    ).toBe(201);

    await request(app)
      .post(`${url}/unsubscribe`)
      .set('Authorization', `Bearer ${fan.token}`)
      .send({
        endpoint: subscription.endpoint,
      })
      .expect(200);

    const remaining = await query(
      `
        SELECT endpoint
        FROM push_subscriptions
        WHERE endpoint = $1
      `,
      [subscription.endpoint]
    );

    expect(remaining.rowCount).toBe(0);
  });

  it('does not contact providers when disabled', async () => {
    const claim = vi.fn();

    const send = vi.fn();

    expect(
      await processWicketNotifications({
        matchId,
        config: null,
        claim,
        send,
      })
    ).toEqual([]);

    expect(claim).not.toHaveBeenCalled();

    expect(send).not.toHaveBeenCalled();
  });
});
