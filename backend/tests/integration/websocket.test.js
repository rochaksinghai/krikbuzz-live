import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  afterEach,
} from 'vitest';

import {
  createServer,
} from 'node:http';

import {
  once,
} from 'node:events';

import {
  randomUUID,
} from 'node:crypto';

import {
  WebSocket,
} from 'ws';

import app from '../../src/app.js';

import {
  query,
  withTransaction,
  closePool,
} from '../../src/db/pool.js';

import {
  getMatch,
  getMatchBalls,
} from '../../src/services/match.service.js';

import {
  simulateNextBall,
} from '../../src/simulator/simulator.service.js';

import {
  publishBall,
} from '../../src/simulator/simulator.events.js';

import * as repository
  from '../../src/simulator/simulator.repository.js';

import {
  attachWebSocketHub,
} from '../../src/websocket/websocket.hub.js';

function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function waitUntil(
  condition,
  timeoutMs = 5000
) {
  const deadline =
    Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    if (condition()) {
      return;
    }

    await sleep(10);
  }

  throw new Error(
    'Timed out waiting for WebSocket messages'
  );
}

describe('WebSocket fan-out and replay', () => {
  const matchId =
    `ws-${randomUUID()}`;

  const sockets = new Set();

  const unexpectedErrors = [];

  let server;

  let hub;

  let baseUrl;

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
        'Unsafe WebSocket test database'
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
              'WebSocket integration test',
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

            bowlingOrder:
              bowlers.slice(0, 5),
          }
        );
      }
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
  });

  async function connect(
    since,
    selectedMatchId = matchId
  ) {
    const socket = new WebSocket(
      `${baseUrl}/ws?matchId=${selectedMatchId}` +
      `&since=${since}`,
      {
        handshakeTimeout: 5000,
      }
    );

    sockets.add(socket);

    const messages = [];

    socket.on('error', () => {});

    socket.on('message', (data) => {
      messages.push({
        event: JSON.parse(
          data.toString()
        ),

        receivedAt: Date.now(),
      });
    });

    await once(socket, 'open');

    return {
      socket,
      messages,
    };
  }

  async function addBall({
    notify = true,
  } = {}) {
    const event = await simulateNextBall(
      matchId,
      {
        force: true,

        random: () => 0.40,
      }
    );

    if (notify) {
      publishBall(event);
    }

    return event;
  }

  function sequences(client) {
    return client.messages.map(
      (message) => message.event.seq
    );
  }

  afterEach(async () => {
    for (const socket of sockets) {
      socket.terminate();
    }

    sockets.clear();

    await waitUntil(
      () => hub.getStats().clients === 0
    );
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

  // TEST 1
  it('replays persisted balls in increasing sequence order', async () => {
    const before =
      (await getMatch(matchId)).lastSeq;

    await addBall();
    await addBall();
    await addBall();

    const client = await connect(before);

    await waitUntil(
      () => client.messages.length >= 3
    );

    expect(sequences(client)).toEqual([
      before + 1,
      before + 2,
      before + 3,
    ]);

    for (const { event } of client.messages) {
      expect(event.type).toBe('ball');

      expect(
        Number.isInteger(event.seq)
      ).toBe(true);
    }

    const history = await getMatchBalls(
      matchId,
      before
    );

    expect(
      client.messages.map(
        (message) => message.event
      )
    ).toEqual(
      JSON.parse(JSON.stringify(history))
    );
  });

  // TEST 2
  it('replays missing deliveries before subsequent live ones', async () => {
    const before =
      (await getMatch(matchId)).lastSeq;

    await addBall();
    await addBall();

    const client = await connect(before);

    const live = await addBall();

    await waitUntil(
      () => client.messages.some(
        ({ event }) =>
          event.seq === live.seq
      )
    );

    expect(sequences(client)).toEqual([
      before + 1,
      before + 2,
      before + 3,
    ]);
  });

  // TEST 3
  it('does not duplicate balls when notifications repeat', async () => {
    const before =
      (await getMatch(matchId)).lastSeq;

    const client = await connect(before);

    const event = await addBall();

    publishBall(event);
    publishBall(event);

    await waitUntil(
      () => client.messages.length >= 1
    );

    await sleep(450);

    expect(sequences(client)).toEqual([
      event.seq,
    ]);
  });

  // TEST 4
  it('keeps delivery order even when notifications arrive out of order', async () => {
    const before =
      (await getMatch(matchId)).lastSeq;

    const client = await connect(before);

    const first = await addBall({
      notify: false,
    });

    const second = await addBall({
      notify: false,
    });

    publishBall(second);
    publishBall(first);

    await waitUntil(
      () => client.messages.length >= 2
    );

    expect(sequences(client)).toEqual([
      first.seq,
      second.seq,
    ]);
  });

  // TEST 5
  it('recovers a committed ball without an event notification', async () => {
    const before =
      (await getMatch(matchId)).lastSeq;

    const client = await connect(before);

    const event = await addBall({
      notify: false,
    });

    await waitUntil(
      () => client.messages.length >= 1
    );

    expect(sequences(client)).toEqual([
      event.seq,
    ]);
  });

  // TEST 6
  it('does not send balls to subscribers of another match', async () => {
    const before =
      (await getMatch(matchId)).lastSeq;

    const demoSeq =
      (await getMatch('demo')).lastSeq;

    const target = await connect(before);

    const other = await connect(
      demoSeq,
      'demo'
    );

    const event = await addBall();

    await waitUntil(
      () => target.messages.length >= 1
    );

    await sleep(300);

    expect(sequences(target)).toEqual([
      event.seq,
    ]);

    expect(other.messages).toHaveLength(0);
  });

  // TEST 7
  it('rejects negative sequence cursors', async () => {
    await expect(
      connect(-1)
    ).rejects.toThrow(
      /400/
    );
  });

  // TEST 8
  it('rejects unknown match subscriptions', async () => {
    await expect(
      connect(0, 'unknown-ws-match')
    ).rejects.toThrow(
      /404/
    );
  });

  // TEST 9
  it('rejects cursors ahead of the stored sequence', async () => {
    const latest =
      (await getMatch(matchId)).lastSeq;

    await expect(
      connect(latest + 1000)
    ).rejects.toThrow(
      /409/
    );
  });

  // TEST 10
  it('delivers three consecutive balls to 50 concurrent clients within one second', async () => {
    const before =
      (await getMatch(matchId)).lastSeq;

    const clients = await Promise.all(
      Array.from(
        { length: 50 },
        () => connect(before)
      )
    );

    expect(hub.getStats().clients)
      .toBe(50);

    const events = [];

    for (let index = 0; index < 3; index++) {
      const event = await addBall();

      events.push(event);

      await waitUntil(
        () => clients.every(
          (client) => client.messages.some(
            (message) =>
              message.event.seq === event.seq
          )
        )
      );
    }

    const expected = events.map(
      (event) => event.seq
    );

    const latencies = [];

    for (const client of clients) {
      expect(sequences(client))
        .toEqual(expected);

      for (const message of client.messages) {
        latencies.push(
          message.receivedAt -
          new Date(
            message.event.createdAt
          ).getTime()
        );
      }
    }

    expect(latencies).toHaveLength(150);

    const maximumLatency =
      Math.max(...latencies);

    console.log(
      `50-client test: 150 deliveries, ` +
      `maximum latency ${maximumLatency}ms`
    );

    expect(maximumLatency)
      .toBeLessThanOrEqual(1000);
  }, 15000);

  // TEST 11
  it('releases disconnected clients and empty rooms', async () => {
    const before =
      (await getMatch(matchId)).lastSeq;

    const client = await connect(before);

    expect(hub.getStats().clients)
      .toBe(1);

    client.socket.close();

    await waitUntil(
      () =>
        hub.getStats().clients === 0 &&
        hub.getStats().rooms === 0
    );
  });

  // TEST 12
  it('does not produce unexpected hub errors', () => {
    expect(unexpectedErrors).toEqual([]);
  });
});