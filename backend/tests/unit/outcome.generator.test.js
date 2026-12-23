import {
  describe,
  it,
  expect,
} from 'vitest';

import {
  generateBallOutcome,
} from '../../src/simulator/outcome.generator.js';

describe('Weighted ball outcome generator', () => {
  it('generates a dot ball', () => {
    const outcome = generateBallOutcome(
      () => 0.10
    );

    expect(outcome.batterRuns).toBe(0);
    expect(outcome.isLegal).toBe(true);
  });

  it('generates a single', () => {
    expect(
      generateBallOutcome(() => 0.40).batterRuns
    ).toBe(1);
  });

  it('generates a double', () => {
    expect(
      generateBallOutcome(() => 0.65).batterRuns
    ).toBe(2);
  });

  it('generates a triple', () => {
    expect(
      generateBallOutcome(() => 0.71).batterRuns
    ).toBe(3);
  });

  it('generates a boundary', () => {
    expect(
      generateBallOutcome(() => 0.80).batterRuns
    ).toBe(4);
  });

  it('generates a six', () => {
    expect(
      generateBallOutcome(() => 0.87).batterRuns
    ).toBe(6);
  });

  it('generates a wicket', () => {
    const outcome = generateBallOutcome(
      () => 0.92
    );

    expect(outcome.isWicket).toBe(true);
    expect(outcome.wicketType).toBeTruthy();
  });

  it('prevents ordinary wickets on free hits', () => {
    const outcome = generateBallOutcome(
      () => 0.92,
      { freeHit: true }
    );

    expect(outcome.isWicket).toBe(false);
    expect(outcome.wicketType).toBeNull();
  });

  it('generates a wide', () => {
    const outcome = generateBallOutcome(
      () => 0.96
    );

    expect(outcome.extraType).toBe('wide');
    expect(outcome.extraRuns).toBe(1);
    expect(outcome.isLegal).toBe(false);
  });

  it('generates a no-ball', () => {
    const outcome = generateBallOutcome(
      () => 0.985
    );

    expect(outcome.extraType).toBe('no_ball');
    expect(outcome.isLegal).toBe(false);
  });

  it('generates a bye', () => {
    const outcome = generateBallOutcome(
      () => 0.992
    );

    expect(outcome.extraType).toBe('bye');
    expect(outcome.isLegal).toBe(true);
  });

  it('generates a leg bye', () => {
    const outcome = generateBallOutcome(
      () => 0.998
    );

    expect(outcome.extraType).toBe('leg_bye');
    expect(outcome.isLegal).toBe(true);
  });

  it('rejects invalid random values', () => {
    expect(() =>
      generateBallOutcome(() => -0.1)
    ).toThrow();

    expect(() =>
      generateBallOutcome(() => 1)
    ).toThrow();

    expect(() =>
      generateBallOutcome(() => NaN)
    ).toThrow();
  });

  it('generates consistent delivery properties', () => {
    for (let index = 0; index < 1000; index++) {
      const outcome = generateBallOutcome(
        () => (index + 0.5) / 1000
      );

      const illegal =
        outcome.extraType === 'wide' ||
        outcome.extraType === 'no_ball';

      expect(outcome.isLegal).toBe(!illegal);

      expect(outcome.batterRuns)
        .toBeGreaterThanOrEqual(0);

      expect(outcome.extraRuns)
        .toBeGreaterThanOrEqual(0);

      if (outcome.isWicket) {
        expect(outcome.wicketType).toBeTruthy();
      }
    }
  });
});