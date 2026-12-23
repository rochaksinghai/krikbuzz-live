import {
  withTransaction,
} from '../db/pool.js';

import {
  env,
} from '../config/env.js';

import {
  HttpError,
} from '../utils/httpError.js';

import {
  EXTRA_TYPES,
  BOWLERS_PER_TEAM,
} from './constants.js';

import {
  generateBallOutcome,
} from './outcome.generator.js';

import {
  applyBall,
} from './cricket.rules.js';

import {
  settleBallPredictions,
} from '../services/prediction.service.js';

import * as repository
  from './simulator.repository.js';

function mapInnings(row, match) {
  return {
    runs: row.runs,
    wickets: row.wickets,
    legalBalls: row.legal_balls,
    oversLimit: match.overs_limit,
    targetRuns: row.target_runs,
  };
}

function mapSimulationState(row) {
  return {
    battingOrder: row.batting_order,
    bowlingOrder: row.bowling_order,
    strikerId: row.striker_id,
    nonStrikerId: row.non_striker_id,
    nextBatterIndex: row.next_batter_index,
    bowlerIndex: row.bowler_index,
  };
}

function calculateNextFreeHit(
  currentFreeHit,
  outcome
) {
  if (
    outcome.extraType === EXTRA_TYPES.NO_BALL
  ) {
    return true;
  }

  if (!outcome.isLegal) {
    return currentFreeHit;
  }

  return false;
}

async function initializeInnings(
  client,
  options
) {
  const battingOrder =
    await repository.getTeamPlayerIds(
      client,
      options.battingTeamId
    );

  const bowlingPlayers =
    await repository.getTeamPlayerIds(
      client,
      options.bowlingTeamId
    );

  const bowlingOrder = bowlingPlayers.slice(
    0,
    BOWLERS_PER_TEAM
  );

  const innings =
    await repository.createInnings(
      client,
      options
    );

  await repository.createSimulationState(
    client,
    {
      inningsId: innings.id,
      battingOrder,
      bowlingOrder,
    }
  );

  return innings;
}

async function transitionInnings(
  client,
  match,
  currentInnings,
  finalScore
) {
  await repository.completeInnings(
    client,
    currentInnings.id
  );

  await repository.enqueueInningsSummary(
    client,
    currentInnings.id
  );

  if (currentInnings.innings_number === 1) {
    const nextInnings =
      await initializeInnings(
        client,
        {
          matchId: match.id,

          cycle: currentInnings.cycle,

          inningsNumber: 2,

          battingTeamId:
            currentInnings.bowling_team_id,

          bowlingTeamId:
            currentInnings.batting_team_id,

          targetRuns: finalScore.runs + 1,
        }
      );

    return {
      type: 'innings_transition',

      cycle: nextInnings.cycle,

      inningsNumber: 2,

      nextInningsId: nextInnings.id,

      targetRuns: nextInnings.target_runs,
    };
  }

  const firstInnings =
    await repository.getFirstInnings(
      client,
      match.id,
      currentInnings.cycle
    );

  if (!firstInnings) {
    throw new Error(
      'First innings is missing'
    );
  }

  let result;

  if (finalScore.runs > firstInnings.runs) {
    result = {
      winnerTeamId:
        currentInnings.batting_team_id,

      margin: 10 - finalScore.wickets,

      marginType: 'wickets',
    };
  } else if (
    finalScore.runs < firstInnings.runs
  ) {
    result = {
      winnerTeamId:
        firstInnings.batting_team_id,

      margin:
        firstInnings.runs - finalScore.runs,

      marginType: 'runs',
    };
  } else {
    result = {
      winnerTeamId: null,
      margin: 0,
      marginType: 'tie',
    };
  }

  const nextCycle =
    currentInnings.cycle + 1;

  // Alternate the batting team in each cycle.
  const battingTeamId =
    firstInnings.bowling_team_id;

  const bowlingTeamId =
    firstInnings.batting_team_id;

  const nextInnings =
    await initializeInnings(
      client,
      {
        matchId: match.id,

        cycle: nextCycle,

        inningsNumber: 1,

        battingTeamId,

        bowlingTeamId,

        targetRuns: null,
      }
    );

  return {
    type: 'cycle_transition',

    completedCycle: currentInnings.cycle,

    cycle: nextCycle,

    inningsNumber: 1,

    nextInningsId: nextInnings.id,

    result,
  };
}

export async function simulateNextBall(
  matchId = env.DEMO_MATCH_ID,
  {
    force = false,
    random = Math.random,
  } = {}
) {
  return withTransaction(
    async (client) => {
      const match =
        await repository.lockMatch(
          client,
          matchId
        );

      if (!match) {
        throw new HttpError(
          404,
          'Match not found'
        );
      }

      if (match.status !== 'live') {
        throw new HttpError(
          409,
          'Match is not live'
        );
      }

      if (!force && !match.is_due) {
        return null;
      }

      const currentInnings =
        await repository.getActiveInnings(
          client,
          matchId
        );

      if (!currentInnings) {
        throw new Error(
          'Active innings state is missing'
        );
      }

      if (
        currentInnings.cycle !==
          match.current_cycle ||
        currentInnings.innings_number !==
          match.current_innings
      ) {
        throw new Error(
          'Match and innings state are inconsistent'
        );
      }

      const innings = mapInnings(
        currentInnings,
        match
      );

      const state = mapSimulationState(
        currentInnings
      );

      const outcome = generateBallOutcome(
        random,
        {
          freeHit: currentInnings.free_hit,
        }
      );

      const result = applyBall({
        innings,
        state,
        outcome,
      });

      const seq = match.last_seq + 1;

      const persistedBall =
        await repository.insertBall(
          client,
          {
            matchId,
            inningsId: currentInnings.id,
            seq,
            ball: result.ball,
          }
        );

      await settleBallPredictions(
        client,
        currentInnings.id,
        result
      );

      await repository.updateInningsScore(
        client,
        currentInnings.id,
        result.innings
      );

      const nextFreeHit =
        calculateNextFreeHit(
          currentInnings.free_hit,
          outcome
        );

      await repository.updateSimulationState(
        client,
        currentInnings.id,
        result.state,
        nextFreeHit
      );

      await repository.enqueueBallCommentary(
        client,
        persistedBall.id
      );

      let transition = null;

      let cycle = currentInnings.cycle;

      let inningsNumber =
        currentInnings.innings_number;

      if (result.inningsCompleted) {
        transition = await transitionInnings(
          client,
          match,
          currentInnings,
          result.innings
        );

        cycle = transition.cycle;

        inningsNumber =
          transition.inningsNumber;
      }

      await repository.updateMatchProgress(
        client,
        {
          matchId,
          seq,
          cycle,
          inningsNumber,

          intervalMs: env.BALL_INTERVAL_MS,
        }
      );

      return {
        type: 'ball',

        matchId,

        seq,

        cycle: currentInnings.cycle,

        innings:
          currentInnings.innings_number,

        inningsId: currentInnings.id,

        ball: {
          id: persistedBall.id,

          ...result.ball,

          freeHit: currentInnings.free_hit,

          commentary:
            persistedBall.commentary,

          createdAt:
            persistedBall.created_at,
        },

        scoreboard: result.scoreboard,

        overCompleted:
          result.overCompleted,

        inningsCompleted:
          result.inningsCompleted,

        transition,
      };
    }
  );
}