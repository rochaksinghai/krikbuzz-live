import {
  describe,
  it,
  expect,
  vi,
} from 'vitest';

import {
  buildCommentaryOptions,
  generateBallCommentary,
} from '../../src/ai/commentary.service.js';

function fixture(overrides = {}) {
  return {
    id: 'test-ball',
    matchId: 'demo',
    seq: 1,

    overNumber: 0,
    ballNumber: 1,

    batterName: 'Aarav Sharma',
    bowlerName: 'Charlie Hall',

    dismissedPlayerName: null,

    batterRuns: 0,
    extraRuns: 0,
    extraType: 'none',
    totalRuns: 0,

    isLegal: true,
    isWicket: false,
    wicketType: null,

    scoreRuns: 40,
    scoreWickets: 2,
    scoreLegalBalls: 25,

    ...overrides,
  };
}

describe('Grounded ball commentary', () => {
  it('describes a dot ball', () => {
    const options = buildCommentaryOptions(
      fixture()
    );

    expect(options).toHaveLength(3);

    for (const text of options) {
      expect(text).toContain('Dot ball');
      expect(text).toContain('40/2');
      expect(text).toContain('Charlie Hall');
      expect(text).toContain('Aarav Sharma');
    }
  });

  it.each([
    [1, 'scores 1 run(s)'],
    [2, 'scores 2 run(s)'],
    [3, 'scores 3 run(s)'],
    [4, 'scores four runs'],
    [6, 'scores six runs'],
  ])(
    'accurately describes %s batter runs',
    (runs, expected) => {
      const options = buildCommentaryOptions(
        fixture({
          batterRuns: runs,
          totalRuns: runs,
          scoreRuns: 40 + runs,
        })
      );

      for (const text of options) {
        expect(text).toContain(expected);

        expect(text).toContain(
          `${40 + runs}/2`
        );
      }
    }
  );

  it('accurately describes a wide', () => {
    const options = buildCommentaryOptions(
      fixture({
        extraRuns: 1,
        extraType: 'wide',
        totalRuns: 1,
        isLegal: false,
        scoreRuns: 41,
      })
    );

    for (const text of options) {
      expect(text).toContain('wide');
      expect(text).toContain('41/2');
    }
  });

  it('includes batter and extra runs on a no-ball', () => {
    const options = buildCommentaryOptions(
      fixture({
        batterRuns: 4,
        extraRuns: 1,
        totalRuns: 5,
        extraType: 'no_ball',
        isLegal: false,
        scoreRuns: 45,
      })
    );

    for (const text of options) {
      expect(text)
        .toContain('4 run(s) off the bat');

      expect(text)
        .toContain('1 extra run(s)');

      expect(text)
        .toContain('no ball');

      expect(text)
        .toContain('45/2');
    }
  });

  it('identifies the actual dismissed player', () => {
    const options = buildCommentaryOptions(
      fixture({
        isWicket: true,
        wicketType: 'run_out',
        dismissedPlayerName: 'Aditya Verma',
        scoreWickets: 3,
      })
    );

    for (const text of options) {
      expect(text).toContain(
        'Aditya Verma is out (run out)'
      );

      expect(text).toContain('40/3');
    }
  });

  it('accepts an allowed AI commentary option', async () => {
    const ball = fixture();

    const allowed =
      buildCommentaryOptions(ball)[1];

    const generate = vi.fn(async () => ({
      blocked: false,
      data: {
        commentary: allowed,
      },
    }));

    await expect(
      generateBallCommentary(ball, generate)
    ).resolves.toBe(allowed);

    expect(generate)
      .toHaveBeenCalledTimes(1);
  });

  it('supplies only the current ball facts and grounded options', async () => {
    const ball = fixture();

    const generate = vi.fn(async () => ({
      blocked: false,
      data: {
        commentary:
          buildCommentaryOptions(ball)[0],
      },
    }));

    await generateBallCommentary(
      ball,
      generate
    );

    expect(generate).toHaveBeenCalledWith(
      expect.objectContaining({
        input: {
          ball,

          commentaryOptions:
            buildCommentaryOptions(ball),
        },
      })
    );
  });

  it('rejects invented scores and facts', async () => {
    const generate = vi.fn(async () => ({
      blocked: false,

      data: {
        commentary:
          'India scores 500 runs and wins the World Cup.',
      },
    }));

    await expect(
      generateBallCommentary(
        fixture(),
        generate
      )
    ).rejects.toMatchObject({
      status: 503,
    });
  });

  it('rejects provider-blocked commentary', async () => {
    const generate = vi.fn(async () => ({
      blocked: true,
      data: null,
    }));

    await expect(
      generateBallCommentary(
        fixture(),
        generate
      )
    ).rejects.toMatchObject({
      status: 503,
    });
  });

  it.each([
    null,
    {},
    { commentary: 123 },
    { commentary: 'Unverified statement' },
  ])(
    'rejects invalid commentary response: %j',
    async (data) => {
      const generate = vi.fn(async () => ({
        blocked: false,
        data,
      }));

      await expect(
        generateBallCommentary(
          fixture(),
          generate
        )
      ).rejects.toMatchObject({
        status: 503,
      });
    }
  );
});
