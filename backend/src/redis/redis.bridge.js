import { EventEmitter } from 'node:events';

import { randomUUID } from 'node:crypto';

import { createClient } from 'redis';

import {
  simulatorEvents,
} from '../simulator/simulator.events.js';

import {
  chatEvents,
} from '../chat/chat.events.js';

import {
  commentaryEvents,
} from '../ai/commentary.events.js';

const DEFAULT_CHANNEL =
  'krikbuzz:match-events:v1';

const EVENT_TYPES = [
  'ball',
  'chat',
  'commentary',
];

const MAX_EVENT_BYTES =
  32 * 1024;

const MAX_SEEN_EVENTS =
  4096;

function validMatchId(value) {
  return (
    typeof value === 'string' &&
    /^[a-zA-Z0-9_-]{1,50}$/.test(
      value
    )
  );
}

function validIdentifier(value) {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 100
  );
}

function validSequence(value) {
  return (
    Number.isInteger(value) &&
    value > 0 &&
    value <= 2147483647
  );
}

export function normalizeRedisEvent(event) {
  if (
    !event ||
    !EVENT_TYPES.includes(event.type) ||
    !validMatchId(event.matchId)
  ) {
    return null;
  }

  const matchId = event.matchId;

  if (event.type === 'ball') {
    if (!validSequence(event.seq)) {
      return null;
    }

    // Redis carries a notification only.
    // Full ball data is retrieved from PostgreSQL.
    return {
      type: 'ball',

      matchId,

      seq: event.seq,
    };
  }

  if (event.type === 'chat') {
    const message = event.message;

    if (
      !message ||
      message.matchId !== matchId ||
      !validIdentifier(message.id) ||
      !validIdentifier(message.userId) ||
      typeof message.name !== 'string' ||
      message.name.length < 1 ||
      message.name.length > 100 ||
      typeof message.text !== 'string' ||
      message.text.trim().length < 1 ||
      message.text.length > 500
    ) {
      return null;
    }

    const createdAt =
      new Date(message.createdAt);

    if (
      !Number.isFinite(
        createdAt.getTime()
      )
    ) {
      return null;
    }

    return {
      type: 'chat',

      matchId,

      message: {
        id: message.id,

        matchId,

        userId: message.userId,

        name: message.name,

        text: message.text,

        createdAt:
          createdAt.toISOString(),
      },
    };
  }

  if (
    !validIdentifier(event.ballId) ||
    !validSequence(event.seq) ||
    typeof event.commentary !== 'string' ||
    event.commentary.trim().length < 1 ||
    event.commentary.length > 500
  ) {
    return null;
  }

  return {
    type: 'commentary',

    matchId,

    ballId: event.ballId,

    seq: event.seq,

    commentary: event.commentary,

    ...(
      ['gemini', 'match-data'].includes(event.commentarySource)
        ? { commentarySource: event.commentarySource }
        : {}
    ),
  };
}

export function eventKey(event) {
  if (event.type === 'ball') {
    return (
      `ball:${event.matchId}:${event.seq}`
    );
  }

  if (event.type === 'chat') {
    return (
      `chat:${event.matchId}:${event.message.id}`
    );
  }

  return (
    `commentary:${event.matchId}:${event.ballId}:` +
    (event.commentarySource ?? 'legacy')
  );
}

