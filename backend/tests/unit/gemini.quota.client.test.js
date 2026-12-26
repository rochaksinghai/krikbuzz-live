import {
  describe,
  it,
  expect,
  vi,
} from 'vitest';

import {
  generateGeminiJson,
} from '../../src/ai/gemini.client.js';

function request(fetchImpl, quota) {
  return generateGeminiJson({
    apiKey: 'test-only-key',

    model: 'test-model',

    purpose: 'chat',

    systemInstruction: 'Return structured JSON',

    input: {
      message: 'Good cricket!',
    },

    schema: {
      type: 'object',
      properties: {
        allowed: {
          type: 'boolean',
        },
      },
      required: ['allowed'],
    },

    quota,

    fetchImpl,
  });
}

describe('Gemini quota guarded client', () => {
  it('never contacts Gemini when quota is denied', async () => {
    const fetchImpl = vi.fn();

    const quota = {
      reserve: vi.fn(async () => ({
        allowed: false,
        reason: 'daily-budget',
      })),

      record429: vi.fn(),
    };

    await expect(
      request(fetchImpl, quota)
    ).rejects.toMatchObject({
      status: 503,
    });

    expect(fetchImpl)
      .not.toHaveBeenCalled();
  });

  it('reserves every outbound retry independently', async () => {
    const quota = {
      reserve: vi.fn()
        .mockResolvedValueOnce({
          allowed: true,
        })
        .mockResolvedValueOnce({
          allowed: false,
        }),

      record429: vi.fn(),
    };

    const fetchImpl = vi.fn(async () =>
      new Response(
        '{}',
        { status: 503 }
      )
    );

    await expect(
      request(fetchImpl, quota)
    ).rejects.toMatchObject({
      status: 503,
    });

    expect(quota.reserve)
      .toHaveBeenCalledTimes(2);

    expect(fetchImpl)
      .toHaveBeenCalledTimes(1);

    expect(quota.reserve)
      .toHaveBeenCalledWith({
        model: 'test-model',
        purpose: 'chat',
      });
  });

  it('recovers from a transient background provider failure', async () => {
    const quota = {
      reserve: vi.fn(async () => ({ allowed: true })),
      record429: vi.fn(),
    };

    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(
        new Response('{}', { status: 503 })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({
          candidates: [{
            finishReason: 'STOP',
            content: {
              parts: [{
                text: '{"allowed":true}',
              }],
            },
          }],
        }), { status: 200 })
      );

    const result = await generateGeminiJson({
      apiKey: 'test-only-key',
      model: 'test-model',
      purpose: 'commentary',
      systemInstruction: 'Return structured JSON',
      input: {},
      schema: {
        type: 'object',
        properties: {
          allowed: { type: 'boolean' },
        },
        required: ['allowed'],
      },
      quota,
      fetchImpl,
    });

    expect(result.data.allowed).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(2);

    expect(quota.reserve).toHaveBeenNthCalledWith(1, {
      model: 'test-model',
      purpose: 'commentary',
    });

    expect(quota.reserve).toHaveBeenNthCalledWith(2, {
      model: 'test-model',
      purpose: 'commentary',
      retry: true,
    });
  });

  it('registers HTTP 429 without retrying', async () => {
    const quota = {
      reserve: vi.fn(async () => ({
        allowed: true,
      })),

      record429: vi.fn(async () => {}),
    };

    const response = new Response(
      '{}',
      { status: 429 }
    );

    const fetchImpl = vi.fn(async () =>
      response
    );

    await expect(
      request(fetchImpl, quota)
    ).rejects.toMatchObject({
      status: 503,
    });

    expect(fetchImpl)
      .toHaveBeenCalledTimes(1);

    expect(quota.record429)
      .toHaveBeenCalledWith({
        model: 'test-model',
        response,
      });
  });

  it('fails closed if the quota database is unavailable', async () => {
    const fetchImpl = vi.fn();

    const quota = {
      reserve: vi.fn(async () => {
        throw new Error('Database unavailable');
      }),

      record429: vi.fn(),
    };

    await expect(
      request(fetchImpl, quota)
    ).rejects.toMatchObject({
      status: 503,
    });

    expect(fetchImpl)
      .not.toHaveBeenCalled();
  });
});
