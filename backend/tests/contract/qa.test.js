import {
  describe,
  it,
  expect,
  afterAll,
} from 'vitest';

import request from 'supertest';

import app from '../../src/app.js';

import {
  closePool,
} from '../../src/db/pool.js';

describe('Match Q&A API', () => {
  afterAll(async () => {
    await closePool();
  });

  it('implements the required /ask endpoint', async () => {
    const response = await request(app)
      .post('/api/matches/demo/ask')
      .send({
        question: 'Which teams are playing?',
      });

    expect(response.status).toBe(200);
    expect(response.body.answer)
      .toContain('India and Australia');
  });

  it('returns a verified public match answer', async () => {
    const response = await request(app)
      .post('/api/matches/demo/qa')
      .send({
        question: 'Which teams are playing?',
      });

    expect(response.status).toBe(200);

    expect(response.body).toMatchObject({
      matchId: 'demo',
      supported: true,
      source: 'match-data',
      answerKey: 'teams',
    });

    expect(response.body.answer)
      .toContain('India and Australia');

    expect(
      Number.isInteger(response.body.asOfSeq)
    ).toBe(true);
  });

  it.each([
    'कौन सी टीमें खेल रही हैं?',
    'kaun si teams khel rahi hain?',
  ])('answers multilingual public questions: %s', async (question) => {
    const response = await request(app)
      .post('/api/matches/demo/ask')
      .send({ question });

    expect(response.status).toBe(200);

    expect(response.body).toMatchObject({
      supported: true,
      answerKey: 'teams',
      source: 'match-data',
    });

    expect(response.body.answer)
      .toContain('India and Australia');
  });

  it('refuses unsupported future predictions', async () => {
    const response = await request(app)
      .post('/api/matches/demo/qa')
      .send({
        question: 'Who will win the match?',
      });

    expect(response.status).toBe(200);

    expect(response.body.supported)
      .toBe(false);

    expect(response.body.answerKey)
      .toBeNull();
  });

  it('returns 404 for an unknown match', async () => {
    const response = await request(app)
      .post('/api/matches/nonexistent-qa-match/qa')
      .send({
        question: 'Current score?',
      });

    expect(response.status).toBe(404);
  });

  it.each([
    {},
    { question: '' },
    { question: '   ' },
    { question: 123 },
    { question: 'x'.repeat(301) },
    { question: 'Current score?', extra: true },
  ])(
    'rejects invalid question payload: %j',

    async (payload) => {
      const response = await request(app)
        .post('/api/matches/demo/qa')
        .send(payload);

      expect(response.status).toBe(400);
    }
  );
});
