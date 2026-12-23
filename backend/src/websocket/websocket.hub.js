import {
  WebSocket,
  WebSocketServer,
} from 'ws';

import {
  getMatch,
  getMatchBalls,
} from '../services/match.service.js';

import {
  simulatorEvents,
} from '../simulator/simulator.events.js';

import {
  chatEvents,
} from '../chat/chat.events.js';

import {
  commentaryEvents,
} from '../ai/commentary.events.js';

const REPLAY_BATCH_SIZE = 256;

const POLL_INTERVAL_MS = 200;

const HEARTBEAT_INTERVAL_MS = 30000;

const MAX_BUFFERED_BYTES = 4 * 1024 * 1024;

const MAX_SEQUENCE = 2147483647;

function yieldToEventLoop() {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

function parseConnectionRequest(request) {
  const url = new URL(
    request.url,
    'http://localhost'
  );

  if (url.pathname !== '/ws') {
    return {
      error: 404,
    };
  }

  const matchId =
    url.searchParams.get('matchId');

  const rawSince =
    url.searchParams.get('since') ?? '0';

  if (
    !matchId ||
    !/^[a-zA-Z0-9_-]{1,50}$/.test(matchId)
  ) {
    return {
      error: 400,
    };
  }

  if (
    url.searchParams.getAll('matchId').length !== 1 ||
    url.searchParams.getAll('since').length > 1 ||
    !/^\d+$/.test(rawSince)
  ) {
    return {
      error: 400,
    };
  }

  const since = Number(rawSince);

  if (
    !Number.isSafeInteger(since) ||
    since < 0 ||
    since > MAX_SEQUENCE
  ) {
    return {
      error: 400,
    };
  }

  return {
    matchId,
    since,
  };
}

function rejectUpgrade(socket, status) {
  if (socket.destroyed) {
    return;
  }

  const reasons = {
    400: 'Bad Request',
    404: 'Not Found',
    409: 'Conflict',
    500: 'Internal Server Error',
    503: 'Service Unavailable',
  };

  const reason =
    reasons[status] ?? 'Bad Request';

  socket.end(
    `HTTP/1.1 ${status} ${reason}\r\n` +
    'Connection: close\r\n' +
    'Content-Length: 0\r\n\r\n'
  );
}

export function attachWebSocketHub(
  server,
  {
    loadMatch = getMatch,
    loadBalls = getMatchBalls,

    events = simulatorEvents,

    remoteEvents = null,

    onError = (error) => {
      console.error(
        '[WebSocket]',
        error.code || error.message
      );
    },
  } = {}
) {
  const wss = new WebSocketServer({
    noServer: true,

    clientTracking: true,

    maxPayload: 16 * 1024,

    perMessageDeflate: false,
  });

  const rooms = new Map();

  const pendingUpgrades = new Set();

  let closing = false;

  let closePromise = null;

  function isRoomActive(room) {
    return (
      !closing &&
      rooms.get(room.matchId) === room
    );
  }

  function isClientActive(state) {
    return (
      !closing &&
      state.socket.readyState === WebSocket.OPEN
    );
  }

  function getOrCreateRoom(
    matchId,
    lastSeq
  ) {
    let room = rooms.get(matchId);

    if (!room) {
      room = {
        matchId,

        cursor: lastSeq,

        clients: new Set(),

        pendingReads: new Map(),

        pumping: false,
      };

      rooms.set(matchId, room);
    }

    return room;
  }

  function removeClient(room, state) {
    state.ready = false;

    room.clients.delete(state);

    if (
      room.clients.size === 0 &&
      rooms.get(room.matchId) === room
    ) {
      rooms.delete(room.matchId);
    }
  }

  function sendBall(
    state,
    ball,
    serialized
  ) {
    if (!isClientActive(state)) {
      return false;
    }

    // Suppress duplicates during replay and live delivery.
    if (ball.seq <= state.cursor) {
      return true;
    }

    // Never deliver a higher sequence over a missing ball.
    if (ball.seq !== state.cursor + 1) {
      state.socket.terminate();
      return false;
    }

    if (
      state.socket.bufferedAmount +
        Buffer.byteLength(serialized) >
      MAX_BUFFERED_BYTES
    ) {
      // A slow client can reconnect using its last received seq.
      state.socket.terminate();
      return false;
    }

    try {
      state.socket.send(
        serialized,
        (error) => {
          if (error) {
            state.socket.terminate();
          }
        }
      );

      state.cursor = ball.seq;

      return true;
    } catch (error) {
      state.socket.terminate();

      onError(error);

      return false;
    }
  }

  function readBatch(room, since) {
    // Clients replaying the same cursor share an in-flight read.
    const existing =
      room.pendingReads.get(since);

    if (existing) {
      return existing;
    }

    const pending = Promise.resolve()
      .then(() => loadBalls(
        room.matchId,
        since,
        REPLAY_BATCH_SIZE
      ));

    room.pendingReads.set(
      since,
      pending
    );

    const cleanup = () => {
      if (
        room.pendingReads.get(since) === pending
      ) {
        room.pendingReads.delete(since);
      }
    };

    pending.then(
      cleanup,
      cleanup
    );

    return pending;
  }

  async function replayClient(room, state) {
    try {
      while (
        isRoomActive(room) &&
        isClientActive(state) &&
        state.cursor < room.cursor
      ) {
        const balls = await readBatch(
          room,
          state.cursor
        );

        if (
          !isRoomActive(room) ||
          !isClientActive(state)
        ) {
          return;
        }

        if (balls.length === 0) {
          throw new Error(
            'Replay sequence unexpectedly missing'
          );
        }

        for (const ball of balls) {
          const serialized =
            JSON.stringify(ball);

          if (
            !sendBall(
              state,
              ball,
              serialized
            )
          ) {
            return;
          }
        }

        await yieldToEventLoop();
      }

      if (
        isRoomActive(room) &&
        isClientActive(state)
      ) {
        // This transition is synchronous. No live broadcast
        // can interleave between the cursor check and ready=true.
        state.ready = true;
      }
    } catch (error) {
      if (!closing) {
        onError(error);
      }

      state.socket.terminate();
    }
  }

  async function pumpRoom(room) {
    if (
      !isRoomActive(room) ||
      room.pumping
    ) {
      return;
    }

    room.pumping = true;

    try {
      while (isRoomActive(room)) {
        const balls = await readBatch(
          room,
          room.cursor
        );

        if (!isRoomActive(room)) {
          return;
        }

        if (balls.length === 0) {
          break;
        }

        for (const ball of balls) {
          if (
            ball.seq !== room.cursor + 1
          ) {
            throw new Error(
              'Non-contiguous database sequence'
            );
          }

          const serialized =
            JSON.stringify(ball);

          for (const state of room.clients) {
            if (state.ready) {
              sendBall(
                state,
                ball,
                serialized
              );
            }
          }

          room.cursor = ball.seq;
        }

        if (
          balls.length < REPLAY_BATCH_SIZE
        ) {
          break;
        }

        await yieldToEventLoop();
      }
    } catch (error) {
      if (!closing) {
        onError(error);
      }
    } finally {
      room.pumping = false;
    }
  }

  function onCommittedBall(event) {
    if (
      !event ||
      event.type !== 'ball'
    ) {
      return;
    }

    const room =
      rooms.get(event.matchId);

    if (room) {
      void pumpRoom(room);
    }
  }

  function onCommittedChat(event) {
    if (
      event?.type !== 'chat' &&
      event?.type !== 'commentary'
    ) {
      return;
    }

    const room = rooms.get(event.matchId);

    if (!room || closing) return;

    const serialized = JSON.stringify(event);

    for (const state of room.clients) {
      if (!isClientActive(state)) continue;

      if (
        state.socket.bufferedAmount +
          Buffer.byteLength(serialized) >
        MAX_BUFFERED_BYTES
      ) {
        state.socket.terminate();
        continue;
      }

      try {
        state.socket.send(
          serialized,
          (error) => {
            if (error) {
              state.socket.terminate();
            }
          }
        );
      } catch {
        state.socket.terminate();
      }
    }
  }

  function registerClient(
    socket,
    subscription,
    match
  ) {
    const room = getOrCreateRoom(
      subscription.matchId,
      match.lastSeq
    );

    const state = {
      socket,

      cursor: subscription.since,

      ready: false,

      alive: true,
    };

    room.clients.add(state);

    socket.on('pong', () => {
      state.alive = true;
    });

    socket.on('error', () => {
      socket.terminate();
    });

    socket.once('close', () => {
      removeClient(room, state);
    });

    void replayClient(
      room,
      state
    );

    void pumpRoom(room);
  }

  async function onUpgrade(
    request,
    socket,
    head
  ) {
    socket.on('error', () => {
      socket.destroy();
    });

    if (closing) {
      rejectUpgrade(socket, 503);

      return;
    }

    pendingUpgrades.add(socket);

    try {
      const subscription =
        parseConnectionRequest(request);

      if (subscription.error) {
        rejectUpgrade(
          socket,
          subscription.error
        );

        return;
      }

      const match = await loadMatch(
        subscription.matchId
      );

      if (
        closing ||
        socket.destroyed
      ) {
        socket.destroy();

        return;
      }

      if (
        subscription.since > match.lastSeq
      ) {
        rejectUpgrade(socket, 409);

        return;
      }

      wss.handleUpgrade(
        request,
        socket,
        head,
        (websocket) => {
          registerClient(
            websocket,
            subscription,
            match
          );
        }
      );
    } catch (error) {
      if (
        error.status === 404 ||
        error.statusCode === 404
      ) {
        rejectUpgrade(socket, 404);
      } else {
        onError(error);

        rejectUpgrade(socket, 500);
      }
    } finally {
      pendingUpgrades.delete(socket);
    }
  }

  server.on(
    'upgrade',
    onUpgrade
  );

  events.on(
    'ball',
    onCommittedBall
  );

  chatEvents.on('chat', onCommittedChat);

  commentaryEvents.on(
    'commentary',
    onCommittedChat
  );

  remoteEvents?.on(
    'ball',
    onCommittedBall
  );

  remoteEvents?.on(
    'chat',
    onCommittedChat
  );

  remoteEvents?.on(
    'commentary',
    onCommittedChat
  );

  wss.on('error', onError);

  // Polling is a recovery path for missed notifications.
  // It also observes balls committed by another backend process.
  const pollingTimer = setInterval(() => {
    for (const room of rooms.values()) {
      void pumpRoom(room);
    }
  }, POLL_INTERVAL_MS);

  pollingTimer.unref();

  const heartbeatTimer = setInterval(() => {
    for (const room of rooms.values()) {
      for (const state of room.clients) {
        if (!state.alive) {
          state.socket.terminate();

          continue;
        }

        if (!isClientActive(state)) {
          continue;
        }

        state.alive = false;

        try {
          state.socket.ping();
        } catch {
          state.socket.terminate();
        }
      }
    }
  }, HEARTBEAT_INTERVAL_MS);

  heartbeatTimer.unref();

  function getStats() {
    let clients = 0;

    for (const room of rooms.values()) {
      clients += room.clients.size;
    }

    return {
      rooms: rooms.size,
      clients,
    };
  }

  function close() {
    if (closePromise) {
      return closePromise;
    }

    closing = true;

    clearInterval(pollingTimer);

    clearInterval(heartbeatTimer);

    remoteEvents?.off(
      'ball',
      onCommittedBall
    );

    remoteEvents?.off(
      'chat',
      onCommittedChat
    );

    remoteEvents?.off(
      'commentary',
      onCommittedChat
    );

    chatEvents.off('chat', onCommittedChat);

    commentaryEvents.off(
      'commentary',
      onCommittedChat
    );

    events.off(
      'ball',
      onCommittedBall
    );

    server.off(
      'upgrade',
      onUpgrade
    );

    for (const socket of pendingUpgrades) {
      socket.destroy();
    }

    pendingUpgrades.clear();

    for (const socket of wss.clients) {
      socket.terminate();
    }

    rooms.clear();

    closePromise = new Promise((resolve) => {
      wss.close(() => {
        resolve();
      });
    });

    return closePromise;
  }

  return {
    close,
    getStats,
  };
}