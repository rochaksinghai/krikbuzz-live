import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('push and chat siblings use distinct React key namespaces', () => {
  const source = readFileSync(
    new URL('../src/FanPanel.jsx', import.meta.url),
    'utf8'
  );

  assert.ok(source.includes(
    'key={`push:${matchId}:${session.user.id}`}'
  ));

  assert.ok(source.includes(
    "key={`chat:${matchId}:${session?.user?.id || 'guest'}`}"
  ));

  assert.ok(!source.includes(
    'key={`${matchId}:${session.user.id}`}'
  ));

  assert.ok(!source.includes(
    "key={`${matchId}:${session?.user?.id || 'guest'}`}"
  ));
});
