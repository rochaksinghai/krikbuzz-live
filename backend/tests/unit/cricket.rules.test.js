import {
  describe,
  it,
  expect,
} from 'vitest';

import {
  formatOvers,
  calculateRunRate,
  calculateRequiredRunRate,
  getDeliveryPosition,
  isInningsComplete,
  applyBall,
} from '../../src/simulator/cricket.rules.js';

function createInnings(overrides = {}) {
  return {
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    oversLimit: 20,
    targetRuns: null,
    ...overrides,
  };
}

function createState(overrides = {}) {
  return {
    battingOrder: Array.from(
      { length: 11 },
      (_, index) => `batter-${index + 1}`
    ),

    bowlingOrder: Array.from(
      { length: 5 },
      (_, index) => `bowler-${index + 1}`
    ),

    strikerId: 'batter-1',
    nonStrikerId: 'batter-2',
    nextBatterIndex: 3,
    bowlerIndex: 1,

    ...overrides,
  };
}

function createOutcome(overrides = {}) {
  return {
    batterRuns: 0,
    extraRuns: 0,
    extraType: 'none',
    isLegal: true,
    isWicket: false,
    wicketType: null,
    ...overrides,
  };
}

function simulate({
  innings = {},
  state = {},
  outcome = {},
} = {}) {
  return applyBall({
    innings: createInnings(innings),
    state: createState(state),
    outcome: createOutcome(outcome),
  });
}

