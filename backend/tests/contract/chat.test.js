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

import request from 'supertest';

vi.mock(
  '../../src/ai/moderation.service.js',
  () => ({
    moderateChat: vi.fn(),
  })
);

vi.mock(
  '../../src/chat/chat.events.js',
  async (importOriginal) => ({
    ...(await importOriginal()),
    publishChat: vi.fn(),
  })
);

import app from '../../src/app.js';

import {
  query,
  closePool,
} from '../../src/db/pool.js';

import {
  moderateChat,
} from '../../src/ai/moderation.service.js';

import {
  publishChat,
} from '../../src/chat/chat.events.js';

import {
  HttpError,
} from '../../src/utils/httpError.js';

const CHAT_URL = '/api/matches/demo/chat';

const userIds = [];

let databaseVerified = false;

async function createFan() {
  const response = await request(app)
    .post('/api/auth/signup')
    .send({
      name: 'Chat Test Fan',
      email: `chat-${randomUUID()}@example.test`,
      password: 'CricketFan123!',
    });

  expect(response.status).toBe(201);

  const {
    user,
    token,
  } = response.body;

  expect(user.id).toBeTruthy();
  expect(token).toBeTruthy();

  userIds.push(user.id);

  return {
    user,
    token,
  };
}

function sendChat(fan, text, url = CHAT_URL) {
  return request(app)
    .post(url)
    .set(
      'Authorization',
      `Bearer ${fan.token}`
    )
    .send({ text });
}

async function messageCount(userId) {
  const result = await query(
    `
      SELECT COUNT(*)::integer AS count
      FROM chat_messages
      WHERE user_id = $1
    `,
    [userId]
  );

  return result.rows[0].count;
}

