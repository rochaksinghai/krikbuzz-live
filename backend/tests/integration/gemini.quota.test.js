import {
  describe,
  it,
  expect,
  beforeAll,
  beforeEach,
  afterEach,
  afterAll,
} from 'vitest';

import { randomUUID } from 'node:crypto';

import {
  query,
  closePool,
} from '../../src/db/pool.js';

import {
  reserveGeminiRequest,
  recordGemini429,
  DAILY_LIMITS,
  TOTAL_DAILY_LIMIT,
  MINUTE_LIMIT,
} from '../../src/ai/gemini.quota.js';

describe('Persistent Gemini quota management', () => {
  let model;

  beforeAll(async () => {
    const result = await query(
      'SELECT current_database() AS name'
    );

    expect(result.rows[0].name)
      .toBe('krikbuzz_live_test');
  });

  beforeEach(() => {
    model = `test-quota-${randomUUID()}`;
  });

  afterEach(async () => {
    if (model) {
      await query(
        'DELETE FROM ai_provider_state WHERE model = $1',
        [model]
      );
    }
  });

  afterAll(async () => {
    await closePool();
  });

  const reserve = (purpose) =>
    reserveGeminiRequest({
      model,
      purpose,
    });

  async function seed(count, purpose) {
    await query(
      `
        INSERT INTO ai_provider_state (model)
        VALUES ($1)
        ON CONFLICT DO NOTHING
      `,
      [model]
    );

    await query(
      `
        INSERT INTO ai_provider_requests (
          model,
          purpose
        )

        SELECT $1, $2
        FROM generate_series(1, $3::integer)
      `,
      [model, purpose, count]
    );
  }

  it('records an allowed provider request', async () => {
    expect(await reserve('qa'))
      .toEqual({ allowed: true });

    const result = await query(
      `
        SELECT purpose
        FROM ai_provider_requests
        WHERE model = $1
      `,
      [model]
    );

    expect(result.rows).toEqual([
      { purpose: 'qa' },
    ]);
  });

  it('enforces minute quota under concurrent requests', async () => {
    const reservations = await Promise.all(
      Array.from(
        { length: 20 },
        () => reserve('chat')
      )
    );

    const allowed = reservations.filter(
      (result) => result.allowed
    );

    const denied = reservations.filter(
      (result) => !result.allowed
    );

    expect(allowed).toHaveLength(MINUTE_LIMIT);

    expect(denied).toHaveLength(
      20 - MINUTE_LIMIT
    );

    expect(
      denied.every(
        (result) => result.reason === 'minute-budget'
      )
    ).toBe(true);

    const persisted = await query(
      `
        SELECT COUNT(*)::int AS count
        FROM ai_provider_requests
        WHERE model = $1
      `,
      [model]
    );

    expect(persisted.rows[0].count)
      .toBe(MINUTE_LIMIT);
  });

  it('enforces isolated feature budgets', async () => {
    await seed(DAILY_LIMITS.qa, 'qa');

    expect(await reserve('qa')).toEqual({
      allowed: false,
      reason: 'purpose-budget',
    });
  });

  it('enforces the overall daily budget', async () => {
    await seed(TOTAL_DAILY_LIMIT, 'commentary');

    expect(await reserve('chat')).toEqual({
      allowed: false,
      reason: 'daily-budget',
    });
  });

  it('paces background commentary independently', async () => {
    expect(await reserve('commentary'))
      .toEqual({ allowed: true });

    expect(await reserve('commentary')).toEqual({
      allowed: false,
      reason: 'background-pacing',
    });

    expect(await reserve('summary'))
      .toEqual({ allowed: true });

    expect(await reserve('chat'))
      .toEqual({ allowed: true });

    expect(await reserve('qa'))
      .toEqual({ allowed: true });
  });

  it.each(['commentary', 'summary'])(
    'allows a guarded retry without disabling %s pacing',
    async (purpose) => {
      expect(await reserve(purpose))
        .toEqual({ allowed: true });

      expect(await reserveGeminiRequest({
        model,
        purpose,
        retry: true,
      })).toEqual({ allowed: true });

      expect(await reserve(purpose)).toEqual({
        allowed: false,
        reason: 'background-pacing',
      });

      const result = await query(
        'SELECT COUNT(*)::int AS count FROM ai_provider_requests WHERE model = $1',
        [model]
      );

      expect(result.rows[0].count).toBe(2);
    }
  );

  it.each([
    ['minute-budget', MINUTE_LIMIT, 'chat', 'commentary'],
    ['purpose-budget', DAILY_LIMITS.summary, 'summary', 'summary'],
    ['daily-budget', TOTAL_DAILY_LIMIT, 'commentary', 'summary'],
  ])(
    'enforces %s on retries',
    async (reason, count, seedPurpose, purpose) => {
      await seed(count, seedPurpose);

      expect(await reserveGeminiRequest({
        model,
        purpose,
        retry: true,
      })).toEqual({
        allowed: false,
        reason,
      });
    }
  );

  it('enforces shared cooldown on retries', async () => {
    await reserve('commentary');

    await recordGemini429({
      model,
      response: new Response('{}', { status: 429 }),
    });

    expect(await reserveGeminiRequest({
      model,
      purpose: 'commentary',
      retry: true,
    })).toEqual({
      allowed: false,
      reason: 'provider-cooldown',
    });
  });

  it('paces background innings summaries', async () => {
    expect(await reserve('summary'))
      .toEqual({ allowed: true });

    expect(await reserve('summary')).toEqual({
      allowed: false,
      reason: 'background-pacing',
    });
  });

  it('does not count requests from the previous Pacific day', async () => {
    await query(
      `
        INSERT INTO ai_provider_state (model)
        VALUES ($1)
      `,
      [model]
    );

    await query(
      `
        INSERT INTO ai_provider_requests (
          model,
          purpose,
          requested_at
        )

        SELECT
          $1,
          'qa',

          (
            date_trunc(
              'day',

              clock_timestamp()
                AT TIME ZONE 'America/Los_Angeles'
            ) AT TIME ZONE 'America/Los_Angeles'
          ) - INTERVAL '20 minutes'

        FROM generate_series(1, 60)
      `,
      [model]
    );

    expect(await reserve('qa'))
      .toEqual({ allowed: true });
  });

  it('shares provider cooldown across all AI features', async () => {
    await reserve('qa');

    await recordGemini429({
      model,

      response: new Response(
        '{}',
        { status: 429 }
      ),
    });

    for (const purpose of [
      'commentary',
      'summary',
      'qa',
      'chat',
    ]) {
      expect(await reserve(purpose)).toEqual({
        allowed: false,
        reason: 'provider-cooldown',
      });
    }
  });

  it('holds detected daily quota failures until the next quota day', async () => {
    await reserve('qa');

    await recordGemini429({
      model,

      response: new Response(
        JSON.stringify({
          error: {
            details: [
              {
                quotaId: 'GenerateRequestsPerDay',
              },
            ],
          },
        }),

        { status: 429 }
      ),
    });

    const result = await query(
      `
        SELECT cooldown_until >= (
          (
            date_trunc(
              'day',

              clock_timestamp()
                AT TIME ZONE 'America/Los_Angeles'
            ) + INTERVAL '1 day'
          ) AT TIME ZONE 'America/Los_Angeles'
        ) AS valid

        FROM ai_provider_state
        WHERE model = $1
      `,
      [model]
    );

    expect(result.rows[0].valid).toBe(true);
  });
});
