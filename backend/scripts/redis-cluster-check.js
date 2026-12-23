import assert from 'node:assert/strict';

import { once } from 'node:events';

import { WebSocket } from 'ws';

import {
  createRedisBridge,
} from '../src/redis/redis.bridge.js';

const MATCH_ID = 'demo';

const PORTS = [5000, 5001];

const CLIENTS_PER_INSTANCE = 25;

const REQUIRED_BALLS = 3;

const clients = [];

const errors = [];

const redisSequences = new Set();

const bridge = createRedisBridge({
  url: 'redis://127.0.0.1:6379',

  channel: 'krikbuzz:match-events:v1',
});

bridge.remoteEvents.on('ball', (event) => {
  if (event.matchId === MATCH_ID) {
    redisSequences.add(event.seq);
  }
});

function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function waitUntil(
  condition,
  timeoutMs = 20000
) {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    if (errors.length > 0) {
      throw errors[0];
    }

    if (condition()) {
      return;
    }

    await sleep(10);
  }

  throw new Error(
    'Distributed delivery verification timed out'
  );
}

async function getSnapshot(port) {
  const response = await fetch(
    `http://127.0.0.1:${port}/api/matches/${MATCH_ID}`,

    {
      signal: AbortSignal.timeout(5000),
    }
  );

  assert.equal(response.status, 200);

  const body = await response.json();

  const match = body.match ?? body;

  assert.ok(
    Number.isInteger(match.lastSeq)
  );

  return match;
}

async function connectClient(port, since) {
  const socket = new WebSocket(
    `ws://127.0.0.1:${port}/ws?matchId=${MATCH_ID}&since=${since}`,

    {
      handshakeTimeout: 5000,
    }
  );

  const client = {
    port,
    socket,
    events: [],
  };

  clients.push(client);

  socket.on('error', (error) => {
    errors.push(error);
  });

  socket.on('message', (raw) => {
    try {
      const event = JSON.parse(
        raw.toString()
      );

      if (event.type === 'ball') {
        client.events.push(event);
      }
    } catch (error) {
      errors.push(error);
    }
  });

  await once(socket, 'open', {
    signal: AbortSignal.timeout(5000),
  });

  return client;
}

try {
  await bridge.start();

  assert.equal(
    bridge.getStats().ready,
    true
  );

  console.log(
    'PASS: Independent Redis observer connected'
  );

  const snapshots = await Promise.all(
    PORTS.map(getSnapshot)
  );

  const since = Math.min(
    ...snapshots.map(
      (match) => match.lastSeq
    )
  );

  console.log(
    `Starting sequence: ${since}`
  );

  await Promise.all(
    PORTS.flatMap((port) =>
      Array.from(
        { length: CLIENTS_PER_INSTANCE },

        () => connectClient(port, since)
      )
    )
  );

  assert.equal(clients.length, 50);

  console.log(
    'PASS: 25 clients connected to port 5000'
  );

  console.log(
    'PASS: 25 clients connected to port 5001'
  );

  await waitUntil(
    () => clients.every(
      (client) =>
        client.events.length >= REQUIRED_BALLS
    )
  );

  const expectedSequences = Array.from(
    { length: REQUIRED_BALLS },

    (_, index) => since + index + 1
  );

  await sleep(300);

  for (const client of clients) {
    const sequences = client.events.map(
      (event) => event.seq
    );

    assert.deepEqual(
      sequences.slice(0, REQUIRED_BALLS),

      expectedSequences
    );

    assert.equal(
      new Set(sequences).size,

      sequences.length,

      `Duplicate delivery on port ${client.port}`
    );

    assert.ok(
      client.events.every(
        (event) => event.matchId === MATCH_ID
      )
    );

    assert.deepEqual(
      client.events.slice(0, REQUIRED_BALLS),

      clients[0].events.slice(0, REQUIRED_BALLS)
    );
  }

  console.log(
    'PASS: Both instances delivered identical ball events in order'
  );

  console.log(
    'PASS: No duplicate deliveries'
  );

  await waitUntil(
    () => expectedSequences.every(
      (seq) => redisSequences.has(seq)
    )
  );

  assert.equal(errors.length, 0);

  console.log(
    'PASS: Redis notifications observed for all three sequences'
  );

  console.log(
    'Verified sequences:',
    expectedSequences
  );

  console.log(
    'Verified deliveries:',
    clients.length * REQUIRED_BALLS
  );

  console.log(
    'Redis observer statistics:',
    bridge.getStats()
  );

  console.log(
    'All distributed cluster checks passed.'
  );
} finally {
  for (const client of clients) {
    client.socket.terminate();
  }

  bridge.close();
}
