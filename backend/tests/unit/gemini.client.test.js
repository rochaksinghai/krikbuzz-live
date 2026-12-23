import {
  describe,
  it,
  expect,
  vi,
} from 'vitest';

import {
  generateGeminiJson,
} from '../../src/ai/gemini.client.js';

function response(body, status = 200) {
  return new Response(
    JSON.stringify(body),
    {
      status,
      headers: {
        'Content-Type': 'application/json',
      },
    }
  );
}

function generate(fetchImpl, overrides = {}) {
  return generateGeminiJson({
    apiKey: 'test-only-api-key',
    model: 'test-model',
    systemInstruction: 'Return JSON only.',
    input: {
      message: 'Excellent batting!',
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
    fetchImpl,
    ...overrides,
  });
}

describe('Gemini structured JSON client', () => {
  it('parses a successful structured response', async () => {
    const fetchImpl = vi.fn(async () =>
      response({
        candidates: [{
          finishReason: 'STOP',
          content: {
            parts: [{
              text: '{"allowed":true}',
            }],
          },
        }],
      })
    );

    await expect(generate(fetchImpl))
      .resolves.toEqual({
        blocked: false,
        data: {
          allowed: true,
        },
      });

    const [url, options] =
      fetchImpl.mock.calls[0];

    expect(url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/test-model:generateContent'
    );

    expect(options.method).toBe('POST');

    expect(
      options.headers['x-goog-api-key']
    ).toBe('test-only-api-key');

    const body = JSON.parse(options.body);

    expect(
      body.generationConfig.responseMimeType
    ).toBe('application/json');

    expect(
      body.generationConfig.responseJsonSchema
    ).toBeDefined();
  });

  it('handles prompt safety blocks', async () => {
    const fetchImpl = vi.fn(async () =>
      response({
        promptFeedback: {
          blockReason: 'SAFETY',
        },
      })
    );

    await expect(generate(fetchImpl))
      .resolves.toEqual({
        blocked: true,
        data: null,
      });
  });

  it('handles candidate safety blocks', async () => {
    const fetchImpl = vi.fn(async () =>
      response({
        candidates: [{
          finishReason: 'SAFETY',
        }],
      })
    );

    await expect(generate(fetchImpl))
      .resolves.toEqual({
        blocked: true,
        data: null,
      });
  });

  it('ignores internal thought parts', async () => {
    const fetchImpl = vi.fn(async () =>
      response({
        candidates: [{
          finishReason: 'STOP',
          content: {
            parts: [
              {
                thought: true,
                text: 'Internal reasoning',
              },
              {
                text: '{"allowed":false}',
              },
            ],
          },
        }],
      })
    );

    await expect(generate(fetchImpl))
      .resolves.toEqual({
        blocked: false,
        data: {
          allowed: false,
        },
      });
  });

  it.each([401, 403, 429, 500, 503])(
    'maps upstream HTTP %s to service unavailable',
    async (status) => {
      const fetchImpl = vi.fn(async () =>
        response({
          error: {
            message: 'Upstream failure',
          },
        }, status)
      );

      await expect(generate(fetchImpl))
        .rejects.toMatchObject({
          status: 503,
        });
    }
  );

  it('rejects malformed JSON', async () => {
    const fetchImpl = vi.fn(async () =>
      response({
        candidates: [{
          finishReason: 'STOP',
          content: {
            parts: [{
              text: 'not valid JSON',
            }],
          },
        }],
      })
    );

    await expect(generate(fetchImpl))
      .rejects.toMatchObject({
        status: 503,
      });
  });

  it('rejects incomplete responses', async () => {
    const fetchImpl = vi.fn(async () =>
      response({
        candidates: [{
          finishReason: 'MAX_TOKENS',
        }],
      })
    );

    await expect(generate(fetchImpl))
      .rejects.toMatchObject({
        status: 503,
      });
  });

  it('rejects empty responses', async () => {
    const fetchImpl = vi.fn(async () =>
      response({})
    );

    await expect(generate(fetchImpl))
      .rejects.toMatchObject({
        status: 503,
      });
  });

  it('handles network failures', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error('Network failure');
    });

    await expect(generate(fetchImpl))
      .rejects.toMatchObject({
        status: 503,
      });
  });

  it('does not call the provider without an API key', async () => {
    const fetchImpl = vi.fn();

    await expect(
      generate(fetchImpl, {
        apiKey: '',
      })
    ).rejects.toMatchObject({
      status: 503,
    });

    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('retries one transient provider failure', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(
        response({
          error: { status: 'UNAVAILABLE' },
        }, 503)
      )
      .mockResolvedValueOnce(
        response({
          candidates: [{
            finishReason: 'STOP',
            content: {
              parts: [{
                text: '{"allowed":true}',
              }],
            },
          }],
        })
      );

    await expect(generate(fetchImpl))
      .resolves.toEqual({
        blocked: false,
        data: { allowed: true },
      });

    expect(fetchImpl)
      .toHaveBeenCalledTimes(2);

    expect(fetchImpl.mock.calls[0][1].signal)
      .toBe(fetchImpl.mock.calls[1][1].signal);
  });

  it.each([400, 401, 403, 429])(
    'does not retry HTTP %s',
    async (status) => {
      const fetchImpl = vi.fn(async () =>
        response({
          error: { status },
        }, status)
      );

      await expect(generate(fetchImpl))
        .rejects.toMatchObject({
          status: 503,
        });

      expect(fetchImpl)
        .toHaveBeenCalledTimes(1);
    }
  );

  it('stops after one unsuccessful retry', async () => {
    const fetchImpl = vi.fn(async () =>
      response({
        error: { status: 'UNAVAILABLE' },
      }, 503)
    );

    await expect(generate(fetchImpl))
      .rejects.toMatchObject({
        status: 503,
      });

    expect(fetchImpl)
      .toHaveBeenCalledTimes(2);
  });

  it('does not exceed the shared timeout budget', async () => {
    const fetchImpl = vi.fn(async () =>
      response({
        error: { status: 'UNAVAILABLE' },
      }, 503)
    );

    await expect(
      generate(fetchImpl, {
        timeoutMs: 50,
      })
    ).rejects.toMatchObject({
      status: 503,
    });

    expect(fetchImpl)
      .toHaveBeenCalledTimes(1);
  });

});
