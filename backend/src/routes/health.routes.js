import { Router } from 'express';

import { query } from '../db/pool.js';

const router = Router();

router.get('/health', (_req, res) => {
  return res.status(200).json({
    status: 'ok',
  });
});

router.get('/health/clock', async (_req, res) => {
  const result = await query(`
    SELECT
      FLOOR(
        EXTRACT(EPOCH FROM clock_timestamp()) * 1000
      )::bigint AS now_ms
  `);

  const databaseTimeMs = Number(
    result.rows[0].now_ms
  );

  if (!Number.isSafeInteger(databaseTimeMs)) {
    throw new Error('Invalid database clock');
  }

  res.set('Cache-Control', 'no-store');

  return res.json({
    databaseTimeMs,
  });
});

export default router;
