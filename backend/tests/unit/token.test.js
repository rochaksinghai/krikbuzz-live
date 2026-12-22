import {
  describe,
  it,
  expect,
} from 'vitest';

import jwt from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';

import { env } from '../../src/config/env.js';

import {
  generateToken,
  verifyToken,
} from '../../src/utils/token.js';

describe('JWT token security', () => {
  const user = {
    id: randomUUID(),
    email: 'jwt@example.test',
    role: 'fan',
    password_hash: 'sensitive-data',
  };

  it('generates a valid signed token', () => {
    const token = generateToken(user);

    expect(typeof token).toBe('string');

    expect(
      verifyToken(token).sub
    ).toBe(user.id);
  });

  it('includes the expected issuer and audience', () => {
    const payload = verifyToken(
      generateToken(user)
    );

    expect(payload.iss).toBe('krikbuzz-live');

    expect(payload.aud)
      .toBe('krikbuzz-live-api');
  });

  it('does not expose sensitive user information', () => {
    const payload = verifyToken(
      generateToken(user)
    );

    expect(payload.email).toBeUndefined();
    expect(payload.role).toBeUndefined();
    expect(payload.password_hash).toBeUndefined();
  });

  it('includes a valid expiration time', () => {
    const payload = verifyToken(
      generateToken(user)
    );

    expect(payload.exp)
      .toBeGreaterThan(payload.iat);
  });

  it('rejects malformed tokens', () => {
    expect(
      () => verifyToken('invalid-token')
    ).toThrow();
  });

  it('rejects tokens signed with another secret', () => {
    const token = jwt.sign(
      {},
      'incorrect-signing-secret',
      {
        subject: user.id,
        issuer: 'krikbuzz-live',
        audience: 'krikbuzz-live-api',
        algorithm: 'HS256',
        expiresIn: '1h',
      }
    );

    expect(
      () => verifyToken(token)
    ).toThrow();
  });

  it('rejects expired tokens', () => {
    const token = jwt.sign(
      {},
      env.JWT_SECRET,
      {
        subject: user.id,
        issuer: 'krikbuzz-live',
        audience: 'krikbuzz-live-api',
        algorithm: 'HS256',
        expiresIn: -1,
      }
    );

    expect(
      () => verifyToken(token)
    ).toThrow();
  });

  it('rejects unexpected signing algorithms', () => {
    const token = jwt.sign(
      {},
      env.JWT_SECRET,
      {
        subject: user.id,
        issuer: 'krikbuzz-live',
        audience: 'krikbuzz-live-api',
        algorithm: 'HS384',
        expiresIn: '1h',
      }
    );

    expect(
      () => verifyToken(token)
    ).toThrow();
  });
});