import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
} from 'vitest';

import { randomUUID } from 'node:crypto';

import {
  query,
  withTransaction,
  closePool,
} from '../../src/db/pool.js';

describe('PostgreSQL database integration', () => {
  // Verify database isolation before executing write tests.
  beforeAll(async () => {
    const result = await query(
      'SELECT current_database() AS name'
    );

    if (result.rows[0].name !== 'krikbuzz_live_test') {
      throw new Error(
        'Integration tests require the isolated test database'
      );
    }
  });

  afterAll(async () => {
    await closePool();
  });

  // TEST 1: Database isolation
  it('uses the isolated test database', async () => {
    const result = await query(
      'SELECT current_database() AS name'
    );

    expect(result.rows[0].name)
      .toBe('krikbuzz_live_test');
  });

  // TEST 2: Migration history
  it('contains both required migrations', async () => {
    const result = await query(`
      SELECT filename
      FROM schema_migrations
      ORDER BY filename
    `);

    expect(
      result.rows.map((row) => row.filename)
    ).toEqual(
      expect.arrayContaining([
        '001_initial_schema.sql',
        '002_seed_demo.sql',
      ])
    );
  });

  // TEST 3: Mandatory demo match
  it('contains the mandatory demo match', async () => {
    const result = await query(
      `SELECT id, status, overs_limit
       FROM matches
       WHERE id = $1`,
      ['demo']
    );

    expect(result.rowCount).toBe(1);
    expect(result.rows[0].status).toBe('live');
    expect(result.rows[0].overs_limit).toBe(20);
  });

  // TEST 4: Team squads
  it('contains eleven players per team', async () => {
    const result = await query(`
      SELECT team_id, COUNT(*)::int AS count
      FROM players
      GROUP BY team_id
      ORDER BY team_id
    `);

    expect(result.rows).toEqual([
      { team_id: 'australia', count: 11 },
      { team_id: 'india', count: 11 },
    ]);
  });

  // TEST 5: Invalid user role
  it('rejects invalid user roles', async () => {
    const email = `${randomUUID()}@example.test`;

    await expect(
      query(
        `INSERT INTO users
         (name, email, password_hash, role)
         VALUES ($1, $2, $3, $4)`,
        ['Test User', email, 'test-only', 'owner']
      )
    ).rejects.toMatchObject({
      code: '23514',
    });
  });

  // TEST 6: Duplicate email prevention
  it('rejects duplicate user emails', async () => {
    const email = `${randomUUID()}@example.test`;

    await expect(
      withTransaction(async (client) => {
        const sql = `
          INSERT INTO users
          (name, email, password_hash)
          VALUES ($1, $2, $3)
        `;

        const values = [
          'Test User',
          email,
          'test-only',
        ];

        await client.query(sql, values);
        await client.query(sql, values);
      })
    ).rejects.toMatchObject({
      code: '23505',
    });
  });

  // TEST 7: Transaction rollback
  it('rolls back failed transactions', async () => {
    const email = `${randomUUID()}@example.test`;

    await expect(
      withTransaction(async (client) => {
        await client.query(
          `INSERT INTO users
           (name, email, password_hash)
           VALUES ($1, $2, $3)`,
          ['Rollback Test', email, 'test-only']
        );

        throw new Error('Intentional rollback');
      })
    ).rejects.toThrow('Intentional rollback');

    const result = await query(
      'SELECT id FROM users WHERE email = $1',
      [email]
    );

    expect(result.rowCount).toBe(0);
  });

  // TEST 8: Successful transaction commit
  it('commits successful transactions', async () => {
    const email = `${randomUUID()}@example.test`;

    try {
      await withTransaction(async (client) => {
        await client.query(
          `INSERT INTO users
           (name, email, password_hash)
           VALUES ($1, $2, $3)`,
          ['Commit Test', email, 'test-only']
        );
      });

      const result = await query(
        'SELECT role FROM users WHERE email = $1',
        [email]
      );

      expect(result.rowCount).toBe(1);
      expect(result.rows[0].role).toBe('fan');
    } finally {
      await query(
        'DELETE FROM users WHERE email = $1',
        [email]
      );
    }
  });

  // TEST 9: Duplicate prediction prevention
  it('rejects duplicate predictions', async () => {
    const email = `${randomUUID()}@example.test`;

    await expect(
      withTransaction(async (client) => {
        const user = await client.query(
          `INSERT INTO users
           (name, email, password_hash)
           VALUES ($1, $2, $3)
           RETURNING id`,
          ['Prediction Test', email, 'test-only']
        );

        const innings = await client.query(`
          SELECT id
          FROM innings
          WHERE match_id = 'demo'
            AND status = 'active'
        `);

        expect(innings.rowCount).toBe(1);

        const sql = `
          INSERT INTO predictions
          (
            user_id,
            match_id,
            innings_id,
            over_number,
            bucket
          )
          VALUES ($1, $2, $3, $4, $5)
        `;

        const values = [
          user.rows[0].id,
          'demo',
          innings.rows[0].id,
          0,
          '6-10',
        ];

        await client.query(sql, values);
        await client.query(sql, values);
      })
    ).rejects.toMatchObject({
      code: '23505',
    });
  });
});