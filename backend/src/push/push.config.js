import {
  createECDH,
} from 'node:crypto';

import { env } from '../config/env.js';

export function getPushConfig() {
  if (!env.PUSH_ENABLED) {
    return null;
  }

  const subject = env.VAPID_SUBJECT;

  const publicKey = env.VAPID_PUBLIC_KEY;

  const privateKey = env.VAPID_PRIVATE_KEY;

  if (
    !/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/
      .test(subject) ||
    !/^[A-Za-z0-9_-]{87}$/
      .test(publicKey) ||
    !/^[A-Za-z0-9_-]{43}$/
      .test(privateKey)
  ) {
    throw new Error(
      'Invalid VAPID configuration'
    );
  }

  const key = createECDH(
    'prime256v1'
  );

  key.setPrivateKey(
    Buffer.from(privateKey, 'base64url')
  );

  if (
    key.getPublicKey().toString('base64url') !==
    publicKey
  ) {
    throw new Error(
      'VAPID key pair does not match'
    );
  }

  return {
    subject,
    publicKey,
    privateKey,
  };
}
