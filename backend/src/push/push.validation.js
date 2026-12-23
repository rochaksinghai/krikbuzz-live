import { z } from 'zod';

import {
  ECDH,
} from 'node:crypto';

export function isAllowedPushEndpoint(value) {
  try {
    if (
      typeof value !== 'string' ||
      value.length > 2048 ||
      /[\s\\]/.test(value)
    ) {
      return false;
    }

    const url = new URL(value);

    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.hash ||
      (url.port && url.port !== '443') ||
      url.pathname === '/'
    ) {
      return false;
    }

    const host = url.hostname;

    return (
      host === 'fcm.googleapis.com' ||
      host === 'updates.push.services.mozilla.com' ||
      host === 'web.push.apple.com' ||
      host.endsWith('.notify.windows.com') ||
      host.endsWith('.wns.windows.com')
    );

  } catch {
    return false;
  }
}

function decodeKey(value, size) {
  if (
    typeof value !== 'string' ||
    !/^[A-Za-z0-9_-]+$/.test(value)
  ) {
    return null;
  }

  const bytes = Buffer.from(
    value,
    'base64url'
  );

  if (
    bytes.length !== size ||
    bytes.toString('base64url') !== value
  ) {
    return null;
  }

  return bytes;
}

function validPublicKey(value) {
  try {
    const key = decodeKey(value, 65);

    if (!key || key[0] !== 4) {
      return false;
    }

    ECDH.convertKey(
      key,
      'prime256v1',
      undefined,
      undefined,
      'uncompressed'
    );

    return true;

  } catch {
    return false;
  }
}

export const pushSubscriptionSchema = z.object({
  endpoint: z.string()
    .max(2048)
    .refine(isAllowedPushEndpoint),

  expirationTime: z.number()
    .nullable()
    .optional(),

  keys: z.object({
    p256dh: z.string()
      .refine(validPublicKey),

    auth: z.string()
      .refine(
        (value) => Boolean(decodeKey(value, 16))
      ),
  }).strict(),
}).strict();
