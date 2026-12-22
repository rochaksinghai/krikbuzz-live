import { describe, it, expect } from 'vitest';
import request from 'supertest';

import app from '../../src/app.js';

describe('Health API contract', () => {
  it('returns HTTP 200 and the exact health contract', async () => {
    const response = await request(app)
      .get('/api/health');

    expect(response.status).toBe(200);

    expect(response.body).toEqual({
      status: 'ok',
    });

    expect(response.headers['content-type'])
      .toContain('application/json');
  });

  it('returns HTTP 404 for unknown routes', async () => {
    const response = await request(app)
      .get('/api/unknown');

    expect(response.status).toBe(404);

    expect(response.body).toEqual({
      error: 'Route not found',
    });
  });

  it('does not expose the Express framework header', async () => {
    const response = await request(app)
      .get('/api/health');

    expect(response.headers['x-powered-by'])
      .toBeUndefined();
  });

  it('rejects malformed JSON with HTTP 400', async () => {
    const response = await request(app)
      .post('/api/unknown')
      .set('Content-Type', 'application/json')
      .send('{"invalid":');

    expect(response.status).toBe(400);
  });
});