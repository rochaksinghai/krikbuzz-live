import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';

const sleep = (ms) =>
  new Promise((resolve) => setTimeout(resolve, ms));

async function runWorker() {
  const channel = process.argv[3];

  const {
    createRedisBridge,
  } = await import('../src/redis/redis.bridge.js');

  const {
    attachWebSocketHub,
  } = await import('../src/websocket/websocket.hub.js');

  const {
    chatEvents,
  } = await import('../src/chat/chat.events.js');

  const {
    commentaryEvents,
  } = await import('../src/ai/commentary.events.js');

  const bridge = createRedisBridge({
    url: 'redis://127.0.0.1:6379',
    channel,
  });

  const server = createServer((_req, res) => {
    res.end('Redis WebSocket test worker');
  });

  const hub = attachWebSocketHub(server, {
    remoteEvents: bridge.remoteEvents,

    loadMatch: async () => ({
      lastSeq: 0,
    }),

    loadBalls: async () => [],
  });

  let closing = false;

  async function close() {
    if (closing) return;

    closing = true;

    await hub.close();

    bridge.close();

    if (server.listening) {
      await new Promise((resolve) => {
        server.close(resolve);
      });
    }

    if (process.connected) {
      process.disconnect();
    }
  }

  try {
    await bridge.start();

    await new Promise((resolve) => {
      server.listen(0, '127.0.0.1', resolve);
    });

    process.on('disconnect', () => {
      void close();
    });

    process.on('message', (message) => {
      if (message.type === 'publish') {
        const event = message.event;

        if (event.type === 'chat') {
          chatEvents.emit('chat', event);
        }

        if (event.type === 'commentary') {
          commentaryEvents.emit('commentary', event);
        }
      }

      if (message.type === 'stats') {
        process.send?.({
          type: 'stats',
          stats: bridge.getStats(),
        });
      }

      if (message.type === 'stop') {
        void close();
      }
    });

    process.send?.({
      type: 'ready',
      port: server.address().port,
      pid: process.pid,
    });
  } catch (error) {
    await close();

    throw error;
  }
}

