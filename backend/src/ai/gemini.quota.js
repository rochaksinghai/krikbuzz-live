import {
  query,
  withTransaction,
} from '../db/pool.js';

export const DAILY_LIMITS = Object.freeze({
  commentary: 180,
  summary: 96,
  qa: 60,
  chat: 100,
});

export const TOTAL_DAILY_LIMIT = 450;
export const MINUTE_LIMIT = 10;

const PACE_SECONDS = Object.freeze({
  commentary: 480,
  summary: 900,
  qa: 0,
  chat: 0,
});

export async function reserveGeminiRequest({
  model,
  purpose,
  retry = false,
}) {
  if (
    typeof model !== 'string' ||
    !model ||
    !Object.hasOwn(DAILY_LIMITS, purpose)
  ) {
    throw new Error('Invalid AI quota request');
  }

  return withTransaction(async (client) => {
    await client.query(
      `
        INSERT INTO ai_provider_state (model)
        VALUES ($1)
        ON CONFLICT (model) DO NOTHING
      `,
      [model]
    );

    await client.query(
      `
        SELECT model
        FROM ai_provider_state
        WHERE model = $1
        FOR UPDATE
      `,
      [model]
    );

    const clock = await client.query(
      `
        WITH t AS (
          SELECT clock_timestamp() AS now_at
        )
        SELECT
          t.now_at,

          (
            date_trunc(
              'day',
              t.now_at AT TIME ZONE 'America/Los_Angeles'
            ) AT TIME ZONE 'America/Los_Angeles'
          ) AS day_start,

          s.cooldown_until > t.now_at AS cooling

        FROM t
        CROSS JOIN ai_provider_state s
        WHERE s.model = $1
      `,
      [model]
    );

    const {
      now_at: now,
      day_start: dayStart,
      cooling,
    } = clock.rows[0];

    if (cooling) {
      return {
        allowed: false,
        reason: 'provider-cooldown',
      };
    }

    const counts = await client.query(
      `
        SELECT
          COUNT(*) FILTER (
            WHERE requested_at >= $2::timestamptz
          )::int AS daily_count,

          COUNT(*) FILTER (
            WHERE requested_at >= $2::timestamptz
              AND purpose = $4
          )::int AS purpose_count,

          COUNT(*) FILTER (
            WHERE requested_at >=
              $3::timestamptz - INTERVAL '1 minute'
          )::int AS minute_count,

          COALESCE(
            BOOL_OR(
              purpose = $4
              AND requested_at >=
                $3::timestamptz -
                ($5::integer * INTERVAL '1 second')
            ),
            FALSE
          ) AS paced

        FROM ai_provider_requests

        WHERE model = $1

          AND requested_at >= LEAST(
            $2::timestamptz,

            $3::timestamptz -
              (
                GREATEST(60, $5::integer) *
                INTERVAL '1 second'
              )
          )
      `,
      [
        model,
        dayStart,
        now,
        purpose,
        PACE_SECONDS[purpose],
      ]
    );

    const usage = counts.rows[0];

    if (usage.daily_count >= TOTAL_DAILY_LIMIT) {
      return {
        allowed: false,
        reason: 'daily-budget',
      };
    }

    if (usage.purpose_count >= DAILY_LIMITS[purpose]) {
      return {
        allowed: false,
        reason: 'purpose-budget',
      };
    }

    if (usage.minute_count >= MINUTE_LIMIT) {
      return {
        allowed: false,
        reason: 'minute-budget',
      };
    }

    if (
      retry !== true &&
      PACE_SECONDS[purpose] > 0 &&
      usage.paced
    ) {
      return {
        allowed: false,
        reason: 'background-pacing',
      };
    }

    await client.query(
      `
        INSERT INTO ai_provider_requests (
          model,
          purpose,
          requested_at
        )
        VALUES ($1, $2, $3)
      `,
      [model, purpose, now]
    );

    return {
      allowed: true,
    };
  });
}

export async function recordGemini429({
  model,
  response,
}) {
  let cooldownSeconds = 900;

  const retryAfter =
    response.headers.get('retry-after');

  if (retryAfter) {
    const seconds = /^\d+$/.test(retryAfter)
      ? Number(retryAfter)
      : Math.ceil(
          (Date.parse(retryAfter) - Date.now()) / 1000
        );

    if (Number.isFinite(seconds)) {
      cooldownSeconds = Math.min(
        86400,
        Math.max(cooldownSeconds, seconds)
      );
    }
  }

  let dailyQuotaExceeded = false;

  try {
    const body = await response.clone().json();

    const details = JSON.stringify(
      body?.error?.details ?? []
    );

    dailyQuotaExceeded =
      /per[\s_-]*day|daily|requestsperday|\brpd\b/i
        .test(details);

  } catch {
    // A malformed upstream error still triggers cooldown.
  }

  await query(
    `
      UPDATE ai_provider_state

      SET cooldown_until = GREATEST(
        cooldown_until,

        clock_timestamp() +
          ($2::integer * INTERVAL '1 second'),

        CASE
          WHEN $3::boolean THEN (
            (
              date_trunc(
                'day',
                clock_timestamp()
                  AT TIME ZONE 'America/Los_Angeles'
              ) + INTERVAL '1 day'
            ) AT TIME ZONE 'America/Los_Angeles'
          )

          ELSE '-infinity'::timestamptz
        END
      )

      WHERE model = $1
    `,
    [
      model,
      cooldownSeconds,
      dailyQuotaExceeded,
    ]
  );

  console.warn(
    '[Gemini] Shared provider cooldown activated'
  );
}

export const geminiQuota = Object.freeze({
  reserve: reserveGeminiRequest,
  record429: recordGemini429,
});
