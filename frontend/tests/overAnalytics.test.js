import test from 'node:test';
import assert from 'node:assert/strict';

import { getCompletedOvers } from '../src/overAnalytics.js';

function end(over, runs, wickets = 0, inningsId = 'a') {
  return {
    inningsId,
    overNumber: over - 1,
    isLegal: true,
    scoreboard: {
      legalBalls: over * 6,
      runs,
      wickets,
    },
  };
}

test('uses authoritative score differences including extras', () => {
  assert.deepEqual(
    getCompletedOvers([
      end(1, 13, 1),
      end(2, 22, 1),
      end(3, 30, 2),
    ], 'a'),
    [
      { over: 1, runs: 13, wickets: 1 },
      { over: 2, runs: 9, wickets: 0 },
      { over: 3, runs: 8, wickets: 1 },
    ]
  );
});

test('does not mislabel incomplete or missing overs', () => {
  assert.deepEqual(
    getCompletedOvers([
      end(3, 23),
      end(4, 31),
      end(6, 46),
      {
        ...end(7, 50),
        scoreboard: {
          legalBalls: 39,
          runs: 50,
          wickets: 0,
        },
      },
    ], 'a'),
    [{ over: 4, runs: 8, wickets: 0 }]
  );
});

test('ignores illegal deliveries after the over boundary', () => {
  assert.deepEqual(
    getCompletedOvers([
      end(1, 10),
      {
        ...end(1, 11),
        isLegal: false,
        overNumber: 1,
      },
      end(2, 18),
    ], 'a'),
    [
      { over: 1, runs: 10, wickets: 0 },
      { over: 2, runs: 8, wickets: 0 },
    ]
  );
});

test('handles a maiden over and wicket at zero runs', () => {
  assert.deepEqual(
    getCompletedOvers([end(1, 0, 1)], 'a'),
    [{ over: 1, runs: 0, wickets: 1 }]
  );
});

test('isolates innings and sorts without mutating history', () => {
  const balls = [
    end(2, 21),
    end(1, 99, 0, 'b'),
    end(1, 12),
  ];

  const before = structuredClone(balls);

  assert.deepEqual(
    getCompletedOvers(balls, 'a'),
    [
      { over: 1, runs: 12, wickets: 0 },
      { over: 2, runs: 9, wickets: 0 },
    ]
  );

  assert.deepEqual(balls, before);
});

test('limits to six latest fully known completed overs', () => {
  const balls = Array.from(
    { length: 9 },
    (_, i) => end(i + 1, (i + 1) * 7)
  );

  assert.deepEqual(
    getCompletedOvers(balls, 'a').map(x => x.over),
    [4, 5, 6, 7, 8, 9]
  );
});

test('empty history and invalid snapshots do not invent data', () => {
  assert.deepEqual(getCompletedOvers([], 'a'), []);

  assert.deepEqual(
    getCompletedOvers([end(1, 4)], null),
    []
  );

  assert.deepEqual(
    getCompletedOvers([
      end(1, -1),
      end(2, 6),
    ], 'a'),
    []
  );
});
