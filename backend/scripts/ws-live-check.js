import {
  WebSocket,
} from 'ws';

import assert from 'node:assert/strict';

import {
  calibrateClock,
  combineClockBounds,
  monotonicEpochMs,
  upperLatencyMs,
} from './clock-calibration.js';

const BASE_URL =
  process.env.LIVE_API_URL ||
  'http://localhost:5000';

const MATCH_ID = 'demo';

const CLIENT_COUNT = 50;

const BALL_COUNT = 10;

const MAX_LATENCY_MS = 1000;

const clients = new Set();

function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function getMatch() {
  const response = await fetch(
    `${BASE_URL}/api/matches/${MATCH_ID}`,
    {
      signal: AbortSignal.timeout(5000),
    }
  );

  if (!response.ok) {
    throw new Error(
      `Match API returned ${response.status}`
    );
  }

  const body = await response.json();

  return body.match;
}

function checkClientErrors() {
  for (const client of clients) {
    if (client.error) {
      throw client.error;
    }
  }
}

async function waitUntil(
  condition,
  timeoutMs,
  description
) {
  const deadline =
    Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    checkClientErrors();

    if (condition()) {
      return;
    }

    await sleep(25);
  }

  throw new Error(
    `Timeout: ${description}`
  );
}

function connectClient(
  clientId,
  since
) {
  return new Promise((resolve, reject) => {
    const url = new URL(
      '/ws',
      BASE_URL
    );

    url.protocol =
      url.protocol === 'https:'
        ? 'wss:'
        : 'ws:';

    url.searchParams.set(
      'matchId',
      MATCH_ID
    );

    url.searchParams.set(
      'since',
      String(since)
    );

    const socket = new WebSocket(
      url,
      {
        handshakeTimeout: 10000,
      }
    );

    const client = {
      id: clientId,

      socket,

      cursor: since,

      messages: [],

      error: null,

      plannedClose: false,
    };

    clients.add(client);

    socket.once('open', () => {
      resolve(client);
    });

    socket.on('message', (data) => {
      try {
        const event = JSON.parse(
          data.toString()
        );

        if (event.type !== 'ball') {
          return;
        }

        assert.equal(
          event.matchId,
          MATCH_ID,
          `Client ${clientId}: wrong match`
        );

        assert.ok(
          Number.isInteger(event.seq),
          `Client ${clientId}: invalid sequence`
        );

        assert.equal(
          event.seq,
          client.cursor + 1,
          `Client ${clientId}: missing or duplicate sequence`
        );

        const createdAt =
          new Date(event.createdAt).getTime();

        assert.ok(
          Number.isFinite(createdAt),
          'Invalid ball timestamp'
        );

        const receivedAt = monotonicEpochMs();

        client.messages.push({
          seq: event.seq,

          createdAt,

          receivedAt,

          latencyMs:
            receivedAt - createdAt,
        });

        client.cursor = event.seq;
      } catch (error) {
        client.error = error;

        socket.terminate();
      }
    });

    socket.on('error', (error) => {
      if (!client.plannedClose) {
        client.error = error;

        reject(error);
      }
    });

    socket.on('close', () => {
      if (!client.plannedClose) {
        client.error ??= new Error(
          `Client ${clientId} disconnected unexpectedly`
        );
      }
    });
  });
}

function disconnectClient(client) {
  client.plannedClose = true;

  client.socket.terminate();

  clients.delete(client);
}

function percentile(
  values,
  percentage
) {
  if (values.length === 0) {
    return 0;
  }

  const sorted = [...values]
    .sort((a, b) => a - b);

  const index = Math.max(
    0,

    Math.ceil(
      percentage * sorted.length
    ) - 1
  );

  return sorted[index];
}

