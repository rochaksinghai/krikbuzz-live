import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  deliveryKind,
  filterDeliveries,
  getRecentDeliveries,
  deliveryStatistics,
} from '../src/matchView.js';

const balls = [
  { inningsId: 'a', batterRuns: 0, totalRuns: 0, extraRuns: 0, isWicket: true },
  { inningsId: 'a', batterRuns: 4, totalRuns: 4, extraRuns: 0, isWicket: false },
  { inningsId: 'a', batterRuns: 6, totalRuns: 6, extraRuns: 0, isWicket: false },
  { inningsId: 'a', batterRuns: 0, totalRuns: 1, extraRuns: 1, isWicket: false },
  { inningsId: 'b', batterRuns: 2, totalRuns: 2, extraRuns: 0, isWicket: false },
];

test('classifies wicket, boundary, extra and normal deliveries', () => {
  assert.deepEqual(
    balls.map(deliveryKind),
    ['wicket', 'boundary', 'boundary', 'extra', 'normal']
  );
});

test('filters the commentary without changing the original feed', () => {
  assert.equal(filterDeliveries(balls, 'wicket').length, 1);
  assert.equal(filterDeliveries(balls, 'boundary').length, 2);
  assert.equal(filterDeliveries(balls, 'extra').length, 1);
  assert.equal(filterDeliveries(balls).length, 5);
  assert.equal(balls.length, 5);
});

test('only shows deliveries from the active innings', () => {
  assert.equal(getRecentDeliveries(balls, 'a').length, 4);
  assert.deepEqual(getRecentDeliveries(balls, null), []);
});

test('limits recent deliveries to the newest twelve', () => {
  const history = Array.from({ length: 20 }, (_, seq) => ({
    inningsId: 'a',
    seq,
  }));

  const recent = getRecentDeliveries(history, 'a');

  assert.equal(recent.length, 12);
  assert.equal(recent[0].seq, 8);
  assert.equal(recent.at(-1).seq, 19);
});

test('calculates recorded runs including extras', () => {
  assert.deepEqual(
    deliveryStatistics(getRecentDeliveries(balls, 'a')),
    {
      runs: 11,
      wickets: 1,
      boundaries: 2,
    }
  );
});
