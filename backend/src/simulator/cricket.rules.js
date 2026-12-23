import {
  BALLS_PER_OVER,
  MAX_WICKETS,
  EXTRA_TYPES,
} from './constants.js';

export function formatOvers(legalBalls) {
  if (
    !Number.isInteger(legalBalls) ||
    legalBalls < 0
  ) {
    throw new RangeError('Invalid legal ball count');
  }

  const overs = Math.floor(
    legalBalls / BALLS_PER_OVER
  );

  const balls = legalBalls % BALLS_PER_OVER;

  return `${overs}.${balls}`;
}

export function calculateRunRate(
  runs,
  legalBalls
) {
  if (legalBalls === 0) {
    return 0;
  }

  return Number(
    ((runs * BALLS_PER_OVER) / legalBalls)
      .toFixed(2)
  );
}

export function calculateRequiredRunRate(
  runs,
  targetRuns,
  legalBalls,
  oversLimit
) {
  if (targetRuns == null) {
    return null;
  }

  const remainingRuns = Math.max(
    0,
    targetRuns - runs
  );

  const remainingBalls = Math.max(
    0,
    oversLimit * BALLS_PER_OVER - legalBalls
  );

  if (remainingRuns === 0) {
    return 0;
  }

  if (remainingBalls === 0) {
    return null;
  }

  return Number(
    (
      (remainingRuns * BALLS_PER_OVER) /
      remainingBalls
    ).toFixed(2)
  );
}

export function getDeliveryPosition(legalBalls) {
  return {
    overNumber: Math.floor(
      legalBalls / BALLS_PER_OVER
    ),

    ballNumber:
      (legalBalls % BALLS_PER_OVER) + 1,
  };
}

export function isInningsComplete({
  runs,
  wickets,
  legalBalls,
  oversLimit,
  targetRuns,
}) {
  return (
    wickets >= MAX_WICKETS ||
    legalBalls >= oversLimit * BALLS_PER_OVER ||
    (
      targetRuns != null &&
      runs >= targetRuns
    )
  );
}

function validateOutcome(outcome) {
  const {
    batterRuns,
    extraRuns,
    extraType,
    isLegal,
    isWicket,
    wicketType,
  } = outcome;

  if (
    !Number.isInteger(batterRuns) ||
    batterRuns < 0 ||
    batterRuns > 6
  ) {
    throw new Error('Invalid batter runs');
  }

  if (
    !Number.isInteger(extraRuns) ||
    extraRuns < 0
  ) {
    throw new Error('Invalid extra runs');
  }

  if (
    !Object.values(EXTRA_TYPES).includes(extraType)
  ) {
    throw new Error('Invalid extra type');
  }

  const expectedLegal =
    extraType !== EXTRA_TYPES.WIDE &&
    extraType !== EXTRA_TYPES.NO_BALL;

  if (isLegal !== expectedLegal) {
    throw new Error('Invalid delivery legality');
  }

  if (
    extraType === EXTRA_TYPES.NONE &&
    extraRuns !== 0
  ) {
    throw new Error('Unexpected extra runs');
  }

  if (
    extraType !== EXTRA_TYPES.NONE &&
    extraRuns === 0
  ) {
    throw new Error('Extra delivery requires runs');
  }

  if (
    [
      EXTRA_TYPES.WIDE,
      EXTRA_TYPES.BYE,
      EXTRA_TYPES.LEG_BYE,
    ].includes(extraType) &&
    batterRuns !== 0
  ) {
    throw new Error('Invalid runs for extra type');
  }

  if (isWicket && (!isLegal || !wicketType)) {
    throw new Error('Invalid wicket outcome');
  }

  if (!isWicket && wicketType !== null) {
    throw new Error('Unexpected wicket type');
  }

  if (
    isWicket &&
    (batterRuns !== 0 || extraRuns !== 0)
  ) {
    throw new Error(
      'Supported wicket outcomes cannot include runs'
    );
  }
}