async function runCheck() {
  const channel =
    `krikbuzz:ws-smoke:${randomUUID()}`;

  const matchId =
    `test-${randomUUID()}`;

  const otherMatchId =
    `other-${randomUUID()}`;

  const workers = [];

  const clients = [];

  const errors = [];

  let stopping = false;

  async function waitUntil(condition, timeout = 5000) {
    const deadline = Date.now() + timeout;

    while (Date.now() < deadline) {
      if (errors.length) throw errors[0];

      if (condition()) return;

      await sleep(10);
    }

    throw new Error('Distributed test timed out');
  }

  function startWorker() {
    const child = fork(
      fileURLToPath(import.meta.url),

      ['--worker', channel],

      {
        env: {
          ...process.env,
          NODE_ENV: 'test',
        },

        stdio: [
          'ignore',
          'inherit',
          'inherit',
          'ipc',
        ],
      }
    );

    const worker = {
      child,
      ready: null,
      stats: null,
    };

    workers.push(worker);

    child.on('message', (message) => {
      if (message.type === 'ready') {
        worker.ready = message;
      }

      if (message.type === 'stats') {
        worker.stats = message.stats;
      }
    });

    child.on('error', (error) => {
      errors.push(error);
    });

    child.on('exit', (code) => {
      if (!stopping) {
        errors.push(
          new Error(`Worker exited: ${code}`)
        );
      }
    });

    return worker;
  }

  async function connect(worker, selectedMatch) {
    const socket = new WebSocket(
      `ws://127.0.0.1:${worker.ready.port}/ws?matchId=${selectedMatch}&since=0`
    );

    const client = {
      socket,
      events: [],
    };

    clients.push(client);

    socket.on('error', (error) => {
      errors.push(error);
    });

    socket.on('message', (raw) => {
      client.events.push(
        JSON.parse(raw.toString())
      );
    });

    await once(socket, 'open', {
      signal: AbortSignal.timeout(5000),
    });

    return client;
  }

  const eventsOf = (client, type) =>
    client.events.filter(
      (event) => event.type === type
    );

  try {
    const workerA = startWorker();

    const workerB = startWorker();

    await waitUntil(
      () => workerA.ready && workerB.ready,
      10000
    );

    assert.notEqual(
      workerA.ready.pid,
      workerB.ready.pid
    );

    console.log(
      'PASS: Two independent backend worker processes'
    );

    const [clientA, clientB, otherClient] =
      await Promise.all([
        connect(workerA, matchId),
        connect(workerB, matchId),
        connect(workerB, otherMatchId),
      ]);

    const chat = {
      type: 'chat',
      matchId,

      message: {
        id: randomUUID(),
        matchId,
        userId: randomUUID(),
        name: 'Test Fan',
        text: 'Excellent delivery!',
        createdAt: new Date().toISOString(),
      },
    };

    workerA.child.send({
      type: 'publish',
      event: chat,
    });

    await waitUntil(
      () =>
        eventsOf(clientA, 'chat').length === 1 &&
        eventsOf(clientB, 'chat').length === 1
    );

    assert.deepEqual(
      eventsOf(clientB, 'chat')[0],
      chat
    );

    console.log(
      'PASS: Chat delivered from process A to process B'
    );

    const commentary = {
      type: 'commentary',
      matchId,
      ballId: randomUUID(),
      seq: 1,
      commentary: 'The batter scores one run.',
    };

    workerB.child.send({
      type: 'publish',
      event: commentary,
    });

    await waitUntil(
      () =>
        eventsOf(clientA, 'commentary').length === 1 &&
        eventsOf(clientB, 'commentary').length === 1
    );

    assert.deepEqual(
      eventsOf(clientA, 'commentary')[0],
      commentary
    );

    console.log(
      'PASS: Commentary delivered from process B to process A'
    );

    await sleep(300);

    assert.deepEqual(otherClient.events, []);

    console.log(
      'PASS: Match-specific subscription isolation'
    );

    assert.equal(
      eventsOf(clientA, 'chat').length,
      1
    );

    assert.equal(
      eventsOf(clientB, 'commentary').length,
      1
    );

    console.log(
      'PASS: No self-delivery duplicates'
    );

    workerA.child.send({
      type: 'publish',
      event: chat,
    });

    await waitUntil(
      () => eventsOf(clientA, 'chat').length === 2
    );

    await sleep(500);

    assert.equal(
      eventsOf(clientB, 'chat').length,
      1
    );

    workerA.child.send({ type: 'stats' });

    workerB.child.send({ type: 'stats' });

    await waitUntil(
      () => workerA.stats && workerB.stats
    );

    assert.ok(workerB.stats.duplicates >= 1);

    assert.equal(workerA.stats.received, 1);
    assert.equal(workerB.stats.received, 1);

    assert.equal(workerA.stats.dropped, 0);
    assert.equal(workerB.stats.dropped, 0);

    console.log(
      'PASS: Duplicate Redis chat event suppressed'
    );

    console.log(
      'PASS: No Redis feedback loop'
    );

    console.log('Worker A:', workerA.stats);
    console.log('Worker B:', workerB.stats);

    console.log(
      'All distributed WebSocket checks passed.'
    );
  } finally {
    stopping = true;

    for (const client of clients) {
      client.socket.terminate();
    }

    for (const { child } of workers) {
      if (child.connected) {
        child.send({ type: 'stop' });
      }
    }

    const deadline = Date.now() + 3000;

    while (
      workers.some(
        ({ child }) =>
          child.exitCode === null &&
          child.signalCode === null
      ) &&
      Date.now() < deadline
    ) {
      await sleep(50);
    }

    for (const { child } of workers) {
      if (
        child.exitCode === null &&
        child.signalCode === null
      ) {
        child.kill();
      }
    }
  }
}

if (process.argv[2] === '--worker') {
  await runWorker();
} else {
  await runCheck();
}
