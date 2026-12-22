import { query } from '../db/pool.js';

import {
  hashPassword,
  verifyPassword,
} from '../utils/password.js';

import { generateToken } from '../utils/token.js';
import { HttpError } from '../utils/httpError.js';

import { randomBytes } from 'node:crypto';

// Dummy hash reduces timing differences when
// a login email does not exist.
let dummyHashPromise;

function getDummyHash() {
  if (!dummyHashPromise) {
    dummyHashPromise = hashPassword(
      randomBytes(32).toString('hex')
    );
  }

  return dummyHashPromise;
}

function sanitizeUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
  };
}

function createAuthResponse(user) {
  return {
    token: generateToken(user),
    user: sanitizeUser(user),
  };
}

export async function signup({
  name,
  email,
  password,
}) {
  const passwordHash = await hashPassword(password);

  try {
    const result = await query(
      `INSERT INTO users
       (
         name,
         email,
         password_hash,
         role
       )
       VALUES ($1, $2, $3, 'fan')
       RETURNING id, name, email, role`,
      [name, email, passwordHash]
    );

    return createAuthResponse(result.rows[0]);
  } catch (error) {
    if (error.code === '23505') {
      throw new HttpError(
        409,
        'Email already registered'
      );
    }

    throw error;
  }
}

export async function login({
  email,
  password,
}) {
  const result = await query(
    `SELECT
       id,
       name,
       email,
       password_hash,
       role
     FROM users
     WHERE email = $1`,
    [email]
  );

  const user = result.rows[0];

  const passwordHash = user
    ? user.password_hash
    : await getDummyHash();

  const validPassword = await verifyPassword(
    password,
    passwordHash
  );

  if (!user || !validPassword) {
    throw new HttpError(
      401,
      'Invalid email or password'
    );
  }

  return createAuthResponse(user);
}

export async function findUserById(userId) {
  const result = await query(
    `SELECT id, name, email, role
     FROM users
     WHERE id = $1`,
    [userId]
  );

  return result.rows[0] || null;
}