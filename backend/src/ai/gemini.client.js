import { env } from '../config/env.js';

import {
  HttpError,
} from '../utils/httpError.js';

export async function generateGeminiJson({
  systemInstruction,
  input,
  schema,
  timeoutMs = 15000,
  apiKey = env.GEMINI_API_KEY,
  model = env.GEMINI_MODEL,
  fetchImpl = globalThis.fetch,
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

  let response;

  try {
    response = await fetchImpl(endpoint, {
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