export function createRedisBridge({
  url,

  channel = DEFAULT_CHANNEL,

  localEvents = {
    ball: simulatorEvents,
    chat: chatEvents,
    commentary: commentaryEvents,
  },

  onError = () => {
    console.warn(
      '[Redis] Event transport unavailable'
    );
  },
} = {}) {
  if (!url) {
    throw new Error(
      'Redis connection URL is required'
    );
  }

  const instanceId =
    randomUUID();

  const remoteEvents =
    new EventEmitter();

  const seenEvents =
    new Set();

  const listeners =
    new Map();

  const stats = {
    published: 0,

    received: 0,

    ignoredSelf: 0,

    duplicates: 0,

    invalid: 0,

    dropped: 0,
  };

  let started = false;

  let closed = false;

  let startPromise = null;

  const publisher = createClient({
    url,

    disableOfflineQueue: true,

    commandsQueueMaxLength: 1000,

    socket: {
      connectTimeout: 3000,

      reconnectStrategy(retries) {
        if (
          closed ||
          (!started && retries >= 2)
        ) {
          return false;
        }

        return Math.min(
          250 * 2 ** Math.min(
            retries,
            5
          ),
          5000
        );
      },
    },
  });

  const subscriber =
    publisher.duplicate();

  publisher.on('error', onError);

  subscriber.on('error', onError);

  function rememberEvent(key) {
    if (seenEvents.has(key)) {
      return false;
    }

    seenEvents.add(key);

    if (
      seenEvents.size >
      MAX_SEEN_EVENTS
    ) {
      seenEvents.delete(
        seenEvents.values().next().value
      );
    }

    return true;
  }

  function receive(raw) {
    if (closed) return;

    try {
      if (
        typeof raw !== 'string' ||
        Buffer.byteLength(raw) >
          MAX_EVENT_BYTES
      ) {
        stats.invalid++;

        return;
      }

      const envelope =
        JSON.parse(raw);

      if (
        envelope?.version !== 1 ||
        !validIdentifier(
          envelope.instanceId
        )
      ) {
        stats.invalid++;

        return;
      }

      if (
        envelope.instanceId ===
        instanceId
      ) {
        stats.ignoredSelf++;

        return;
      }

      const event =
        normalizeRedisEvent(
          envelope.event
        );

      if (!event) {
        stats.invalid++;

        return;
      }

      if (
        !rememberEvent(
          eventKey(event)
        )
      ) {
        stats.duplicates++;

        return;
      }

      stats.received++;

      // Remote messages never enter
      // the original local event emitters.
      // This prevents Redis feedback loops.
      remoteEvents.emit(
        event.type,
        event
      );
    } catch (error) {
      stats.invalid++;

      onError(error);
    }
  }

  function forward(event) {
    if (closed || !started) {
      return;
    }

    const normalized =
      normalizeRedisEvent(event);

    if (!normalized) {
      stats.invalid++;

      return;
    }

    if (!publisher.isReady) {
      stats.dropped++;

      return;
    }

    const payload = JSON.stringify({
      version: 1,

      instanceId,

      event: normalized,
    });

    if (
      Buffer.byteLength(payload) >
      MAX_EVENT_BYTES
    ) {
      stats.invalid++;

      return;
    }

    // Never wait for Redis on the
    // simulator or request execution path.
    void publisher
      .publish(
        channel,
        payload
      )
      .then(() => {
        stats.published++;
      })
      .catch((error) => {
        stats.dropped++;

        onError(error);
      });
  }

  function close() {
    if (closed) {
      return;
    }

    closed = true;

    started = false;

    for (
      const [type, handler]
      of listeners
    ) {
      localEvents[type].off(
        type,
        handler
      );
    }

    listeners.clear();

    if (subscriber.isOpen) {
      subscriber.destroy();
    }

    if (publisher.isOpen) {
      publisher.destroy();
    }

    remoteEvents.removeAllListeners();

    seenEvents.clear();
  }

  function start() {
    if (closed) {
      return Promise.reject(
        new Error(
          'Redis bridge has been closed'
        )
      );
    }

    if (startPromise) {
      return startPromise;
    }

    startPromise = (async () => {
      try {
        await Promise.all([
          publisher.connect(),

          subscriber.connect(),
        ]);

        await subscriber.subscribe(
          channel,
          receive
        );

        if (closed) {
          throw new Error(
            'Redis bridge closed during startup'
          );
        }

        for (const type of EVENT_TYPES) {
          const handler = (event) => {
            forward(event);
          };

          localEvents[type].on(
            type,
            handler
          );

          listeners.set(
            type,
            handler
          );
        }

        started = true;
      } catch (error) {
        close();

        throw error;
      }
    })();

    return startPromise;
  }

  return {
    start,

    close,

    remoteEvents,

    getStats() {
      return {
        ...stats,

        ready: Boolean(
          started &&
          publisher.isReady &&
          subscriber.isReady
        ),
      };
    },
  };
}