describe('Cricket rules engine', () => {
  it('formats cricket overs correctly', () => {
    expect(formatOvers(0)).toBe('0.0');
    expect(formatOvers(5)).toBe('0.5');
    expect(formatOvers(6)).toBe('1.0');
    expect(formatOvers(17)).toBe('2.5');
    expect(formatOvers(120)).toBe('20.0');
  });

  it('calculates current run rate', () => {
    expect(calculateRunRate(0, 0)).toBe(0);
    expect(calculateRunRate(30, 18)).toBe(10);
    expect(calculateRunRate(10, 7)).toBe(8.57);
  });

  it('calculates required run rate', () => {
    expect(
      calculateRequiredRunRate(100, 161, 60, 20)
    ).toBe(6.1);
  });

  it('returns null required rate in first innings', () => {
    expect(
      calculateRequiredRunRate(50, null, 30, 20)
    ).toBeNull();
  });

  it('calculates delivery position', () => {
    expect(getDeliveryPosition(0)).toEqual({
      overNumber: 0,
      ballNumber: 1,
    });

    expect(getDeliveryPosition(6)).toEqual({
      overNumber: 1,
      ballNumber: 1,
    });
  });

  it('counts a dot ball as a legal delivery', () => {
    const result = simulate();

    expect(result.innings.runs).toBe(0);
    expect(result.innings.legalBalls).toBe(1);
  });

  it('rotates strike after a single', () => {
    const result = simulate({
      outcome: { batterRuns: 1 },
    });

    expect(result.innings.runs).toBe(1);
    expect(result.state.strikerId).toBe('batter-2');
    expect(result.state.nonStrikerId).toBe('batter-1');
  });

  it('retains strike after two runs', () => {
    const result = simulate({
      outcome: { batterRuns: 2 },
    });

    expect(result.innings.runs).toBe(2);
    expect(result.state.strikerId).toBe('batter-1');
  });

  it('adds boundary runs correctly', () => {
    const result = simulate({
      outcome: { batterRuns: 4 },
    });

    expect(result.innings.runs).toBe(4);
    expect(result.ball.totalRuns).toBe(4);
  });

  it('adds six runs correctly', () => {
    const result = simulate({
      outcome: { batterRuns: 6 },
    });

    expect(result.innings.runs).toBe(6);
  });

  it('does not count a wide as a legal delivery', () => {
    const result = simulate({
      outcome: {
        extraRuns: 1,
        extraType: 'wide',
        isLegal: false,
      },
    });

    expect(result.innings.runs).toBe(1);
    expect(result.innings.legalBalls).toBe(0);
    expect(result.state.strikerId).toBe('batter-1');
  });

  it('does not count a no-ball as a legal delivery', () => {
    const result = simulate({
      outcome: {
        extraRuns: 1,
        extraType: 'no_ball',
        isLegal: false,
      },
    });

    expect(result.innings.runs).toBe(1);
    expect(result.innings.legalBalls).toBe(0);
  });

  it('rotates strike for a one-run bye', () => {
    const result = simulate({
      outcome: {
        extraRuns: 1,
        extraType: 'bye',
      },
    });

    expect(result.innings.runs).toBe(1);
    expect(result.innings.legalBalls).toBe(1);
    expect(result.state.strikerId).toBe('batter-2');
  });

  it('introduces the next batter after a wicket', () => {
    const result = simulate({
      outcome: {
        isWicket: true,
        wicketType: 'bowled',
      },
    });

    expect(result.innings.wickets).toBe(1);
    expect(result.ball.dismissedPlayerId)
      .toBe('batter-1');

    expect(result.state.strikerId).toBe('batter-3');
    expect(result.state.nextBatterIndex).toBe(4);
  });

  it('rotates strike and bowler after six legal balls', () => {
    const result = simulate({
      innings: { legalBalls: 5 },
    });

    expect(result.overCompleted).toBe(true);
    expect(result.scoreboard.overs).toBe('1.0');
    expect(result.state.bowlerIndex).toBe(2);
    expect(result.state.strikerId).toBe('batter-2');
  });

  it('handles a single on the last ball of an over', () => {
    const result = simulate({
      innings: { legalBalls: 5 },
      outcome: { batterRuns: 1 },
    });

    expect(result.overCompleted).toBe(true);
    expect(result.state.strikerId).toBe('batter-1');
  });

  it('does not finish an over on a wide', () => {
    const result = simulate({
      innings: { legalBalls: 5 },

      outcome: {
        extraRuns: 1,
        extraType: 'wide',
        isLegal: false,
      },
    });

    expect(result.overCompleted).toBe(false);
    expect(result.innings.legalBalls).toBe(5);
    expect(result.state.bowlerIndex).toBe(1);
  });

  it('cycles through the bowling order', () => {
    const result = simulate({
      innings: { legalBalls: 29 },
      state: { bowlerIndex: 5 },
    });

    expect(result.state.bowlerIndex).toBe(1);
  });

  it('completes an innings after 120 legal balls', () => {
    const result = simulate({
      innings: { legalBalls: 119 },
    });

    expect(result.inningsCompleted).toBe(true);
    expect(result.scoreboard.overs).toBe('20.0');
  });

  it('completes an innings after the tenth wicket', () => {
    const result = simulate({
      innings: { wickets: 9 },

      state: {
        strikerId: 'batter-11',
        nonStrikerId: 'batter-2',
        nextBatterIndex: 12,
      },

      outcome: {
        isWicket: true,
        wicketType: 'caught',
      },
    });

    expect(result.innings.wickets).toBe(10);
    expect(result.inningsCompleted).toBe(true);
    expect(result.state.strikerId).toBeNull();
  });

  it('completes a successful chase', () => {
    const result = simulate({
      innings: {
        runs: 158,
        targetRuns: 161,
      },

      outcome: { batterRuns: 4 },
    });

    expect(result.innings.runs).toBe(162);
    expect(result.inningsCompleted).toBe(true);
    expect(result.scoreboard.requiredRunRate).toBe(0);
  });

  it('completes a chase on an illegal delivery', () => {
    const result = simulate({
      innings: {
        runs: 160,
        targetRuns: 161,
      },

      outcome: {
        extraRuns: 1,
        extraType: 'wide',
        isLegal: false,
      },
    });

    expect(result.inningsCompleted).toBe(true);
    expect(result.innings.legalBalls).toBe(0);
  });

  it('rejects invalid delivery legality', () => {
    expect(() => simulate({
      outcome: {
        extraRuns: 1,
        extraType: 'wide',
        isLegal: true,
      },
    })).toThrow('Invalid delivery legality');
  });

  it('rejects invalid batter runs', () => {
    expect(() => simulate({
      outcome: { batterRuns: -1 },
    })).toThrow('Invalid batter runs');
  });

  it('rejects deliveries after innings completion', () => {
    expect(() => simulate({
      innings: { legalBalls: 120 },
    })).toThrow('completed innings');
  });

  it('does not mutate the original input state', () => {
    const innings = createInnings();
    const state = createState();

    applyBall({
      innings,
      state,
      outcome: createOutcome({
        batterRuns: 1,
      }),
    });

    expect(innings.runs).toBe(0);
    expect(state.strikerId).toBe('batter-1');
  });

  it('recognizes an unfinished innings', () => {
    expect(
      isInningsComplete(createInnings())
    ).toBe(false);
  });
});