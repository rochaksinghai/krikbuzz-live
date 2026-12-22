import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
} from 'vitest';

import request from 'supertest';
import express from 'express';
import { randomUUID } from 'node:crypto';

import app from '../../src/app.js';

import {
  query,
  closePool,
} from '../../src/db/pool.js';

import {
  authenticate,
  requireRole,
} from '../../src/middleware/auth.middleware.js';

import {
  errorHandler,
} from '../../src/middleware/error.middleware.js';

import {
  hashPassword,
  verifyPassword,
} from '../../src/utils/password.js';

import {
  generateToken,
} from '../../src/utils/token.js';

describe('Authentication API contract', () => {
  const testId = randomUUID();

  const fanEmail = `fan-${testId}@example.test`;
  const adminEmail = `admin-${testId}@example.test`;
  const password = 'SecureTest@123';

  let fanToken;
  let adminToken;
  let fanId;
  let adminId;
  let databaseVerified = false;

  // Test-only protected endpoint.
  // This route is not exposed in the production app.
  const protectedApp = express();

  protectedApp.post(
    '/admin-only',
    authenticate,
    requireRole('admin'),
    (req, res) => {
      res.status(200).json({
        success: true,
        role: req.user.role,
      });
    }
  );

  protectedApp.use(errorHandler);

  beforeAll(async () => {
    const database = await query(
      'SELECT current_database() AS name'
    );

    if (
      database.rows[0].name !==
      'krikbuzz_live_test'
    ) {
      throw new Error(
        'Unsafe authentication test database'
      );
    }

    databaseVerified = true;

    const passwordHash = await hashPassword(password);

    const fan = await query(
      `INSERT INTO users
       (name, email, password_hash, role)
       VALUES ($1, $2, $3, 'fan')
       RETURNING id`,
      ['Test Fan', fanEmail, passwordHash]
    );

    const admin = await query(
      `INSERT INTO users
       (name, email, password_hash, role)
       VALUES ($1, $2, $3, 'admin')
       RETURNING id`,
      ['Test Admin', adminEmail, passwordHash]
    );

    fanId = fan.rows[0].id;
    adminId = admin.rows[0].id;

    fanToken = generateToken({ id: fanId });
    adminToken = generateToken({ id: adminId });
  });

  afterAll(async () => {
    try {
      if (databaseVerified) {
        await query(
          `DELETE FROM users
           WHERE email LIKE $1`,
          [`%${testId}@example.test`]
        );
      }
    } finally {
      await closePool();
    }
  });

  // TEST 1
  it('registers a new fan successfully', async () => {
    const email = `signup-${testId}@example.test`;

    const response = await request(app)
      .post('/api/auth/signup')
      .send({
        name: 'New Fan',
        email,
        password,
      });

    expect(response.status).toBe(201);

    expect(response.body).toEqual({
      token: expect.any(String),
      user: {
        id: expect.any(String),
        name: 'New Fan',
        email,
        role: 'fan',
      },
    });
  });

  // TEST 2
  it('stores a hashed password instead of plaintext', async () => {
    const email = `hash-${testId}@example.test`;

    const response = await request(app)
      .post('/api/auth/signup')
      .send({
        name: 'Hash Test',
        email,
        password,
      });

    expect(response.status).toBe(201);

    const result = await query(
      `SELECT password_hash
       FROM users
       WHERE email = $1`,
      [email]
    );

    const storedHash = result.rows[0].password_hash;

    expect(storedHash).not.toBe(password);

    expect(
      await verifyPassword(password, storedHash)
    ).toBe(true);
  });

  // TEST 3
  it('rejects duplicate email registration', async () => {
    const response = await request(app)
      .post('/api/auth/signup')
      .send({
        name: 'Duplicate Fan',
        email: fanEmail,
        password,
      });

    expect(response.status).toBe(409);
  });

  // TEST 4
  it('normalizes email addresses', async () => {
    const response = await request(app)
      .post('/api/auth/login')
      .send({
        email: fanEmail.toUpperCase(),
        password,
      });

    expect(response.status).toBe(200);
    expect(response.body.user.email).toBe(fanEmail);
  });

  // TEST 5
  it('rejects admin role injection during signup', async () => {
    const response = await request(app)
      .post('/api/auth/signup')
      .send({
        name: 'Unauthorized Admin',
        email: `injection-${testId}@example.test`,
        password,
        role: 'admin',
      });

    expect(response.status).toBe(400);
  });

  // TEST 6
  it('rejects invalid email addresses', async () => {
    const response = await request(app)
      .post('/api/auth/signup')
      .send({
        name: 'Invalid Email',
        email: 'not-an-email',
        password,
      });

    expect(response.status).toBe(400);
  });

  // TEST 7
  it('rejects weak passwords', async () => {
    const response = await request(app)
      .post('/api/auth/signup')
      .send({
        name: 'Weak Password',
        email: `weak-${testId}@example.test`,
        password: '123',
      });

    expect(response.status).toBe(400);
  });

  // TEST 8
  it('rejects passwords exceeding 72 bytes', async () => {
    const response = await request(app)
      .post('/api/auth/signup')
      .send({
        name: 'Long Password',
        email: `long-${testId}@example.test`,
        password: 'a'.repeat(73),
      });

    expect(response.status).toBe(400);
  });

  // TEST 9
  it('logs in a registered fan', async () => {
    const response = await request(app)
      .post('/api/auth/login')
      .send({
        email: fanEmail,
        password,
      });

    expect(response.status).toBe(200);

    expect(response.body).toEqual({
      token: expect.any(String),
      user: {
        id: fanId,
        name: 'Test Fan',
        email: fanEmail,
        role: 'fan',
      },
    });
  });

  // TEST 10
  it('rejects incorrect passwords', async () => {
    const response = await request(app)
      .post('/api/auth/login')
      .send({
        email: fanEmail,
        password: 'IncorrectPassword',
      });

    expect(response.status).toBe(401);
  });

  // TEST 11
  it('rejects unknown email addresses', async () => {
    const response = await request(app)
      .post('/api/auth/login')
      .send({
        email: `unknown-${testId}@example.test`,
        password,
      });

    expect(response.status).toBe(401);
  });

  // TEST 12
  it('logs in an administrator', async () => {
    const response = await request(app)
      .post('/api/auth/login')
      .send({
        email: adminEmail,
        password,
      });

    expect(response.status).toBe(200);
    expect(response.body.user.role).toBe('admin');
    expect(response.body.token).toEqual(
      expect.any(String)
    );
  });

  // TEST 13
  it('returns the authenticated user profile', async () => {
    const response = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${fanToken}`);

    expect(response.status).toBe(200);

    expect(response.body.user).toEqual({
      id: fanId,
      name: 'Test Fan',
      email: fanEmail,
      role: 'fan',
    });
  });

  // TEST 14
  it('rejects requests without authentication', async () => {
    const response = await request(app)
      .get('/api/auth/me');

    expect(response.status).toBe(401);
  });

  // TEST 15
  it('rejects invalid JWT tokens', async () => {
    const response = await request(app)
      .get('/api/auth/me')
      .set('Authorization', 'Bearer invalid-token');

    expect(response.status).toBe(401);
  });

  // TEST 16
  it('rejects tokens belonging to nonexistent users', async () => {
    const token = generateToken({
      id: randomUUID(),
    });

    const response = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(401);
  });

  // TEST 17
  it('prevents fans from accessing admin endpoints', async () => {
    const response = await request(protectedApp)
      .post('/admin-only')
      .set('Authorization', `Bearer ${fanToken}`);

    expect(response.status).toBe(403);
  });

  // TEST 18
  it('allows administrators to access admin endpoints', async () => {
    const response = await request(protectedApp)
      .post('/admin-only')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(response.status).toBe(200);

    expect(response.body).toEqual({
      success: true,
      role: 'admin',
    });
  });

  // TEST 19
  it('enforces current database roles instead of stale permissions', async () => {
    try {
      await query(
        `UPDATE users
         SET role = 'fan'
         WHERE id = $1`,
        [adminId]
      );

      const response = await request(protectedApp)
        .post('/admin-only')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(response.status).toBe(403);
    } finally {
      await query(
        `UPDATE users
         SET role = 'admin'
         WHERE id = $1`,
        [adminId]
      );
    }
  });

  // TEST 20
  it('rejects SQL injection attempts during login', async () => {
    const response = await request(app)
      .post('/api/auth/login')
      .send({
        email: fanEmail,
        password: "' OR '1'='1",
      });

    expect(response.status).toBe(401);
  });
});