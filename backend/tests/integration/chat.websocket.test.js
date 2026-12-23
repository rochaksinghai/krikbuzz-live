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

import { createServer } from 'node:http';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';

import request from 'supertest';
import { WebSocket } from 'ws';

vi.mock(
  '../../src/ai/moderation.service.js',
  () => ({
    moderateChat: vi.fn(),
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
  attachWebSocketHub,
} from '../../src/websocket/websocket.hub.js';

import {
  HttpError,
} from '../../src/utils/httpError.js';

const matchId = `chat-ws-${randomUUID()}`;

const otherMatchId = `chat-ws-${randomUUID()}`;

const sockets = new Set();

const unexpectedErrors = [];

let server;
let hub;
let user;
let token;
let baseUrl;

let databaseVerified = false;

function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function waitUntil(
  condition,
  timeoutMs = 5000
) {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    if (condition()) {
      return;
    }

    await sleep(10);
  }

  throw new Error(
    'Timed out waiting for chat WebSocket event'
  );
}

async function connect(selectedMatchId = matchId) {
  const socket = new WebSocket(
    `${baseUrl}/ws?matchId=${selectedMatchId}&since=0`,
    {
      handshakeTimeout: 5000,
    }
  );

  sockets.add(socket);

  const messages = [];

  socket.on('error', () => {});

  socket.on('message', (data) => {
    messages.push(
      JSON.parse(data.toString())
    );
  });

  await once(socket, 'open');

  return {
    socket,
    messages,
  };
}

function chatEvents(client) {
  return client.messages.filter(
    (event) => event.type === 'chat'
  );
}

function sendMessage(text) {
  return request(server)
    .post(`/api/matches/${matchId}/chat`)
    .set(
      'Authorization',
      `Bearer ${token}`
    )
    .send({ text });
}

describe('Real-time match chat WebSocket delivery', () => {
  beforeAll(async () => {
    if (process.env.NODE_ENV !== 'test') {
      throw new Error(
        'WebSocket chat tests require test environment'
      );
    }

    const database = await query(
      'SELECT current_database() AS name'
    );

    if (
      database.rows[0].name !==
      'krikbuzz_live_test'
    ) {
      throw new Error(
        'Unsafe chat WebSocket test database'
      );
    }

    databaseVerified = true;

    await query(
      `
        INSERT INTO matches (
          id,
          title,
          team_a_id,
          team_b_id,
          status,
          overs_limit
        )

        VALUES
          (
            $1,
            'Chat WebSocket test match',
            'india',
            'australia',
            'live',
            20
          ),
          (
            $2,
            'Chat isolation test match',
            'india',
            'australia',
            'live',
            20
          )
      `,
      [
        matchId,
        otherMatchId,
      ]
    );

    server = createServer(app);

    hub = attachWebSocketHub(server, {
      onError: (error) => {
        unexpectedErrors.push(error);
      },
    });

    await new Promise((resolve) => {
      server.listen(
        0,
        '127.0.0.1',
        resolve
      );
    });

    baseUrl =
      `ws://127.0.0.1:${server.address().port}`;

    const signup = await request(server)
      .post('/api/auth/signup')
      .send({
        name: 'WebSocket Chat Fan',
        email: `chat-ws-${randomUUID()}@example.test`,
        password: 'CricketFan123!',
      });

    expect(signup.status).toBe(201);

    user = signup.body.user;
    token = signup.body.token;

    expect(user.id).toBeTruthy();
    expect(token).toBeTruthy();
  }, 30000);

  beforeEach(async () => {
    vi.resetAllMocks();

    moderateChat.mockResolvedValue(true);

    if (databaseVerified && user?.id) {
      await query(
        `
          DELETE FROM chat_attempts
          WHERE user_id = $1
        `,
        [user.id]
      );
    }
  });

  afterEach(async () => {
    for (const socket of sockets) {
      socket.terminate();
    }

    sockets.clear();

    if (hub) {
      await waitUntil(
        () => hub.getStats().clients === 0
      );
    }
  });

  afterAll(async () => {
    try {
      for (const socket of sockets) {
        socket.terminate();
      }

      if (hub) {
        await hub.close();
      }

      if (server?.listening) {
        await new Promise((resolve) => {
          server.close(resolve);
        });
      }

      if (databaseVerified) {
        await query(
          `
            DELETE FROM chat_messages
            WHERE match_id IN ($1, $2)
          `,
          [
            matchId,
            otherMatchId,
          ]
        );

        if (user?.id) {
          await query(
            `
              DELETE FROM chat_attempts
              WHERE user_id = $1
            `,
            [user.id]
          );

          await query(
            `
              DELETE FROM users
              WHERE id = $1
            `,
            [user.id]
          );
        }

        await query(
          `
            DELETE FROM matches
            WHERE id IN ($1, $2)
          `,
          [
            matchId,
            otherMatchId,
          ]
        );
      }
    } finally {
      await closePool();
    }
  }, 30000);

  it('delivers an approved message to multiple clients', async () => {
    const clients = await Promise.all(
      Array.from(
        { length: 3 },
        () => connect()
      )
    );

    await waitUntil(
      () => hub.getStats().clients === 3
    );

    const response = await sendMessage(
      'Excellent cricket match!'
    );

    expect(response.status).toBe(201);

    await waitUntil(
      () => clients.every(
        (client) =>
          chatEvents(client).length >= 1
      )
    );

    for (const client of clients) {
      expect(
        chatEvents(client)
      ).toEqual([
        {
          type: 'chat',
          matchId,
          message: response.body.message,
        },
      ]);
    }

    const result = await query(
      `
        SELECT
          text,
          moderation_status

        FROM chat_messages

        WHERE id = $1
      `,
      [response.body.message.id]
    );

    expect(result.rows[0]).toEqual({
      text: 'Excellent cricket match!',
      moderation_status: 'approved',
    });
  });

  it('isolates chat messages by match subscription', async () => {
    const target = await connect();

    const other = await connect(
      otherMatchId
    );

    await waitUntil(
      () => hub.getStats().clients === 2
    );

    const response = await sendMessage(
      'Match-specific discussion'
    );

    expect(response.status).toBe(201);

    await waitUntil(
      () => chatEvents(target).length === 1
    );

    await sleep(300);

    expect(chatEvents(other))
      .toHaveLength(0);

    expect(
      chatEvents(target)[0].matchId
    ).toBe(matchId);
  });

  it('does not broadcast rejected messages', async () => {
    const client = await connect();

    moderateChat.mockResolvedValue(false);

    const response = await sendMessage(
      'Rejected chat test fixture'
    );

    expect(response.status).toBe(422);

    await sleep(300);

    expect(chatEvents(client))
      .toHaveLength(0);
  });

  it('does not broadcast during AI provider failure', async () => {
    const client = await connect();

    moderateChat.mockRejectedValue(
      new HttpError(
        503,
        'AI service is unavailable'
      )
    );

    const response = await sendMessage(
      'Provider failure test'
    );

    expect(response.status).toBe(503);

    await sleep(300);

    expect(chatEvents(client))
      .toHaveLength(0);
  });

  it('recovers a missed message through REST history after reconnect', async () => {
    const first = await connect();

    const closed = once(
      first.socket,
      'close'
    );

    first.socket.close();

    await closed;

    await waitUntil(
      () => hub.getStats().clients === 0
    );

    const missed = await sendMessage(
      'Message sent while disconnected'
    );

    expect(missed.status).toBe(201);

    const reconnected = await connect();

    const history = await request(server)
      .get(`/api/matches/${matchId}/chat`);

    expect(history.status).toBe(200);

    expect(
      history.body.messages
    ).toContainEqual(
      missed.body.message
    );

    const live = await sendMessage(
      'Message sent after reconnect'
    );

    expect(live.status).toBe(201);

    await waitUntil(
      () => chatEvents(reconnected).some(
        (event) =>
          event.message.id ===
          live.body.message.id
      )
    );

    expect(
      chatEvents(reconnected)
    ).toContainEqual({
      type: 'chat',
      matchId,
      message: live.body.message,
    });
  });

  it('delivers one message to 50 concurrent subscribers', async () => {
    const clients = await Promise.all(
      Array.from(
        { length: 50 },
        () => connect()
      )
    );

    await waitUntil(
      () => hub.getStats().clients === 50
    );

    const response = await sendMessage(
      'Fifty-client chat fan-out test'
    );

    expect(response.status).toBe(201);

    await waitUntil(
      () => clients.every(
        (client) =>
          chatEvents(client).some(
            (event) =>
              event.message.id ===
              response.body.message.id
          )
      )
    );

    await sleep(200);

    for (const client of clients) {
      expect(chatEvents(client))
        .toHaveLength(1);
    }

    console.log(
      'Chat fan-out: 50 clients, 50 deliveries, no duplicates'
    );
  }, 15000);

  it('does not produce unexpected WebSocket errors', () => {
    expect(unexpectedErrors)
      .toEqual([]);
  });
});
