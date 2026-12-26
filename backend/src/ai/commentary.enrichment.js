import { env } from '../config/env.js';

import { query } from '../db/pool.js';

import {
  getBallFactsBatch,
} from './commentary.repository.js';

import {
  buildCommentaryOptions,
} from './commentary.service.js';

import {
  generateCompactCommentaryBatch,
  MAX_COMPACT_BATCH_SIZE,
} from './commentary.compact.service.js';

export async function processNextCommentaryEnrichment({
  matchId = env.DEMO_MATCH_ID,

  batchSize = MAX_COMPACT_BATCH_SIZE,

  generate = generateCompactCommentaryBatch,
} = {}) {
  if (
    !Number.isInteger(batchSize) ||
    batchSize < 1 ||
    batchSize > MAX_COMPACT_BATCH_SIZE
  ) {
    throw new RangeError('Invalid enrichment batch size');
  }

  const candidates = await query(
    `
      SELECT b.id

      FROM balls b

      JOIN ai_jobs j
        ON j.ball_id = b.id

      WHERE b.match_id = $1
        AND b.commentary_source = 'match-data'
        AND j.job_type = 'ball_commentary'
        AND j.status = 'completed'
        AND b.created_at >=
          clock_timestamp() - INTERVAL '15 minutes'

      ORDER BY b.seq DESC

      LIMIT $2::integer
    `,

    [matchId, batchSize]
  );

  if (candidates.rows.length === 0) {
    return null;
  }

  const ballIds = candidates.rows.map(row => row.id);

  const balls = [];

  // Reuse the original authoritative ball-facts reader.
  for (let index = 0; index < ballIds.length; index += 24) {
    balls.push(
      ...await getBallFactsBatch(
        ballIds.slice(index, index + 24)
      )
    );
  }

  balls.sort((a, b) => a.seq - b.seq);

  if (
    balls.length !== ballIds.length ||
    balls.some(ball => ball.matchId !== matchId)
  ) {
    throw new Error('Enrichment ball facts incomplete');
  }

  let generated;

  try {
    generated = await generate(balls);

  } catch (error) {
    if (error?.status !== 503) throw error;

    return {
      status: 'unavailable',
      updatedCount: 0,
      events: [],
    };
  }

  if (
    !Array.isArray(generated) ||
    generated.length !== balls.length
  ) {
    throw new Error('Invalid compact commentary batch');
  }

  const selections = new Map(
    generated.map(item => [item.ballId, item])
  );

  if (selections.size !== balls.length) {
    throw new Error('Duplicate compact commentary');
  }

  const payload = balls.map(ball => {
    const item = selections.get(ball.id);

    if (
      !item ||
      item.seq !== ball.seq ||
      !buildCommentaryOptions(ball)
        .includes(item.commentary)
    ) {
      throw new Error('Ungrounded compact commentary');
    }

    return {
      ball_id: ball.id,
      seq: ball.seq,
      commentary: item.commentary,
    };
  });

  // A single atomic SQL statement upgrades only
  // completed, still-fallback commentary.
  const updated = await query(
    `
      WITH input AS (
        SELECT *
        FROM jsonb_to_recordset($2::jsonb) AS i(
          ball_id uuid,
          seq integer,
          commentary text
        )
      ),

      changed AS (
        UPDATE balls b

        SET
          commentary = i.commentary,
          commentary_source = 'gemini'

        FROM input i

        WHERE b.id = i.ball_id
          AND b.seq = i.seq
          AND b.match_id = $1
          AND b.commentary_source = 'match-data'

          AND EXISTS (
            SELECT 1
            FROM ai_jobs j
            WHERE j.ball_id = b.id
              AND j.job_type = 'ball_commentary'
              AND j.status = 'completed'
          )

        RETURNING b.id, b.seq, b.commentary
      )

      UPDATE ai_jobs j

      SET result = c.commentary

      FROM changed c

      WHERE j.ball_id = c.id
        AND j.job_type = 'ball_commentary'
        AND j.status = 'completed'

      RETURNING c.id, c.seq
    `,

    [matchId, JSON.stringify(payload)]
  );

  if (updated.rows.length > 0) {
    console.info(
      '[Gemini] Compact enrichment persisted:',
      updated.rows.length
    );
  }

  // Existing frontend commentary recovery retrieves
  // persisted updates. Avoid a 216-event socket burst.
  return {
    status: 'completed',
    updatedCount: updated.rows.length,
    events: [],
  };
}
