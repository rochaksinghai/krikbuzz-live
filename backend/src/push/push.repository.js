import {
  query,
  withTransaction,
} from '../db/pool.js';

import {
  HttpError,
} from '../utils/httpError.js';

export async function savePushSubscription({
  userId,
  matchId,
  subscription,
}) {
  return withTransaction(async (client) => {
    const match = await client.query(
      `
        SELECT last_seq
        FROM matches
        WHERE id = $1
        FOR UPDATE
      `,
      [matchId]
    );

    if (match.rowCount !== 1) {
      throw new HttpError(404, 'Match not found');
    }

    const existing = await client.query(
      `
        SELECT user_id, match_id, p256dh, auth
        FROM push_subscriptions
        WHERE endpoint = $1
        FOR UPDATE
      `,
      [subscription.endpoint]
    );

    if (existing.rowCount > 0) {
      const row = existing.rows[0];

      if (
        row.user_id !== userId ||
        row.match_id !== matchId ||
        row.p256dh !== subscription.keys.p256dh ||
        row.auth !== subscription.keys.auth
      ) {
        throw new HttpError(
          409,
          'Subscription already registered. Disable the previous subscription first.'
        );
      }

      return;
    }

    const counts = await client.query(
      `
        SELECT
          COUNT(*)::integer AS total,

          (
            COUNT(*) FILTER (
              WHERE user_id = $2
            )
          )::integer AS owned

        FROM push_subscriptions

        WHERE match_id = $1
      `,
      [matchId, userId]
    );

    if (
      counts.rows[0].owned >= 5 ||
      counts.rows[0].total >= 100
    ) {
      throw new HttpError(
        429,
        'Notification subscription limit reached'
      );
    }

    const inserted = await client.query(
      `
        INSERT INTO push_subscriptions (
          endpoint,
          user_id,
          match_id,
          p256dh,
          auth,
          last_seq
        )

        VALUES ($1, $2, $3, $4, $5, $6)

        ON CONFLICT (endpoint) DO NOTHING

        RETURNING endpoint
      `,
      [
        subscription.endpoint,
        userId,
        matchId,
        subscription.keys.p256dh,
        subscription.keys.auth,
        match.rows[0].last_seq,
      ]
    );

    if (inserted.rowCount !== 1) {
      throw new HttpError(
        409,
        'Subscription already registered'
      );
    }
  });
}

export async function deletePushSubscription({
  userId,
  matchId,
  endpoint,
}) {
  await query(
    `
      DELETE FROM push_subscriptions

      WHERE endpoint = $1
        AND user_id = $2
        AND match_id = $3
    `,
    [endpoint, userId, matchId]
  );
}

export async function removeExpiredSubscription(job) {
  await query(
    `
      DELETE FROM push_subscriptions

      WHERE endpoint = $1
        AND p256dh = $2
        AND auth = $3
        AND match_id = $4
    `,
    [
      job.endpoint,
      job.p256dh,
      job.auth,
      job.matchId,
    ]
  );
}

export async function claimWicketNotifications(
  matchId,
  limit = 20
) {
  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 20
  ) {
    throw new RangeError(
      'Invalid notification claim limit'
    );
  }

  const result = await query(
    `
      WITH candidates AS (
        SELECT
          s.endpoint,
          b.seq,
          b.score_runs,
          b.score_wickets,
          t.name AS batting_team,
          p.name AS dismissed_player

        FROM push_subscriptions s

        CROSS JOIN LATERAL (
          SELECT
            seq,
            innings_id,
            score_runs,
            score_wickets,
            dismissed_player_id

          FROM balls

          WHERE match_id = s.match_id
            AND seq > s.last_seq
            AND is_wicket = TRUE

            AND created_at >=
              clock_timestamp() - INTERVAL '2 minutes'

          ORDER BY seq ASC

          LIMIT 1
        ) b

        JOIN innings i
          ON i.id = b.innings_id

        JOIN teams t
          ON t.id = i.batting_team_id

        JOIN players p
          ON p.id = b.dismissed_player_id

        WHERE s.match_id = $1

        ORDER BY b.seq, s.endpoint

        LIMIT $2

        FOR UPDATE OF s SKIP LOCKED
      )

      UPDATE push_subscriptions s

      SET last_seq = c.seq

      FROM candidates c

      WHERE s.endpoint = c.endpoint

      RETURNING
        s.endpoint,
        s.p256dh,
        s.auth,
        s.match_id AS "matchId",
        c.seq,
        c.score_runs AS "scoreRuns",
        c.score_wickets AS "scoreWickets",
        c.batting_team AS "battingTeam",
        c.dismissed_player AS "dismissedPlayer"
    `,
    [matchId, limit]
  );

  return result.rows;
}
