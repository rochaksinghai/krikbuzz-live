import {
  query,
  withTransaction,
} from '../db/pool.js';

import {
  HttpError,
} from '../utils/httpError.js';

import {
  moderateChat,
} from '../ai/moderation.service.js';

import {
  publishChat,
} from '../chat/chat.events.js';

const MESSAGE_LIMIT = 5;

export const QUICK_REACTIONS = Object.freeze([
  'What an over!',
  'Come on, team!',
  'That was a brilliant delivery!',
  'Good luck to both teams!',
  'What an exciting match!',
  'Well played by both teams!',
]);

async function reserveChatAttempt(
  matchId,
  userId
) {
  await withTransaction(async (client) => {
    const match = await client.query(
      'SELECT id FROM matches WHERE id = $1',
      [matchId]
    );

    if (!match.rows[0]) {
      throw new HttpError(
        404,
        'Match not found'
      );
    }

    // Serialize all chat attempts by this user.
    const user = await client.query(
      `
        SELECT id
        FROM users
        WHERE id = $1
        FOR UPDATE
      `,
      [userId]
    );

    if (!user.rows[0]) {
      throw new HttpError(
        401,
        'User not found'
      );
    }

    await client.query(
      `
        DELETE FROM chat_attempts

        WHERE user_id = $1
          AND attempted_at <=
            clock_timestamp() - INTERVAL '10 seconds'
      `,
      [userId]
    );

    const recent = await client.query(
      `
        SELECT COUNT(*)::integer AS count

        FROM chat_attempts

        WHERE user_id = $1
          AND attempted_at >
            clock_timestamp() - INTERVAL '10 seconds'
      `,
      [userId]
    );

    if (recent.rows[0].count >= MESSAGE_LIMIT) {
      throw new HttpError(
        429,
        'Maximum 5 messages per 10 seconds'
      );
    }

    await client.query(
      `
        INSERT INTO chat_attempts (user_id)
        VALUES ($1)
      `,
      [userId]
    );
  });
}

function mapMessage(row) {
  return {
    id: row.id,
    matchId: row.match_id,
    userId: row.user_id,
    name: row.name,
    text: row.text,
    createdAt: row.created_at,
  };
}

export async function sendChatMessage({
  matchId,
  user,
  text,
}) {
  // Count attempts before contacting the AI.
  // No database locks remain held during the AI request.
  await reserveChatAttempt(
    matchId,
    user.id
  );

  // Only exact server-approved phrases avoid a provider call.
  // All arbitrary user text still requires AI moderation.
  const allowed = QUICK_REACTIONS.includes(text)
    ? true
    : await moderateChat(text);

  if (allowed !== true) {
    throw new HttpError(
      422,
      'Message rejected by moderation'
    );
  }

  const result = await query(
    `
      INSERT INTO chat_messages (
        match_id,
        user_id,
        text,
        moderation_status
      )

      VALUES ($1, $2, $3, 'approved')

      RETURNING
        id,
        match_id,
        user_id,
        text,
        created_at
    `,
    [
      matchId,
      user.id,
      text,
    ]
  );

  const message = mapMessage({
    ...result.rows[0],
    name: user.name,
  });

  // Broadcast only after successful persistence.
  publishChat({
    type: 'chat',
    matchId,
    message,
  });

  return message;
}

export async function getChatHistory(matchId) {
  const match = await query(
    'SELECT id FROM matches WHERE id = $1',
    [matchId]
  );

  if (!match.rows[0]) {
    throw new HttpError(
      404,
      'Match not found'
    );
  }

  const result = await query(
    `
      SELECT
        c.id,
        c.match_id,
        c.user_id,
        c.text,
        c.created_at,
        u.name

      FROM chat_messages c

      JOIN users u
        ON u.id = c.user_id

      WHERE c.match_id = $1
        AND c.moderation_status = 'approved'

      ORDER BY
        c.created_at DESC,
        c.id DESC

      LIMIT 50
    `,
    [matchId]
  );

  return result.rows
    .reverse()
    .map(mapMessage);
}
