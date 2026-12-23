import test from 'node:test';
import assert from 'node:assert/strict';

import {
  extractFinalTranscript,
  recognitionErrorMessage,
} from '../src/voiceUtils.js';

test('extracts final recognized question', () => {
  assert.equal(
    extractFinalTranscript({
      results: [{
        isFinal: true,
        0: {
          transcript:
            'Who is the top scorer?',
        },
      }],
    }),
    'Who is the top scorer?'
  );
});

test('ignores interim speech results', () => {
  assert.equal(
    extractFinalTranscript({
      results: [{
        isFinal: false,
        0: {
          transcript: 'Incomplete question',
        },
      }],
    }),
    ''
  );
});

test('normalizes speech whitespace', () => {
  assert.equal(
    extractFinalTranscript({
      results: [{
        isFinal: true,
        0: {
          transcript:
            '  Current    score please  ',
        },
      }],
    }),
    'Current score please'
  );
});

test('limits transcripts to API contract', () => {
  assert.equal(
    extractFinalTranscript({
      results: [{
        isFinal: true,
        0: {
          transcript: 'a'.repeat(500),
        },
      }],
    }).length,
    300
  );
});

test('handles missing speech results', () => {
  assert.equal(
    extractFinalTranscript(null),
    ''
  );
});

test('provides microphone permission guidance', () => {
  assert.match(
    recognitionErrorMessage('not-allowed'),
    /permission denied/i
  );
});

test('provides network error guidance', () => {
  assert.match(
    recognitionErrorMessage('network'),
    /connection/i
  );
});

test('preserves unknown error fallback', () => {
  assert.match(
    recognitionErrorMessage('unknown'),
    /type your question/i
  );
});
