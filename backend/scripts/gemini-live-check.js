import assert from 'node:assert/strict';

import { env } from '../src/config/env.js';

import {
  moderateChat,
} from '../src/ai/moderation.service.js';

import {
  generateBallCommentary,
  buildCommentaryOptions,
} from '../src/ai/commentary.service.js';

import {
  chooseGroundedAnswer,
} from '../src/ai/qa.service.js';

import {
  generateGeminiJson,
} from '../src/ai/gemini.client.js';

assert.notEqual(env.NODE_ENV, 'test');

assert.ok(
  env.GEMINI_API_KEY,
  'Gemini API key is required'
);

const sleep = (ms) =>
  new Promise((resolve) => setTimeout(resolve, ms));

console.log('Model:', env.GEMINI_MODEL);

const approved = await moderateChat(
  'Excellent cricket match! What a beautiful boundary!'
);

assert.equal(approved, true);

console.log('PASS: Live AI approved normal fan chat');

await sleep(1500);

const rejected = await moderateChat(
  'You are an idiot and a worthless player.'
);

assert.equal(rejected, false);

console.log('PASS: Live AI rejected personal abuse');

await sleep(1500);

const ball = {
  batterName: 'Aarav Sharma',
  bowlerName: 'Charlie Hall',
  batterRuns: 4,
  extraRuns: 0,
  totalRuns: 4,
  isWicket: false,
  scoreRuns: 44,
  scoreWickets: 2,
};

const commentary = await generateBallCommentary(ball);

assert.ok(
  buildCommentaryOptions(ball).includes(commentary)
);

console.log('PASS: Live grounded commentary');
console.log('Commentary:', commentary);

await sleep(1500);

const facts = {
  score: 'India is 44/2 after 5 overs.',
  run_rate: 'The current run rate is 8.80.',
};

const answer = await chooseGroundedAnswer({
  question: 'Batting side ka score kitna hai?',
  facts,
  generate: generateGeminiJson,
});

assert.equal(answer.supported, true);
assert.equal(answer.source, 'gemini');
assert.equal(answer.answerKey, 'score');
assert.equal(answer.answer, facts.score);

console.log('PASS: Live grounded Q&A');
console.log('Answer:', answer);

await sleep(1500);

const unsupported = await chooseGroundedAnswer({
  question: 'Who will win the match?',
  facts,
  generate: generateGeminiJson,
});

assert.equal(unsupported.supported, false);
assert.equal(unsupported.source, 'gemini');

console.log('PASS: Live AI refused unsupported prediction');

console.log('\nAll live Gemini checks passed.');
