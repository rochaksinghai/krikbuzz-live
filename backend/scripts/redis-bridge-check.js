import assert from 'node:assert/strict';

import {
  EventEmitter,
  once,
} from 'node:events';

import {
  randomUUID,
} from 'node:crypto';

import {
  createRedisBridge,
  normalizeRedisEvent,
} from '../src/redis/redis.bridge.js';

function createLocalEvents() {
  return {
    ball: new EventEmitter(),

    chat: new EventEmitter(),

    commentary: new EventEmitter(),
  };
}

function sleep(ms) {
  return new Promise(
    (resolve) =>
      setTimeout(resolve, ms)
  );
}

async function waitUntil(condition) {
  const deadline =
    Date.now() + 5000;

  while (
    Date.now() < deadline
  ) {
    if (condition()) {
      return;
    }

    await sleep(10);
  }

  throw new Error(
    'Redis verification timed out'
  );
}

async function receiveEvent(
  bridge,
  type,
  publish
) {
  const received = once(
    bridge.remoteEvents,
    type,
    {
      signal:
        AbortSignal.timeout(5000),
    }
  );

  publish();

  const [event] =
    await received;

  return event;
}

const url =
  'redis://127.0.0.1:6379';

// Unique test channel.
// Never broadcast test events
// to the running application.
const channel =
  `krikbuzz:smoke:${randomUUID()}`;

const localA =
  createLocalEvents();

const localB =
  createLocalEvents();

const bridgeA =
  createRedisBridge({
    url,

    channel,

    localEvents: localA,
  });

const bridgeB =
  createRedisBridge({
    url,

    channel,

    localEvents: localB,
  });

try {
  await Promise.all([
    bridgeA.start(),

    bridgeB.start(),
  ]);

  assert.equal(
    bridgeA.getStats().ready,
    true
  );

  assert.equal(
    bridgeB.getStats().ready,
    true
  );

  console.log(
    'PASS: Both Redis bridges connected'
  );

  const ball = {
    type: 'ball',

    matchId: 'redis-smoke',

    seq: 1,
  };

  const remoteBall =
    await receiveEvent(
      bridgeB,

      'ball',

      () => {
        localA.ball.emit(
          'ball',
          ball
        );
      }
    );

  assert.deepEqual(
    remoteBall,
    ball
  );

  console.log(
    'PASS: Ball event delivered from A to B'
  );

  const chat = {
    type: 'chat',

    matchId: 'redis-smoke',

    message: {
      id: randomUUID(),

      matchId: 'redis-smoke',

      userId: randomUUID(),

      name: 'Test Fan',

      text: 'Excellent delivery!',

      createdAt:
        new Date().toISOString(),
    },
  };

  const remoteChat =
    await receiveEvent(
      bridgeB,

      'chat',

      () => {
        localA.chat.emit(
          'chat',
          chat
        );
      }
    );

  assert.deepEqual(
    remoteChat,
    chat
  );

  console.log(
    'PASS: Chat event delivered from A to B'
  );

  const commentary = {
    type: 'commentary',

    matchId: 'redis-smoke',

    ballId: randomUUID(),

    seq: 1,

    commentary:
      'The batter scores one run.',
  };

  const remoteCommentary =
    await receiveEvent(
      bridgeA,

      'commentary',

      () => {
        localB.commentary.emit(
          'commentary',
          commentary
        );
      }
    );

  assert.deepEqual(
    remoteCommentary,
    commentary
  );

  console.log(
    'PASS: Commentary event delivered from B to A'
  );

  let duplicateDeliveries = 0;

  bridgeB.remoteEvents.on(
    'chat',

    () => {
      duplicateDeliveries++;
    }
  );

  localA.chat.emit(
    'chat',
    chat
  );

  await waitUntil(
    () =>
      bridgeB.getStats()
        .duplicates >= 1
  );

  assert.equal(
    duplicateDeliveries,
    0
  );

  console.log(
    'PASS: Duplicate event suppressed'
  );

  await waitUntil(
    () =>
      bridgeA.getStats()
        .ignoredSelf >= 3 &&

      bridgeB.getStats()
        .ignoredSelf >= 1
  );

  assert.equal(
    bridgeA.getStats().received,
    1
  );

  assert.equal(
    bridgeB.getStats().received,
    2
  );

  console.log(
    'PASS: Self-delivery and feedback loops prevented'
  );

  assert.equal(
    normalizeRedisEvent({
      type: 'ball',

      matchId: 'redis-smoke',

      seq: -1,
    }),

    null
  );

  console.log(
    'PASS: Invalid event rejected'
  );

  console.log(
    '\nRedis bridge A:',
    bridgeA.getStats()
  );

  console.log(
    'Redis bridge B:',
    bridgeB.getStats()
  );

  console.log(
    '\nAll Redis smoke checks passed.'
  );
} finally {
  bridgeA.close();

  bridgeB.close();
}