describe('Match chat API', () => {
  beforeAll(async () => {
    if (process.env.NODE_ENV !== 'test') {
      throw new Error(
        'Chat tests require NODE_ENV=test'
      );
    }

    const result = await query(
      'SELECT current_database() AS name'
    );

    if (
      result.rows[0].name !== 'krikbuzz_live_test'
    ) {
      throw new Error(
        'Unsafe database for chat tests'
      );
    }

    databaseVerified = true;
  });

  beforeEach(() => {
    vi.resetAllMocks();

    moderateChat.mockResolvedValue(true);
  });

  afterEach(async () => {
    if (
      !databaseVerified ||
      userIds.length === 0
    ) {
      return;
    }

    const ids = userIds.splice(0);

    await query(
      `
        DELETE FROM chat_messages
        WHERE user_id = ANY($1::uuid[])
      `,
      [ids]
    );

    await query(
      `
        DELETE FROM chat_attempts
        WHERE user_id = ANY($1::uuid[])
      `,
      [ids]
    );

    await query(
      `
        DELETE FROM users
        WHERE id = ANY($1::uuid[])
      `,
      [ids]
    );
  }, 30000);

  afterAll(async () => {
    await closePool();
  });

  it('rejects unauthenticated submissions', async () => {
    const response = await request(app)
      .post(CHAT_URL)
      .send({
        text: 'Hello cricket fans',
      });

    expect(response.status).toBe(401);

    expect(moderateChat)
      .not.toHaveBeenCalled();
  });

  it('rejects invalid authentication tokens', async () => {
    const response = await request(app)
      .post(CHAT_URL)
      .set('Authorization', 'Bearer invalid-token')
      .send({
        text: 'Hello cricket fans',
      });

    expect(response.status).toBe(401);

    expect(moderateChat)
      .not.toHaveBeenCalled();
  });

  it('persists an approved fan message', async () => {
    const fan = await createFan();

    const response = await sendChat(
      fan,
      'Excellent batting!'
    );

    expect(response.status).toBe(201);

    expect(response.body.message)
      .toMatchObject({
        matchId: 'demo',
        userId: fan.user.id,
        name: fan.user.name,
        text: 'Excellent batting!',
      });

    expect(await messageCount(fan.user.id))
      .toBe(1);

    const stored = await query(
      `
        SELECT moderation_status
        FROM chat_messages
        WHERE user_id = $1
      `,
      [fan.user.id]
    );

    expect(
      stored.rows[0].moderation_status
    ).toBe('approved');
  });

  it('publishes the committed message event', async () => {
    const fan = await createFan();

    const response = await sendChat(
      fan,
      'Wonderful shot!'
    );

    expect(response.status).toBe(201);

    expect(publishChat)
      .toHaveBeenCalledTimes(1);

    expect(publishChat)
      .toHaveBeenCalledWith({
        type: 'chat',
        matchId: 'demo',
        message: expect.objectContaining({
          userId: fan.user.id,
          text: 'Wonderful shot!',
        }),
      });

    expect(await messageCount(fan.user.id))
      .toBe(1);
  });

  it('returns approved messages in public history', async () => {
    const fan = await createFan();

    const first = await sendChat(
      fan,
      'First delivery'
    );

    const second = await sendChat(
      fan,
      'Second delivery'
    );

    expect(first.status).toBe(201);
    expect(second.status).toBe(201);

    const response = await request(app)
      .get(CHAT_URL);

    expect(response.status).toBe(200);

    const messages =
      response.body.messages.filter(
        (message) =>
          message.userId === fan.user.id
      );

    expect(
      messages.map((message) => message.text)
    ).toEqual([
      'First delivery',
      'Second delivery',
    ]);
  });

  it('rejects abuse without persistence or broadcast', async () => {
    const fan = await createFan();

    moderateChat.mockResolvedValue(false);

    const response = await sendChat(
      fan,
      'Disallowed moderation fixture'
    );

    expect(response.status).toBe(422);

    expect(await messageCount(fan.user.id))
      .toBe(0);

    expect(publishChat)
      .not.toHaveBeenCalled();
  });

  it('fails closed when the AI provider is unavailable', async () => {
    const fan = await createFan();

    moderateChat.mockRejectedValue(
      new HttpError(
        503,
        'AI service is unavailable'
      )
    );

    const response = await sendChat(
      fan,
      'Test provider failure'
    );

    expect(response.status).toBe(503);

    expect(await messageCount(fan.user.id))
      .toBe(0);

    expect(publishChat)
      .not.toHaveBeenCalled();
  });

  it('trims message whitespace', async () => {
    const fan = await createFan();

    const response = await sendChat(
      fan,
      '   Nice over!   '
    );

    expect(response.status).toBe(201);

    expect(response.body.message.text)
      .toBe('Nice over!');

    expect(moderateChat)
      .toHaveBeenCalledWith('Nice over!');
  });

  it.each([
    '',
    '   ',
    'x'.repeat(501),
    123,
    null,
  ])(
    'rejects invalid message input',
    async (text) => {
      const fan = await createFan();

      const response = await sendChat(
        fan,
        text
      );

      expect(response.status).toBe(400);

      expect(moderateChat)
        .not.toHaveBeenCalled();
    }
  );

  it('allows at most five concurrent message attempts in ten seconds', async () => {
    const fan = await createFan();

    const responses = await Promise.all(
      Array.from(
        { length: 6 },
        (_, index) =>
          sendChat(
            fan,
            `Rate limit message ${index + 1}`
          )
      )
    );

    const statuses = responses.map(
      (response) => response.status
    );

    expect(
      statuses.filter(
        (status) => status === 201
      )
    ).toHaveLength(5);

    expect(
      statuses.filter(
        (status) => status === 429
      )
    ).toHaveLength(1);

    const limited = responses.find(
      (response) => response.status === 429
    );

    expect(
      limited.headers['retry-after']
    ).toBe('10');

    expect(await messageCount(fan.user.id))
      .toBe(5);
  }, 30000);

  it('counts rejected messages toward the rate limit', async () => {
    const fan = await createFan();

    moderateChat.mockResolvedValue(false);

    const responses = await Promise.all(
      Array.from(
        { length: 6 },
        (_, index) =>
          sendChat(
            fan,
            `Rejected fixture ${index + 1}`
          )
      )
    );

    expect(
      responses.filter(
        (response) =>
          response.status === 422
      )
    ).toHaveLength(5);

    expect(
      responses.filter(
        (response) =>
          response.status === 429
      )
    ).toHaveLength(1);

    expect(await messageCount(fan.user.id))
      .toBe(0);

    expect(publishChat)
      .not.toHaveBeenCalled();
  }, 30000);

  it('allows new attempts after the rate window expires', async () => {
    const fan = await createFan();

    const responses = await Promise.all(
      Array.from(
        { length: 5 },
        (_, index) =>
          sendChat(
            fan,
            `Initial message ${index + 1}`
          )
      )
    );

    expect(
      responses.every(
        (response) => response.status === 201
      )
    ).toBe(true);

    await query(
      `
        UPDATE chat_attempts

        SET attempted_at =
          clock_timestamp() - INTERVAL '11 seconds'

        WHERE user_id = $1
      `,
      [fan.user.id]
    );

    const response = await sendChat(
      fan,
      'New rate window'
    );

    expect(response.status).toBe(201);

    expect(await messageCount(fan.user.id))
      .toBe(6);
  }, 30000);

  it('maintains independent rate limits for different fans', async () => {
    const firstFan = await createFan();

    const secondFan = await createFan();

    const responses = await Promise.all(
      Array.from(
        { length: 6 },
        (_, index) =>
          sendChat(
            firstFan,
            `First fan ${index + 1}`
          )
      )
    );

    expect(
      responses.filter(
        (response) =>
          response.status === 429
      )
    ).toHaveLength(1);

    const response = await sendChat(
      secondFan,
      'Second fan message'
    );

    expect(response.status).toBe(201);
  }, 30000);

  it('exposes the server-approved quick reactions', async () => {
    const response = await request(app)
      .get(CHAT_URL);

    expect(response.status).toBe(200);

    expect(response.body.quickReactions)
      .toEqual([
        'What an over!',
        'Come on, team!',
        'That was a brilliant delivery!',
        'Good luck to both teams!',
        'What an exciting match!',
        'Well played by both teams!',
      ]);
  });

  it('persists and broadcasts approved reactions without AI availability', async () => {
    const fan = await createFan();

    moderateChat.mockRejectedValue(
      new HttpError(503, 'AI service is unavailable')
    );

    const response = await sendChat(
      fan,
      'What an over!'
    );

    expect(response.status).toBe(201);

    expect(response.body.message.text)
      .toBe('What an over!');

    expect(moderateChat).not.toHaveBeenCalled();

    expect(await messageCount(fan.user.id))
      .toBe(1);

    expect(publishChat)
      .toHaveBeenCalledTimes(1);
  });

  it('does not allow arbitrary text appended to a quick reaction', async () => {
    const fan = await createFan();

    moderateChat.mockRejectedValue(
      new HttpError(503, 'AI service is unavailable')
    );

    const text = 'What an over! Extra unreviewed content';

    const response = await sendChat(
      fan,
      text
    );

    expect(response.status).toBe(503);

    expect(moderateChat)
      .toHaveBeenCalledWith(text);

    expect(await messageCount(fan.user.id))
      .toBe(0);

    expect(publishChat)
      .not.toHaveBeenCalled();
  });

  it('enforces the same rate limit for quick reactions', async () => {
    const fan = await createFan();

    moderateChat.mockRejectedValue(
      new HttpError(503, 'AI service is unavailable')
    );

    const responses = await Promise.all(
      Array.from(
        { length: 6 },
        () => sendChat(fan, 'What an over!')
      )
    );

    expect(
      responses.filter(
        response => response.status === 201
      )
    ).toHaveLength(5);

    expect(
      responses.filter(
        response => response.status === 429
      )
    ).toHaveLength(1);

    expect(moderateChat)
      .not.toHaveBeenCalled();

    expect(await messageCount(fan.user.id))
      .toBe(5);
  }, 30000);

  it('returns no more than fifty history records', async () => {
    const response = await request(app)
      .get(CHAT_URL);

    expect(response.status).toBe(200);

    expect(
      response.body.messages.length
    ).toBeLessThanOrEqual(50);
  });
});
