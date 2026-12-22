import { z } from 'zod';

import {
  query,
  closePool,
} from '../src/db/pool.js';

import { env } from '../src/config/env.js';

import {
  hashPassword,
} from '../src/utils/password.js';

const adminSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2)
    .max(100),

  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254)
    .email(),

  password: z
    .string()
    .min(12)
    .refine(
      (value) =>
        Buffer.byteLength(value, 'utf8') <= 72,
      'Password must not exceed 72 bytes'
    ),
});

async function createAdmin() {
  if (env.NODE_ENV === 'test') {
    throw new Error(
      'Admin provisioning is disabled in test mode'
    );
  }

  const result = adminSchema.safeParse({
    name: process.env.ADMIN_NAME,
    email: process.env.ADMIN_EMAIL,
    password: process.env.ADMIN_PASSWORD,
  });

  if (!result.success) {
    throw new Error(
      'Invalid admin configuration. Provide a valid name, email and password of at least 12 characters.'
    );
  }

  const {
    name,
    email,
    password,
  } = result.data;

  const passwordHash = await hashPassword(password);

  try {
    const admin = await query(
      `INSERT INTO users
       (
         name,
         email,
         password_hash,
         role
       )
       VALUES ($1, $2, $3, 'admin')
       RETURNING id, name, email, role`,
      [name, email, passwordHash]
    );

    console.log('Administrator created successfully');

    console.table(admin.rows);
  } catch (error) {
    if (error.code === '23505') {
      throw new Error(
        'Email already registered. Existing account was not modified.'
      );
    }

    throw error;
  }
}

try {
  await createAdmin();
} catch (error) {
  console.error(
    'Admin creation failed:',
    error.code || error.message
  );

  process.exitCode = 1;
} finally {
  await closePool();
}