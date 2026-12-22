import bcrypt from 'bcryptjs';

const SALT_ROUNDS = 12;
const MAX_PASSWORD_BYTES = 72;

export async function hashPassword(password) {
  if (
    typeof password !== 'string' ||
    password.length === 0
  ) {
    throw new TypeError(
      'Password must be a non-empty string'
    );
  }

  if (
    Buffer.byteLength(password, 'utf8') >
    MAX_PASSWORD_BYTES
  ) {
    throw new RangeError(
      'Password exceeds the supported byte limit'
    );
  }

  return bcrypt.hash(password, SALT_ROUNDS);
}

export async function verifyPassword(
  password,
  passwordHash
) {
  if (
    typeof password !== 'string' ||
    typeof passwordHash !== 'string' ||
    Buffer.byteLength(password, 'utf8') >
      MAX_PASSWORD_BYTES
  ) {
    return false;
  }

  return bcrypt.compare(password, passwordHash);
}