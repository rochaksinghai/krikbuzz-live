import {
  query,
  withTransaction,
} from '../db/pool.js';

import { HttpError } from '../utils/httpError.js';

import {
  lockMatch,
  getActiveInnings,
} from '../simulator/simulator.repository.js';

const BUCKETS = ['0-5', '6-10', '11+'];

export function getRunsBucket(runs) {
  if (!Number.isSafeInteger(runs) || runs < 0) {
    throw new RangeError('Invalid runs');
  }

  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';

  return '11+';
}

export function calculatePredictionPoints(
  predictedBucket,
  actualRuns
) {
  const predictedIndex =
    BUCKETS.indexOf(predictedBucket);

  if (predictedIndex === -1) {
    throw new RangeError('Invalid bucket');
  }

  const actualIndex = BUCKETS.indexOf(
    getRunsBucket(actualRuns)
  );

  const distance = Math.abs(
    predictedIndex - actualIndex
  );

  if (distance === 0) return 10;
  if (distance === 1) return 3;

  return 0;
}

function mapPrediction(row) {
  return {
    id: row.id,
    matchId: row.match_id,
    inningsId: row.innings_id,
    cycle: row.cycle,
    innings: row.innings_number,
    over: row.over_number,
    displayOver: row.over_number + 1,
    bucket: row.bucket,
    status: row.status,
    points: row.points,
    actualRuns: row.actual_runs,
    createdAt: row.created_at,
    lockedAt: row.locked_at,
    scoredAt: row.scored_at,
  };
}

export async function getPredictionWindow(matchId) {
  const result = await query(
    `
      SELECT
        m.id,
        m.status,
        m.current_cycle,
        m.current_innings,
        m.overs_limit,
        i.id AS innings_id,
        i.legal_balls,

        EXISTS (
          SELECT 1
          FROM balls b
          WHERE b.innings_id = i.id
            AND b.over_number = i.legal_balls / 6
        ) AS over_started

      FROM matches m

      LEFT JOIN innings i
        ON i.match_id = m.id
        AND i.status = 'active'

      WHERE m.id = $1
    `,
    [matchId]
  );

  const match = result.rows[0];

  if (!match) {
    throw new HttpError(404, 'Match not found');
  }

  let over = null;

  if (
    match.status === 'live' &&
    match.innings_id
  ) {
    const currentOver = Math.floor(
      match.legal_balls / 6
    );

    const candidate = currentOver + (
      match.over_started ? 1 : 0
    );

    if (candidate < match.overs_limit) {
      over = candidate;
    }
  }

  return {
    matchId,
    cycle: match.current_cycle,
    innings: match.current_innings,
    inningsId: match.innings_id,
    over,
    displayOver: over === null
      ? null
      : over + 1,
    open: over !== null,
    buckets: [...BUCKETS],
  };
}

export async function submitPrediction({
  matchId,
  userId,
  cycle,
  innings,
  over,
  bucket,
}) {
  return withTransaction(async (client) => {
    // Same match row lock used by the simulator.
    const match = await lockMatch(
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

    const active = await getActiveInnings(
      client,
      matchId
    );

    if (!active) {
      throw new HttpError(
        409,
        'No active innings'
      );
    }

    if (
      active.innings_number !== innings ||
      (
        cycle !== undefined &&
        cycle !== active.cycle
      )
    ) {
      throw new HttpError(
        409,
        'Prediction window has changed'
      );
    }

    const currentOver = Math.floor(
      active.legal_balls / 6
    );

    const delivery = await client.query(
      `
        SELECT EXISTS (
          SELECT 1
          FROM balls
          WHERE innings_id = $1
            AND over_number = $2
        ) AS started
      `,
      [active.id, currentOver]
    );

    const openOver = currentOver + (
      delivery.rows[0].started ? 1 : 0
    );

    if (
      over !== openOver ||
      over >= match.overs_limit
    ) {
      throw new HttpError(
        409,
        'Prediction window is closed'
      );
    }

    const result = await client.query(
      `
        INSERT INTO predictions (
          user_id,
          match_id,
          innings_id,
          over_number,
          bucket
        )
        VALUES ($1, $2, $3, $4, $5)

        ON CONFLICT (
          user_id,
          innings_id,
          over_number
        )
        DO NOTHING

        RETURNING *
      `,
      [
        userId,
        matchId,
        active.id,
        over,
        bucket,
      ]
    );

    if (!result.rows[0]) {
      throw new HttpError(
        409,
        'Prediction already submitted'
      );
    }

    return mapPrediction({
      ...result.rows[0],
      cycle: active.cycle,
      innings_number: active.innings_number,
    });
  });
}

export async function settleBallPredictions(
  client,
  inningsId,
  result
) {
  const over = result.ball.overNumber;

  // Even an illegal first delivery closes the over.
  await client.query(
    `
      UPDATE predictions

      SET
        status = 'locked',
        locked_at = NOW()

      WHERE innings_id = $1
        AND over_number = $2
        AND status = 'pending'
    `,
    [inningsId, over]
  );

  if (result.overCompleted) {
    const totals = await client.query(
      `
        SELECT
          COALESCE(
            SUM(total_runs),
            0
          )::integer AS runs

        FROM balls

        WHERE innings_id = $1
          AND over_number = $2
      `,
      [inningsId, over]
    );

    const actualRuns = totals.rows[0].runs;

    for (const bucket of BUCKETS) {
      const points = calculatePredictionPoints(
        bucket,
        actualRuns
      );

      await client.query(
        `
          UPDATE predictions

          SET
            status = 'scored',
            actual_runs = $3,
            points = $4,
            scored_at = NOW()

          WHERE innings_id = $1
            AND over_number = $2
            AND bucket = $5
            AND status = 'locked'
        `,
        [
          inningsId,
          over,
          actualRuns,
          points,
          bucket,
        ]
      );
    }
  }

  // Incomplete or unplayed overs cannot be scored.
  if (result.inningsCompleted) {
    await client.query(
      `
        UPDATE predictions

        SET status = 'void'

        WHERE innings_id = $1
          AND status IN ('pending', 'locked')
      `,
      [inningsId]
    );
  }
}

export async function getMyPredictions(
  matchId,
  userId
) {
  await getPredictionWindow(matchId);

  const result = await query(
    `
      SELECT
        p.*,
        i.cycle,
        i.innings_number

      FROM predictions p

      JOIN innings i
        ON i.id = p.innings_id

      WHERE p.match_id = $1
        AND p.user_id = $2

      ORDER BY p.created_at DESC, p.id

      LIMIT 50
    `,
    [matchId, userId]
  );

  return result.rows.map(mapPrediction);
}

export async function getLeaderboard(matchId) {
  await getPredictionWindow(matchId);

  const result = await query(
    `
      WITH scores AS (
        SELECT
          u.id AS "userId",
          u.name,

          SUM(p.points)::integer
            AS points,

          COUNT(*)::integer
            AS predictions,

          (
            COUNT(*) FILTER (
              WHERE p.points = 10
            )
          )::integer AS "correctPredictions"

        FROM predictions p

        JOIN users u
          ON u.id = p.user_id

        WHERE p.match_id = $1
          AND p.status = 'scored'

        GROUP BY u.id, u.name
      )

      SELECT
        (
          RANK() OVER (
            ORDER BY points DESC
          )
        )::integer AS rank,

        scores.*

      FROM scores

      ORDER BY points DESC, "userId"

      LIMIT 100
    `,
    [matchId]
  );

  return result.rows;
}