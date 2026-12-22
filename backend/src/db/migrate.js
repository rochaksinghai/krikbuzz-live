import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createHash } from 'node:crypto';

import { pool, closePool } from './pool.js';

const migrationsDir = fileURLToPath(
  new URL('../../migrations/', import.meta.url)
);

async function migrate() {
  const client = await pool.connect();

  let releaseError;

  try {
    await client.query('BEGIN');

    // Prevent concurrent migration execution.
    await client.query(
      'SELECT pg_advisory_xact_lock($1)',
      [724601]
    );

    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename TEXT PRIMARY KEY,
        checksum TEXT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    const files = (await readdir(migrationsDir))
      .filter((file) => /^\d+_.*\.sql$/.test(file))
      .sort();

    for (const filename of files) {
      const sql = await readFile(
        path.join(migrationsDir, filename),
        'utf8'
      );

      const normalizedSql = sql
        .replace(/^\uFEFF/, '')
        .replace(/\r\n/g, '\n');

      const checksum = createHash('sha256')
        .update(normalizedSql)
        .digest('hex');

      const existing = await client.query(
        `SELECT checksum
         FROM schema_migrations
         WHERE filename = $1`,
        [filename]
      );

      if (existing.rowCount > 0) {
        if (existing.rows[0].checksum !== checksum) {
          throw new Error(
            `Applied migration modified: ${filename}`
          );
        }

        console.log(`Skipped: ${filename}`);

        continue;
      }

      if (!normalizedSql.trim()) {
        throw new Error(
          `Empty migration: ${filename}`
        );
      }

      await client.query(normalizedSql);

      await client.query(
        `INSERT INTO schema_migrations
         (filename, checksum)
         VALUES ($1, $2)`,
        [filename, checksum]
      );

      console.log(`Prepared: ${filename}`);
    }

    await client.query('COMMIT');

    console.log('All migrations completed successfully');
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      releaseError = rollbackError;
    }

    throw error;
  } finally {
    client.release(releaseError);
  }
}

try {
  await migrate();
} catch (error) {
  console.error('Migration failed:', error.message);

  process.exitCode = 1;
} finally {
  await closePool();
}