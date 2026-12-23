import { query } from '../db/pool.js';

export async function getInningsFacts(inningsId) {
  const result = await query(
    `
      WITH delivery_totals AS (
        SELECT
          COALESCE(
            SUM(extra_runs), 0
          )::integer AS extras,

          (
            COUNT(*) FILTER (
              WHERE batter_runs = 4
            )
          )::integer AS four_run_balls,

          (
            COUNT(*) FILTER (
              WHERE batter_runs = 6
            )
          )::integer AS six_run_balls,

          MAX(seq) AS last_seq

        FROM balls

        WHERE innings_id = $1
      ),

      batting_totals AS (
        SELECT
          batter_id,

          SUM(batter_runs)::integer AS runs

        FROM balls

        WHERE innings_id = $1

        GROUP BY batter_id
      ),

      leaders AS (
        SELECT
          COALESCE(
            jsonb_agg(
              p.name ORDER BY p.name, p.id
            ),

            '[]'::jsonb
          ) AS names,

          MAX(t.runs) AS runs

        FROM batting_totals t

        JOIN players p
          ON p.id = t.batter_id

        WHERE t.runs = (
          SELECT MAX(runs)
          FROM batting_totals
        )
      ),

      best_over AS (
        SELECT
          over_number + 1 AS over_number,

          SUM(total_runs)::integer AS runs

        FROM balls

        WHERE innings_id = $1

        GROUP BY over_number

        ORDER BY runs DESC, over_number ASC

        LIMIT 1
      )

      SELECT
        i.id AS "inningsId",

        i.match_id AS "matchId",

        i.cycle,

        i.innings_number AS innings,

        t.name AS "battingTeam",

        i.runs,

        i.wickets,

        i.legal_balls AS "legalBalls",

        i.target_runs AS "targetRuns",

        d.extras,

        d.four_run_balls AS "fourRunBalls",

        d.six_run_balls AS "sixRunBalls",

        d.last_seq AS "asOfSeq",

        l.names AS "topScorers",

        l.runs AS "topScorerRuns",

        o.over_number AS "bestOver",

        o.runs AS "bestOverRuns"

      FROM innings i

      JOIN teams t
        ON t.id = i.batting_team_id

      CROSS JOIN delivery_totals d

      CROSS JOIN leaders l

      LEFT JOIN best_over o ON TRUE

      WHERE i.id = $1

        AND i.status = 'completed'
    `,
    [inningsId]
  );

  return result.rows[0] ?? null;
}

export async function claimInningsSummaryJob(matchId) {
  await query(
    `
      UPDATE ai_jobs j

      SET
        status = 'failed',
        locked_at = NULL,
        completed_at = clock_timestamp(),
        last_error = 'Summary attempts exhausted'

      FROM innings i

      WHERE j.innings_id = i.id
        AND i.match_id = $1
        AND j.job_type = 'innings_summary'
        AND j.status = 'processing'
        AND j.attempts >= 3
        AND COALESCE(
          j.locked_at,
          j.created_at
        ) <= clock_timestamp() - INTERVAL '60 seconds'
    `,
    [matchId]
  );

  const result = await query(
    `
      WITH candidate AS (
        SELECT j.id

        FROM ai_jobs j

        JOIN innings i
          ON i.id = j.innings_id

        WHERE j.job_type = 'innings_summary'
          AND i.match_id = $1
          AND i.status = 'completed'
          AND j.attempts < 3

          AND (
            (
              j.status = 'pending'

              AND j.available_at <= clock_timestamp()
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
          i.cycle DESC,
          i.innings_number DESC,
          j.created_at ASC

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
        j.innings_id,
        j.attempts
    `,
    [matchId]
  );

  return result.rows[0] ?? null;
}

export async function completeInningsSummaryJob(
  job,
  summary
) {
  if (
    summary.inningsId !== job.innings_id ||
    !Array.isArray(summary.highlights) ||
    summary.highlights.length !== 3
  ) {
    throw new Error('Invalid innings summary');
  }

  const result = await query(
    `
      UPDATE ai_jobs

      SET
        status = 'completed',
        result = $4,
        completed_at = clock_timestamp(),
        locked_at = NULL,
        last_error = NULL

      WHERE id = $1
        AND innings_id = $2
        AND attempts = $3
        AND job_type = 'innings_summary'
        AND status = 'processing'

      RETURNING id
    `,
    [
      job.id,
      job.innings_id,
      job.attempts,
      JSON.stringify(summary),
    ]
  );

  return result.rows.length === 1;
}

export async function failInningsSummaryJob(job) {
  const exhausted = job.attempts >= 3;

  const result = await query(
    `
      UPDATE ai_jobs

      SET
        status = $3::varchar,

        available_at =
          clock_timestamp() +
          ($4::integer * INTERVAL '1 second'),

        locked_at = NULL,

        last_error = 'Innings summary generation failed',

        completed_at =
          CASE
            WHEN $3::varchar = 'failed'
              THEN clock_timestamp()
            ELSE NULL
          END

      WHERE id = $1
        AND attempts = $2
        AND status = 'processing'
        AND job_type = 'innings_summary'

      RETURNING status
    `,
    [
      job.id,
      job.attempts,
      exhausted ? 'failed' : 'pending',
      30 * 2 ** (job.attempts - 1),
    ]
  );

  return result.rows[0]?.status ?? null;
}

export async function getInningsSummaries(matchId) {
  const match = await query(
    'SELECT id FROM matches WHERE id = $1',
    [matchId]
  );

  if (!match.rows[0]) {
    return null;
  }

  const result = await query(
    `
      SELECT
        i.id AS "inningsId",

        i.cycle,

        i.innings_number AS innings,

        t.name AS "battingTeam",

        i.completed_at AS "completedAt",

        j.status,

        j.result

      FROM innings i

      JOIN teams t
        ON t.id = i.batting_team_id

      LEFT JOIN ai_jobs j
        ON j.innings_id = i.id
        AND j.job_type = 'innings_summary'

      WHERE i.match_id = $1
        AND i.status = 'completed'

      ORDER BY
        i.cycle DESC,
        i.innings_number DESC

      LIMIT 4
    `,
    [matchId]
  );

  return result.rows.map((row) => {
    const status = row.status ?? 'pending';

    let highlights = [];

    let source = null;

    if (status === 'completed') {
      const summary = JSON.parse(row.result);

      if (
        summary.inningsId !== row.inningsId ||
        summary.matchId !== matchId ||
        !Array.isArray(summary.highlights) ||
        summary.highlights.length !== 3
      ) {
        throw new Error(
          'Invalid stored innings summary'
        );
      }

      highlights = summary.highlights;

      source = summary.source === 'match-data'
        ? 'match-data'
        : 'gemini';
    }

    return {
      inningsId: row.inningsId,

      cycle: row.cycle,

      innings: row.innings,

      battingTeam: row.battingTeam,

      completedAt: row.completedAt,

      status,

      source,

      highlights,
    };
  });
}
