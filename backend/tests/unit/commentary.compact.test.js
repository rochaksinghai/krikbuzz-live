import {
  describe,
  it,
  expect,
  vi,
} from 'vitest';

import {
  generateCompactCommentaryBatch,
  MAX_COMPACT_BATCH_SIZE,
} from '../../src/ai/commentary.compact.service.js';

import {
  buildCommentaryOptions,
} from '../../src/ai/commentary.service.js';

function ball(seq, overrides = {}) {
  return {
    id: `ball-${seq}`,
    matchId: 'demo',
    seq,
    batterName: 'Aarav Sharma',
    bowlerName: 'James Clark',
    batterRuns: 4,
    extraRuns: 0,
    extraType: 'none',
    totalRuns: 4,
    isLegal: true,
    isWicket: false,
    scoreRuns: seq * 4,
    scoreWickets: 0,
    ...overrides,
  };
}

function provider(choices) {
  return async () => ({
    blocked: false,
    data: { choices },
  });
}

describe('Compact Gemini commentary batches', () => {
  it('processes 216 deliveries with one provider request', async () => {
    const balls = Array.from(
      { length: 216 },
      (_, index) => ball(index + 1)
    );

    const generate = vi.fn(
      provider(balls.map(x => x.seq % 3))
    );

    const results =
      await generateCompactCommentaryBatch(
        balls,
        generate
      );

    expect(generate).toHaveBeenCalledTimes(1);
    expect(results).toHaveLength(216);

    expect(generate.mock.calls[0][0].input.deliveries)
      .toHaveLength(216);

    for (let index = 0; index < balls.length; index++) {
      expect(results[index].ballId)
        .toBe(balls[index].id);

      expect(results[index].seq)
        .toBe(balls[index].seq);

      expect(buildCommentaryOptions(balls[index]))
        .toContain(results[index].commentary);
    }
  });

  it('retains recorded wicket facts', async () => {
    const wicket = ball(1, {
      batterRuns: 0,
      totalRuns: 0,
      isWicket: true,
      wicketType: 'bowled',
      dismissedPlayerName: 'Aarav Sharma',
      scoreRuns: 18,
      scoreWickets: 1,
    });

    const results =
      await generateCompactCommentaryBatch(
        [wicket],
        provider([1])
      );

    expect(results[0].commentary)
      .toContain('18/1');

    expect(results[0].commentary)
      .toContain('bowled');
  });

  it('does not contact the provider for an empty batch', async () => {
    const generate = vi.fn();

    await expect(
      generateCompactCommentaryBatch([], generate)
    ).resolves.toEqual([]);

    expect(generate).not.toHaveBeenCalled();
  });

  it('rejects batches above the configured maximum', async () => {
    const balls = Array.from(
      { length: MAX_COMPACT_BATCH_SIZE + 1 },
      (_, index) => ball(index + 1)
    );

    await expect(
      generateCompactCommentaryBatch(balls)
    ).rejects.toThrow();
  });

  it('rejects duplicate sequences', async () => {
    await expect(
      generateCompactCommentaryBatch([
        ball(1),
        ball(1),
      ])
    ).rejects.toThrow();
  });

  it('rejects duplicate ball identities', async () => {
    await expect(
      generateCompactCommentaryBatch([
        ball(1),
        ball(2, { id: 'ball-1' }),
      ])
    ).rejects.toThrow();
  });

  it('rejects deliveries from different matches', async () => {
    await expect(
      generateCompactCommentaryBatch([
        ball(1),
        ball(2, { matchId: 'other' }),
      ])
    ).rejects.toThrow();
  });

  it.each([
    [],
    [0],
    [0, 1, 2],
    [0, 3],
    [0, -1],
    [0, 1.5],
    [0, '1'],
  ])('rejects invalid provider choices %#', async (...choices) => {
    await expect(
      generateCompactCommentaryBatch(
        [ball(1), ball(2)],
        provider(choices)
      )
    ).rejects.toMatchObject({ status: 503 });
  });

  it('rejects invented commentary fields', async () => {
    await expect(
      generateCompactCommentaryBatch(
        [ball(1)],
        async () => ({
          blocked: false,
          data: {
            choices: [0],
            commentary: 'Invented score 999/0',
          },
        })
      )
    ).rejects.toMatchObject({ status: 503 });
  });

  it('rejects blocked provider responses', async () => {
    await expect(
      generateCompactCommentaryBatch(
        [ball(1)],
        async () => ({
          blocked: true,
          data: null,
        })
      )
    ).rejects.toMatchObject({ status: 503 });
  });
});
