import {
  describe,
  it,
  expect,
  beforeAll,
} from 'vitest';

import {
  hashPassword,
  verifyPassword,
} from '../../src/utils/password.js';

describe('Password security', () => {
  const password = 'TestPassword@123';

  let passwordHash;

  beforeAll(async () => {
    passwordHash = await hashPassword(password);
  });

  it('does not store plaintext passwords', () => {
    expect(passwordHash).not.toBe(password);
    expect(passwordHash).toHaveLength(60);
  });

  it('verifies the correct password', async () => {
    expect(
      await verifyPassword(password, passwordHash)
    ).toBe(true);
  });

  it('rejects an incorrect password', async () => {
    expect(
      await verifyPassword(
        'WrongPassword',
        passwordHash
      )
    ).toBe(false);
  });

  it('generates unique salted hashes', async () => {
    const secondHash = await hashPassword(password);

    expect(secondHash).not.toBe(passwordHash);
  });

  it('rejects empty passwords', async () => {
    await expect(
      hashPassword('')
    ).rejects.toThrow();
  });

  it('rejects passwords exceeding 72 bytes', async () => {
    await expect(
      hashPassword('a'.repeat(73))
    ).rejects.toThrow();
  });

  it('enforces byte limits for Unicode passwords', async () => {
    await expect(
      hashPassword('é'.repeat(37))
    ).rejects.toThrow();
  });

  it('rejects oversized passwords during verification', async () => {
    expect(
      await verifyPassword(
        'a'.repeat(73),
        passwordHash
      )
    ).toBe(false);
  });
});