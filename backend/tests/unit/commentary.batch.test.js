import {
  describe,
  it,
  expect,
  vi,
} from 'vitest';

import {
  generateCommentaryBatch,
  MAX_COMMENTARY_BATCH_SIZE,
} from '../../src/ai/commentary.batch.service.js';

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

function generateResult(choices) {
  return async () => ({
    blocked: false,

    data: { choices },
  });
}

describe('Grounded batch commentary', () => {
  it('generates commentary for 24 balls in one request', async () => {
    const balls = Array.from(
      { length: 24 },
      (_, index) => ball(index + 1)
    );

    const generate = vi.fn(
      generateResult(
        balls.map((value) => ({
          seq: value.seq,
          optionIndex: value.seq % 3,
        }))
      )
    );

    const results =
      await generateCommentaryBatch(
        balls,
        generate
      );

    expect(generate).toHaveBeenCalledTimes(1);

    expect(results).toHaveLength(24);

    for (let index = 0; index < balls.length; index++) {
      expect(results[index].ballId)
        .toBe(balls[index].id);

      expect(results[index].seq)
        .toBe(balls[index].seq);

      expect(
        buildCommentaryOptions(balls[index])
      ).toContain(results[index].commentary);
    }
  });

  it('handles out-of-order provider results safely', async () => {
    const balls = [ball(1), ball(2)];

    const results =
      await generateCommentaryBatch(
        balls,

        generateResult([
          { seq: 2, optionIndex: 1 },
          { seq: 1, optionIndex: 2 },
        ])
      );

    expect(results.map((entry) => entry.seq))
      .toEqual([1, 2]);

    expect(results[0].commentary)
      .toBe(buildCommentaryOptions(balls[0])[2]);

    expect(results[1].commentary)
      .toBe(buildCommentaryOptions(balls[1])[1]);
  });

  it('does not contact Gemini for an empty batch', async () => {
    const generate = vi.fn();

    await expect(
      generateCommentaryBatch([], generate)
    ).resolves.toEqual([]);

    expect(generate).not.toHaveBeenCalled();
  });

  it('rejects an oversized batch', async () => {
    const balls = Array.from(
      { length: MAX_COMMENTARY_BATCH_SIZE + 1 },
      (_, index) => ball(index + 1)
    );

    await expect(
      generateCommentaryBatch(balls)
    ).rejects.toThrow('Invalid commentary batch size');
  });

  it('rejects duplicate input sequences', async () => {
    await expect(
      generateCommentaryBatch([
        ball(1),
        ball(1),
      ])
    ).rejects.toThrow();
  });

  it('rejects balls from different matches', async () => {
    await expect(
      generateCommentaryBatch([
        ball(1),
        ball(2, { matchId: 'other-match' }),
      ])
    ).rejects.toThrow();
  });

  it.each([
    [
      { seq: 1, optionIndex: 0 },
    ],
    [
      { seq: 1, optionIndex: 0 },
      { seq: 1, optionIndex: 1 },
    ],
    [
      { seq: 1, optionIndex: 0 },
      { seq: 999, optionIndex: 1 },
    ],
    [
      { seq: 1, optionIndex: 0 },
      { seq: 2, optionIndex: 9 },
    ],
    [
      { seq: 1, optionIndex: 0 },
      {
        seq: 2,
        optionIndex: 1,
        commentary: 'Invented score 999/0',
      },
    ],
  ].map((choices) => ({ choices })))('rejects invalid batch response %#', async ({ choices }) => {
    await expect(
      generateCommentaryBatch(
        [ball(1), ball(2)],

        generateResult(choices)
      )
    ).rejects.toMatchObject({
      status: 503,
    });
  });

  it('rejects provider-blocked batches', async () => {
    await expect(
      generateCommentaryBatch(
        [ball(1)],

        async () => ({
          blocked: true,
          data: null,
        })
      )
    ).rejects.toMatchObject({
      status: 503,
    });
  });
});
