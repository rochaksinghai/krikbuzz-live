import { setTimeout as delay } from 'node:timers/promises';

import { env } from '../config/env.js';

import { geminiQuota } from './gemini.quota.js';

import {
  HttpError,
} from '../utils/httpError.js';

const RETRYABLE_STATUS = new Set([
  500,
  502,
  503,
  504,
]);

async function fetchWithRetry(
  fetchImpl,
  endpoint,
  options
) {
  const first = await fetchImpl(
    endpoint,
    options
  );

  if (
    !RETRYABLE_STATUS.has(first.status) ||
    options.signal.aborted
  ) {
    return first;
  }

  console.warn(
    '[Gemini] Transient HTTP error, retrying once:',
    first.status
  );

  await first.body?.cancel().catch(() => {});

  await delay(
    300 + Math.floor(Math.random() * 200),
    undefined,
    {
      signal: options.signal,
    }
  );

  return fetchImpl(
    endpoint,
    options,
    true
  );
}

export async function generateGeminiJson({
  systemInstruction,
  input,
  schema,
  timeoutMs = 15000,
  apiKey = env.GEMINI_API_KEY,
  model = env.GEMINI_MODEL,
  fetchImpl = globalThis.fetch,

  purpose = 'qa',

  quota = env.NODE_ENV === 'test'
    ? null
    : geminiQuota,
}) {
  if (!apiKey) {
    throw new HttpError(
      503,
      'AI service is not configured'
    );
  }

  const endpoint =
    'https://generativelanguage.googleapis.com' +
    `/v1beta/models/${encodeURIComponent(model)}` +
    ':generateContent';

  const guardedFetch = async (url, options, retry = false) => {
    if (quota) {
      options.signal.throwIfAborted();

      const reservation = await quota.reserve({
        model,
        purpose,
        ...(retry ? { retry: true } : {}),
      });

      if (!reservation.allowed) {
        if (retry) {
          console.warn(
            '[Gemini] Retry denied:',
            purpose,
            reservation.reason
          );
        }
        throw new HttpError(
          503,
          'AI service temporarily unavailable'
        );
      }

      options.signal.throwIfAborted();
    }

    const result = await fetchImpl(url, options);

    if (quota && result.status === 429) {
      await quota.record429({
        model,
        response: result,
      });
    }

    return result;
  };

  let response;

  try {
    response = await fetchWithRetry(guardedFetch, endpoint, {
      method: 'POST',

      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },

      signal: AbortSignal.timeout(timeoutMs),

      body: JSON.stringify({
        systemInstruction: {
          parts: [
            { text: systemInstruction },
          ],
        },

        contents: [
          {
            role: 'user',
            parts: [
              { text: JSON.stringify(input) },
            ],
          },
        ],

        generationConfig: {
          temperature: 0,

          maxOutputTokens: 1024,

          responseMimeType: 'application/json',

          responseJsonSchema: schema,
        },
      }),
    });

    if (!response.ok) {
      console.warn(
        '[Gemini] Request failed:',
        response.status
      );

      throw new HttpError(
        503,
        'AI service is unavailable'
      );
    }

    const body = await response.json();

    const candidate = body.candidates?.[0];

    if (
      body.promptFeedback?.blockReason ||
      candidate?.finishReason === 'SAFETY'
    ) {
      return {
        blocked: true,
        data: null,
      };
    }

    if (candidate?.finishReason !== 'STOP') {
      throw new Error('Incomplete AI response');
    }

    const text = candidate.content?.parts
      ?.filter((part) => !part.thought)
      .map((part) => part.text || '')
      .join('');

    if (!text) {
      throw new Error('Empty AI response');
    }

    return {
      blocked: false,
      data: JSON.parse(text),
    };
  } catch {
    // Do not expose API keys, prompts or raw
    // upstream responses to clients.
    throw new HttpError(
      503,
      'AI service is unavailable'
    );
  }
}
