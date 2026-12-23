import test from 'node:test';

import assert from 'node:assert/strict';

import {
  createECDH,
} from 'node:crypto';

import {
  readFileSync,
} from 'node:fs';

import {
  runInNewContext,
} from 'node:vm';

import {
  decodeVapidPublicKey,
  sameApplicationKey,
} from '../src/pushUtils.js';

function fixtureKey() {
  const ecdh = createECDH('prime256v1');

  ecdh.generateKeys();

  return ecdh.getPublicKey();
}

test('decodes a valid VAPID public key', () => {
  const key = fixtureKey();

  const decoded = decodeVapidPublicKey(
    key.toString('base64url')
  );

  assert.deepEqual(
    Buffer.from(decoded),
    key
  );
});

test('rejects malformed public keys', () => {
  assert.throws(
    () => decodeVapidPublicKey('invalid')
  );

  assert.throws(
    () => decodeVapidPublicKey(null)
  );
});

test('detects changed application server keys', () => {
  const first = Uint8Array.from(
    fixtureKey()
  );

  const second = Uint8Array.from(
    fixtureKey()
  );

  const subscription = {
    options: {
      applicationServerKey: first.buffer,
    },
  };

  assert.equal(
    sameApplicationKey(subscription, first),
    true
  );

  assert.equal(
    sameApplicationKey(subscription, second),
    false
  );
});

function serviceWorkerFixture() {
  const handlers = new Map();

  const notifications = [];

  const opened = [];

  const self = {
    addEventListener(name, handler) {
      handlers.set(name, handler);
    },

    location: {
      origin: 'https://example.test',
    },

    registration: {
      async showNotification(title, options) {
        notifications.push({
          title,
          options,
        });
      },
    },

    clients: {
      async matchAll() {
        return [];
      },

      async openWindow(url) {
        opened.push(url);
      },
    },
  };

  runInNewContext(
    readFileSync(
      new URL('../public/sw.js', import.meta.url),
      'utf8'
    ),

    { self, URL }
  );

  return {
    handlers,
    notifications,
    opened,
  };
}

test('displays a valid recorded wicket notification', async () => {
  const fixture = serviceWorkerFixture();

  let pending;

  fixture.handlers.get('push')({
    data: {
      json: () => ({
        type: 'wicket',
        matchId: 'demo',
        seq: 42,
        body: 'Aarav Sharma is out. India 100/3.',
      }),
    },

    waitUntil(value) {
      pending = value;
    },
  });

  await pending;

  assert.equal(
    fixture.notifications.length,
    1
  );

  assert.equal(
    fixture.notifications[0].options.tag,
    'wicket-demo-42'
  );
});

test('rejects malformed push events', async () => {
  const fixture = serviceWorkerFixture();

  let pending;

  fixture.handlers.get('push')({
    data: {
      json: () => ({
        type: 'invalid',
        seq: -1,
      }),
    },

    waitUntil(value) {
      pending = value;
    },
  });

  await pending;

  assert.equal(
    fixture.notifications.length,
    0
  );
});

test('notification clicks only open the local match', async () => {
  const fixture = serviceWorkerFixture();

  let pending;

  fixture.handlers.get('notificationclick')({
    notification: {
      close() {},

      data: {
        url: 'https://untrusted.example/',
      },
    },

    waitUntil(value) {
      pending = value;
    },
  });

  await pending;

  assert.deepEqual(
    fixture.opened,
    ['/']
  );
});
