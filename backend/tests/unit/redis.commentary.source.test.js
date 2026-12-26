import {
  describe,
  it,
  expect,
} from 'vitest';

import {
  normalizeRedisEvent,
  eventKey,
} from '../../src/redis/redis.bridge.js';

const event = {
  type: 'commentary',
  matchId: 'demo',
  ballId: 'ball-1',
  seq: 1,
  commentary: 'Recorded cricket delivery',
};

describe('Redis commentary source consistency', () => {
  it('preserves the Gemini source', () => {
    expect(
      normalizeRedisEvent({
        ...event,
        commentarySource: 'gemini',
      }).commentarySource
    ).toBe('gemini');
  });

  it('preserves grounded fallback source', () => {
    expect(
      normalizeRedisEvent({
        ...event,
        commentarySource: 'match-data',
      }).commentarySource
    ).toBe('match-data');
  });

  it('keeps legacy source-less events compatible', () => {
    expect(normalizeRedisEvent(event)).toEqual(event);
  });

  it('does not trust unknown commentary sources', () => {
    expect(
      normalizeRedisEvent({
        ...event,
        commentarySource: 'unknown',
      })
    ).not.toHaveProperty('commentarySource');
  });

  it('distinguishes fallback and Gemini enrichment events', () => {
    const fallback = normalizeRedisEvent({
      ...event,
      commentarySource: 'match-data',
    });

    const upgraded = normalizeRedisEvent({
      ...event,
      commentarySource: 'gemini',
    });

    expect(eventKey(fallback))
      .not.toBe(eventKey(upgraded));
  });

  it('deduplicates repeated events from the same source', () => {
    const first = normalizeRedisEvent({
      ...event,
      commentarySource: 'gemini',
    });

    const second = normalizeRedisEvent({
      ...event,
      commentarySource: 'gemini',
    });

    expect(eventKey(first)).toBe(eventKey(second));
  });
});