function getRunningRuns(outcome) {
  switch (outcome.extraType) {
    case EXTRA_TYPES.WIDE:
      return outcome.extraRuns - 1;

    case EXTRA_TYPES.NO_BALL:
      return (
        outcome.batterRuns +
        outcome.extraRuns - 1
      );

    case EXTRA_TYPES.BYE:
    case EXTRA_TYPES.LEG_BYE:
      return outcome.extraRuns;

    default:
      return outcome.batterRuns;
  }
}

export function applyBall({
  innings,
  state,
  outcome,
}) {
  validateOutcome(outcome);

  if (isInningsComplete(innings)) {
    throw new Error(
      'Cannot deliver a ball to a completed innings'
    );
  }

  if (
    !state.strikerId ||
    !state.nonStrikerId ||
    state.strikerId === state.nonStrikerId
  ) {
    throw new Error('Invalid batting state');
  }

  if (
    !state.bowlingOrder[state.bowlerIndex - 1]
  ) {
    throw new Error('Invalid bowling state');
  }

  const position = getDeliveryPosition(
    innings.legalBalls
  );

  const batterId = state.strikerId;

  const bowlerId =
    state.bowlingOrder[state.bowlerIndex - 1];

  const totalRuns =
    outcome.batterRuns + outcome.extraRuns;

  const nextInnings = {
    ...innings,

    runs: innings.runs + totalRuns,

    wickets:
      innings.wickets +
      (outcome.isWicket ? 1 : 0),

    legalBalls:
      innings.legalBalls +
      (outcome.isLegal ? 1 : 0),
  };

  const nextState = {
    ...state,
  };

  let dismissedPlayerId = null;

  if (outcome.isWicket) {
    dismissedPlayerId = batterId;

    if (nextInnings.wickets >= MAX_WICKETS) {
      nextState.strikerId = null;
    } else {
      const nextBatter =
        state.battingOrder[
          state.nextBatterIndex - 1
        ];

      if (!nextBatter) {
        throw new Error('Next batter is missing');
      }

      nextState.strikerId = nextBatter;

      nextState.nextBatterIndex += 1;
    }
  } else {
    const runningRuns = getRunningRuns(outcome);

    if (runningRuns % 2 !== 0) {
      [
        nextState.strikerId,
        nextState.nonStrikerId,
      ] = [
        nextState.nonStrikerId,
        nextState.strikerId,
      ];
    }
  }

  const overCompleted =
    outcome.isLegal &&
    nextInnings.legalBalls %
      BALLS_PER_OVER === 0;

  const inningsCompleted =
    isInningsComplete(nextInnings);

  if (overCompleted && !inningsCompleted) {
    [
      nextState.strikerId,
      nextState.nonStrikerId,
    ] = [
      nextState.nonStrikerId,
      nextState.strikerId,
    ];

    nextState.bowlerIndex =
      (
        nextState.bowlerIndex %
        nextState.bowlingOrder.length
      ) + 1;
  }

  const ball = {
    ...position,
    ...outcome,

    batterId,
    bowlerId,
    dismissedPlayerId,
    totalRuns,

    scoreRuns: nextInnings.runs,

    scoreWickets: nextInnings.wickets,

    scoreLegalBalls: nextInnings.legalBalls,
  };

  return {
    ball,

    innings: nextInnings,

    state: nextState,

    overCompleted,

    inningsCompleted,

    scoreboard: {
      runs: nextInnings.runs,

      wickets: nextInnings.wickets,

      legalBalls: nextInnings.legalBalls,

      overs: formatOvers(
        nextInnings.legalBalls
      ),

      runRate: calculateRunRate(
        nextInnings.runs,
        nextInnings.legalBalls
      ),

      requiredRunRate:
        calculateRequiredRunRate(
          nextInnings.runs,
          nextInnings.targetRuns,
          nextInnings.legalBalls,
          nextInnings.oversLimit
        ),
    },
  };
}