async function runLiveLoadTest() {
  const initialMatch = await getMatch();

  const beforeCalibration =
    await calibrateClock(BASE_URL);

  const startSeq =
    initialMatch.lastSeq;

  console.log(
    `Starting sequence: ${startSeq}`
  );

  console.log(
    `Connecting ${CLIENT_COUNT} clients...`
  );

  const connectedClients =
    await Promise.all(
      Array.from(
        { length: CLIENT_COUNT },

        (_, index) =>
          connectClient(
            index + 1,
            startSeq
          )
      )
    );

  console.log(
    `${connectedClients.length} clients connected`
  );

  // Measure deliveries created after
  // every WebSocket client has connected.
  const liveStart =
    (await getMatch()).lastSeq;

  const targetSeq =
    liveStart + BALL_COUNT;

  console.log(
    `Measuring sequences ` +
    `${liveStart + 1} to ${targetSeq}...`
  );

  await waitUntil(
    () => connectedClients.every(
      (client) =>
        client.cursor >= targetSeq
    ),

    60000,

    '500 live deliveries'
  );

  const expectedSequences =
    Array.from(
      { length: BALL_COUNT },

      (_, index) =>
        liveStart + index + 1
    );

  const latencies = [];

  for (const client of connectedClients) {
    const measured =
      client.messages.filter(
        (message) =>
          message.seq > liveStart &&
          message.seq <= targetSeq
      );

    assert.deepEqual(
      measured.map(
        (message) => message.seq
      ),

      expectedSequences,

      `Incorrect delivery history for client ${client.id}`
    );

    latencies.push(
      ...measured.map(
        (message) => message.latencyMs
      )
    );
  }

  assert.equal(
    latencies.length,

    CLIENT_COUNT * BALL_COUNT
  );

  const afterCalibration =
    await calibrateClock(BASE_URL);

  const clockBounds = combineClockBounds(
    beforeCalibration,
    afterCalibration
  );

  const upperLatencies = latencies.map(
    (value) => upperLatencyMs(value, clockBounds)
  );

  const average =
    upperLatencies.reduce(
      (sum, value) => sum + value,
      0
    ) / upperLatencies.length;

  const maximum =
    Math.max(...upperLatencies);

  console.table({
    clockOffsetLowerMs:
      Math.floor(clockBounds.lower),

    clockOffsetUpperMs:
      Math.ceil(clockBounds.upper),

    clockUncertaintyMs:
      Math.ceil(clockBounds.upper - clockBounds.lower),
  });

  console.table({
    connectedClients:
      connectedClients.length,

    ballsMeasured:
      BALL_COUNT,

    totalExpectedDeliveries:
      CLIENT_COUNT * BALL_COUNT,

    totalReceivedDeliveries:
      latencies.length,

    missingDeliveries: 0,

    duplicateDeliveries: 0,

    averageLatencyUpperBoundMs:
      Number(average.toFixed(2)),

    p95LatencyUpperBoundMs:
      percentile(upperLatencies, 0.95),

    maximumLatencyUpperBoundMs:
      maximum,

    withinOneSecond:
      maximum <= MAX_LATENCY_MS,
  });

  assert.ok(
    maximum <= MAX_LATENCY_MS,

    `Latency exceeded 1000ms: ${maximum}ms`
  );

  console.log(
    'Continuous 50-client fan-out: PASS'
  );

  return connectedClients;
}

async function runReconnectTest(
  connectedClients
) {
  const disconnected =
    connectedClients[0];

  const lastReceived =
    disconnected.cursor;

  disconnectClient(disconnected);

  console.log(
    `Client disconnected at seq ${lastReceived}`
  );

  const deadline =
    Date.now() + 30000;

  let latestMatch;

  while (Date.now() < deadline) {
    checkClientErrors();

    latestMatch = await getMatch();

    if (
      latestMatch.lastSeq >= lastReceived + 3
    ) {
      break;
    }

    await sleep(250);
  }

  assert.ok(
    latestMatch &&
    latestMatch.lastSeq >= lastReceived + 3,

    'Insufficient missed deliveries'
  );

  const replayWatermark =
    latestMatch.lastSeq;

  console.log(
    `Reconnecting with since=${lastReceived}`
  );

  const recovered =
    await connectClient(
      disconnected.id,

      lastReceived
    );

  await waitUntil(
    () =>
      recovered.cursor >=
        replayWatermark + 1,

    30000,

    'Ordered replay and subsequent live ball'
  );

  const expected =
    Array.from(
      {
        length:
          replayWatermark - lastReceived,
      },

      (_, index) =>
        lastReceived + index + 1
    );

  const replayed =
    recovered.messages
      .filter(
        (message) =>
          message.seq <= replayWatermark
      )
      .map(
        (message) => message.seq
      );

  assert.deepEqual(
    replayed,
    expected
  );

  console.table({
    lastReceivedBeforeDisconnect:
      lastReceived,

    latestBeforeReconnect:
      replayWatermark,

    missedBalls:
      expected.length,

    recoveredBalls:
      replayed.length,

    latestReceived:
      recovered.cursor,

    orderedReplay: true,

    subsequentLiveDelivery: true,
  });

  console.log(
    'Actual reconnect and replay: PASS'
  );
}

async function runBatchedReplayTest() {
  const match = await getMatch();

  if (match.lastSeq < 300) {
    console.log(
      '300-ball replay skipped: insufficient history'
    );

    return;
  }

  const since =
    match.lastSeq - 300;

  const target =
    match.lastSeq;

  const client =
    await connectClient(
      'batch-replay',

      since
    );

  await waitUntil(
    () => client.cursor >= target,

    15000,

    '300-ball batched replay'
  );

  const received =
    client.messages.filter(
      (message) =>
        message.seq <= target
    );

  assert.equal(
    received.length,
    300
  );

  assert.deepEqual(
    received.map(
      (message) => message.seq
    ),

    Array.from(
      { length: 300 },

      (_, index) =>
        since + index + 1
    )
  );

  console.log(
    '300-ball batched replay: PASS'
  );

  disconnectClient(client);
}

try {
  console.log(
    '\nKRIKBUZZ LIVE - WEBSOCKET CHECK\n'
  );

  console.log(
    `Backend: ${BASE_URL}`
  );

  const connectedClients =
    await runLiveLoadTest();

  await runReconnectTest(
    connectedClients
  );

  for (const client of clients) {
    disconnectClient(client);
  }

  await runBatchedReplayTest();

  checkClientErrors();

  console.log(
    '\nAll executed live WebSocket checks passed.\n'
  );
} catch (error) {
  console.error(
    '\nLive WebSocket verification failed:'
  );

  console.error(error.message);

  process.exitCode = 1;
} finally {
  for (const client of clients) {
    disconnectClient(client);
  }
}
