import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createOfflineSnapshot,
  saveOfflineSnapshot,
  SNAPSHOT_KEY,
} from '../src/offlineSnapshot.js';

function fixture() {
  return {
    id: 'demo',
    title: 'India vs Australia',
    currentCycle: 1,
    currentInnings: 2,
    lastSeq: 120,
    oversLimit: 20,

    teams: [
      { id: 'india', name: 'India' },
      { id: 'australia', name: 'Australia' },
    ],

    activeInnings: {
      id: 'innings-2',
      battingTeamId: 'india',
      bowlingTeamId: 'australia',
      targetRuns: 160,

      scoreboard: {
        runs: 100,
        wickets: 3,
        legalBalls: 63,
        runRate: 9.52,
      },
    },
  };
}

function memoryStorage() {
  const data = new Map();

  return {
    getItem: (key) =>
      data.get(key) ?? null,

    setItem: (key, value) =>
      data.set(key, value),
  };
}

test('preserves exact recorded score', () => {
  const result = createOfflineSnapshot(
    fixture()
  );

  assert.equal(result.runs, 100);
  assert.equal(result.wickets, 3);
  assert.equal(result.overs, '10.3');
  assert.equal(result.asOfSeq, 120);
  assert.equal(result.remainingRuns, 60);
  assert.equal(result.remainingBalls, 57);
});

test('uses newer delivery from same innings', () => {
  const result = createOfflineSnapshot(
    fixture(),
    [{
      inningsId: 'innings-2',
      seq: 121,
      scoreboard: {
        runs: 104,
        wickets: 3,
        legalBalls: 64,
        runRate: 9.75,
      },
    }]
  );

  assert.equal(result.runs, 104);
  assert.equal(result.asOfSeq, 121);
  assert.equal(result.overs, '10.4');
});

test('ignores delivery from another innings', () => {
  const result = createOfflineSnapshot(
    fixture(),
    [{
      inningsId: 'innings-3',
      seq: 121,
    }]
  );

  assert.equal(result.asOfSeq, 120);
  assert.equal(result.runs, 100);
});

test('does not overwrite newer saved score', () => {
  const storage = memoryStorage();

  assert.equal(
    saveOfflineSnapshot(
      fixture(),
      [],
      storage
    ),
    true
  );

  const older = {
    ...fixture(),
    lastSeq: 119,
  };

  assert.equal(
    saveOfflineSnapshot(
      older,
      [],
      storage
    ),
    false
  );

  assert.equal(
    JSON.parse(
      storage.getItem(SNAPSHOT_KEY)
    ).asOfSeq,
    120
  );
});

test('does not persist authentication data', () => {
  const snapshot = createOfflineSnapshot({
    ...fixture(),
    token: 'private-token',
    email: 'private@example.com',
  });

  assert.equal(snapshot.token, undefined);
  assert.equal(snapshot.email, undefined);
});

test('handles unavailable browser storage', () => {
  const storage = {
    getItem() {
      throw new Error('Storage denied');
    },
  };

  assert.equal(
    saveOfflineSnapshot(
      fixture(),
      [],
      storage
    ),
    false
  );
});

test('rejects incomplete match data', () => {
  assert.equal(
    createOfflineSnapshot(null),
    null
  );
});

test('recovers corrupt saved data', () => {
  const storage = memoryStorage();

  storage.setItem(
    SNAPSHOT_KEY,
    'invalid-json'
  );

  assert.equal(
    saveOfflineSnapshot(
      fixture(),
      [],
      storage
    ),
    true
  );
});
