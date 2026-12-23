import {
  describe,
  it,
  expect,
  vi,
} from 'vitest';

import {
  buildInningsHighlights,
  generateInningsSummary,
} from '../../src/ai/innings.summary.service.js';

function fixture(overrides = {}) {
  return {
    inningsId: 'test-innings',

    matchId: 'demo',

    cycle: 1,

    innings: 1,

    battingTeam: 'India',

    runs: 150,

    wickets: 5,

    legalBalls: 120,

    targetRuns: null,

    extras: 10,

    fourRunBalls: 12,

    sixRunBalls: 5,

    topScorers: ['Aarav Sharma'],

    topScorerRuns: 65,

    bestOver: 18,

    bestOverRuns: 22,

    asOfSeq: 125,

    ...overrides,
  };
}

function response(keys) {
  return async () => ({
    blocked: false,

    data: { keys },
  });
}

describe('Grounded AI innings summary', () => {
  it('builds an exact final scoreboard highlight', () => {
    expect(buildInningsHighlights(fixture()))
      .toContainEqual({
        key: 'score',

        text: 'India finished on 150/5 after 20.0 overs.',
      });
  });

  it('handles tied batting leaders', () => {
    expect(
      buildInningsHighlights(
        fixture({
          topScorers: [
            'Aarav Sharma',
            'Rohan Mehta',
          ],
        })
      )
    ).toContainEqual({
      key: 'top_scorer',

      text: 'Aarav Sharma and Rohan Mehta tied as top scorers with 65 runs each.',
    });
  });

  it('does not invent a player without data', () => {
    const candidates = buildInningsHighlights(
      fixture({
        topScorers: [],
        topScorerRuns: null,
      })
    );

    expect(
      candidates.some(
        (value) => value.key === 'top_scorer'
      )
    ).toBe(false);
  });

  it('produces exactly three grounded highlights', async () => {
    const facts = fixture();

    const generate = vi.fn(
      response([
        'score',
        'top_scorer',
        'best_over',
      ])
    );

    const result = await generateInningsSummary(
      facts,
      generate
    );

    expect(generate)
      .toHaveBeenCalledTimes(1);

    expect(result.highlights)
      .toHaveLength(3);

    expect(result.asOfSeq).toBe(125);

    for (const highlight of result.highlights) {
      expect(
        buildInningsHighlights(facts)
      ).toContainEqual(highlight);
    }
  });

  it.each([
    { keys: ['score', 'extras'] },

    { keys: ['score', 'extras', 'extras'] },

    { keys: ['score', 'invented_stat', 'extras'] },

    { keys: ['extras', 'score', 'best_over'] },

    { keys: ['extras', 'best_over', 'top_scorer'] },
  ])('rejects invalid highlight selection %#', async ({ keys }) => {
    await expect(
      generateInningsSummary(
        fixture(),
        response(keys)
      )
    ).rejects.toMatchObject({
      status: 503,
    });
  });

  it('rejects invented provider text', async () => {
    await expect(
      generateInningsSummary(
        fixture(),

        async () => ({
          blocked: false,

          data: {
            keys: [
              'score',
              'extras',
              'best_over',
            ],

            summary: 'Invented score 999/0',
          },
        })
      )
    ).rejects.toMatchObject({
      status: 503,
    });
  });

  it('rejects blocked responses', async () => {
    await expect(
      generateInningsSummary(
        fixture(),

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
