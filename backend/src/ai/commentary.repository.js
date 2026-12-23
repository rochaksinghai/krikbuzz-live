import {
  query,
  withTransaction,
} from '../db/pool.js';

export const MAX_ATTEMPTS = 3;

export async function claimCommentaryJob(matchId) {
  await query(
    `
      UPDATE ai_jobs j

      SET
        status = 'failed',
        locked_at = NULL,
        completed_at = clock_timestamp(),
        last_error = 'Commentary attempts exhausted'

      FROM balls b

      WHERE j.ball_id = b.id
        AND b.match_id = $1
        AND j.job_type = 'ball_commentary'
        AND j.status = 'processing'
        AND j.attempts >= $2
        AND COALESCE(
          j.locked_at,
          j.created_at
        ) <= clock_timestamp() - INTERVAL '60 seconds'
    `,
    [
      matchId,
      MAX_ATTEMPTS,
    ]
  );

  const result = await query(
    `
      WITH candidate AS (
        SELECT j.id

        FROM ai_jobs j

        JOIN balls b
          ON b.id = j.ball_id

        WHERE j.job_type = 'ball_commentary'

          AND b.match_id = $1

          AND j.attempts < $2

          AND (
            (
              j.status = 'pending'

              AND j.available_at <=
                clock_timestamp()
            )
            OR
            (
              j.status = 'processing'

              AND COALESCE(
                j.locked_at,
                j.created_at
              ) <= clock_timestamp() - INTERVAL '60 seconds'
            )
          )

        ORDER BY
          (
            b.created_at >=
              clock_timestamp() - INTERVAL '1 minute'
          ) DESC,

          j.available_at ASC,

          j.created_at ASC,

          j.id ASC

        LIMIT 1

        FOR UPDATE OF j SKIP LOCKED
      )

      UPDATE ai_jobs j

      SET
        status = 'processing',

        attempts = j.attempts + 1,

        locked_at = clock_timestamp(),

        last_error = NULL

      FROM candidate

      WHERE j.id = candidate.id

      RETURNING
        j.id,
        j.ball_id,
        j.attempts
    `,
    [
      matchId,
      MAX_ATTEMPTS,
    ]
  );

  return result.rows[0] ?? null;
}

export async function getBallFacts(ballId) {
  const result = await query(
    `
      SELECT
        b.id,

        b.match_id AS "matchId",

        b.seq,

        b.over_number AS "overNumber",

        b.ball_number AS "ballNumber",

        batter.name AS "batterName",

        bowler.name AS "bowlerName",

        dismissed.name AS "dismissedPlayerName",

        b.batter_runs AS "batterRuns",

        b.extra_runs AS "extraRuns",

        b.extra_type AS "extraType",

        b.total_runs AS "totalRuns",

        b.is_legal AS "isLegal",

        b.is_wicket AS "isWicket",

        b.wicket_type AS "wicketType",

        b.score_runs AS "scoreRuns",

        b.score_wickets AS "scoreWickets",

        b.score_legal_balls AS "scoreLegalBalls"

      FROM balls b

      JOIN players batter
        ON batter.id = b.batter_id

      JOIN players bowler
        ON bowler.id = b.bowler_id

      LEFT JOIN players dismissed
        ON dismissed.id = b.dismissed_player_id

      WHERE b.id = $1
    `,
    [ballId]
  );

  return result.rows[0] ?? null;
}

export async function completeCommentaryJob(
  job,
  commentary
) {
  return withTransaction(async (client) => {
    const updated = await client.query(
      `
        UPDATE ai_jobs

        SET
          status = 'completed',

          result = $3,

          completed_at = clock_timestamp(),

          locked_at = NULL,

          last_error = NULL

        WHERE id = $1
          AND attempts = $2
          AND status = 'processing'

        RETURNING ball_id
      `,
      [
        job.id,
        job.attempts,
        commentary,
      ]
    );

    if (!updated.rows[0]) {
      return false;
    }

    const ball = await client.query(
      `
        UPDATE balls

        SET commentary = $2

        WHERE id = $1

        RETURNING id
      `,
      [
        updated.rows[0].ball_id,
        commentary,
      ]
    );

    if (ball.rows.length !== 1) {
      throw new Error(
        'Commentary ball update failed'
      );
    }

    return true;
  });
}

export async function failCommentaryJob(job) {
  const exhausted =
    job.attempts >= MAX_ATTEMPTS;

  const retryDelaySeconds =
    30 * 2 ** Math.max(
      0,
      job.attempts - 1
    );

  const result = await query(
    `
      UPDATE ai_jobs

      SET
        status = $3::varchar,

        available_at =
          clock_timestamp() +
          ($4::integer * INTERVAL '1 second'),

        locked_at = NULL,

        last_error = 'Commentary provider request failed',

        completed_at =
          CASE
            WHEN $3::varchar = 'failed'
              THEN clock_timestamp()

            ELSE NULL
          END

      WHERE id = $1
        AND attempts = $2
        AND status = 'processing'

      RETURNING status
    `,
    [
      job.id,
      job.attempts,
      exhausted ? 'failed' : 'pending',
      retryDelaySeconds,
    ]
  );

  return result.rows[0]?.status ?? null;
}
