import {
  EXTRA_TYPES,
  WICKET_TYPES,
} from './constants.js';

const OUTCOME_WEIGHTS = Object.freeze([
  { type: 'dot', weight: 28 },
  { type: 'single', weight: 30 },
  { type: 'double', weight: 12 },
  { type: 'triple', weight: 2 },
  { type: 'four', weight: 13 },
  { type: 'six', weight: 5 },
  { type: 'wicket', weight: 5 },
  { type: 'wide', weight: 3 },
  { type: 'no_ball', weight: 1 },
  { type: 'bye', weight: 0.5 },
  { type: 'leg_bye', weight: 0.5 },
]);

const WICKET_OPTIONS = Object.values(WICKET_TYPES);

function randomValue(random) {
  const value = random();

  if (
    !Number.isFinite(value) ||
    value < 0 ||
    value >= 1
  ) {
    throw new RangeError(
      'Random value must be between 0 and 1'
    );
  }

  return value;
}

function chooseOutcome(random) {
  const totalWeight = OUTCOME_WEIGHTS.reduce(
    (sum, outcome) => sum + outcome.weight,
    0
  );

  let value = randomValue(random) * totalWeight;

  for (const outcome of OUTCOME_WEIGHTS) {
    value -= outcome.weight;

    if (value < 0) {
      return outcome.type;
    }
  }

  throw new Error('Unable to generate ball outcome');
}

function createOutcome(overrides = {}) {
  return {
    batterRuns: 0,
    extraRuns: 0,
    extraType: EXTRA_TYPES.NONE,
    isLegal: true,
    isWicket: false,
    wicketType: null,
    ...overrides,
  };
}

export function generateBallOutcome(
  random = Math.random,
  { freeHit = false } = {}
) {
  const type = chooseOutcome(random);

  switch (type) {
    case 'dot':
      return createOutcome();

    case 'single':
      return createOutcome({
        batterRuns: 1,
      });

    case 'double':
      return createOutcome({
        batterRuns: 2,
      });

    case 'triple':
      return createOutcome({
        batterRuns: 3,
      });

    case 'four':
      return createOutcome({
        batterRuns: 4,
      });

    case 'six':
      return createOutcome({
        batterRuns: 6,
      });

    case 'wide':
      return createOutcome({
        extraRuns: 1,
        extraType: EXTRA_TYPES.WIDE,
        isLegal: false,
      });

    case 'no_ball':
      return createOutcome({
        extraRuns: 1,
        extraType: EXTRA_TYPES.NO_BALL,
        isLegal: false,
      });

    case 'bye':
      return createOutcome({
        extraRuns: 1,
        extraType: EXTRA_TYPES.BYE,
      });

    case 'leg_bye':
      return createOutcome({
        extraRuns: 1,
        extraType: EXTRA_TYPES.LEG_BYE,
      });

    case 'wicket': {
      // The simulator supports ordinary dismissals
      // that are not permitted on a free hit.
      if (freeHit) {
        return createOutcome();
      }

      const index = Math.floor(
        randomValue(random) * WICKET_OPTIONS.length
      );

      return createOutcome({
        isWicket: true,
        wicketType: WICKET_OPTIONS[index],
      });
    }

    default:
      throw new Error(
        `Unsupported ball outcome: ${type}`
      );
  }
}