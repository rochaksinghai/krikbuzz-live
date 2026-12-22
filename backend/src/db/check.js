import { query, closePool } from './pool.js';

try {
  const result = await query(`
    SELECT
      current_database() AS database,
      current_user AS username,
      current_schema() AS schema,
      current_setting('server_version') AS version
  `);

  console.log('Database connection successful');

  console.table(result.rows);
} catch (error) {
  console.error(
    'Database connection failed:',
    error.code || error.name
  );

  process.exitCode = 1;
} finally {
  await closePool();
}