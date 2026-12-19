import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_PRONUNCIATION_ATTEMPTS,
  collectMissedWords,
  evaluatePronunciation,
  recordPronunciationAttempt,
  submissionAnswer,
} from '../src/lib/pronunciation.ts';

test('matches exact and case-insensitive candidates', () => {
  const result = evaluatePronunciation('Apple', ['able', 'apple!']);
  assert.equal(result.isCorrect, true);
  assert.equal(result.scorePercent, 100);
  assert.equal(submissionAnswer('Apple', result), 'Apple');
});

test('matches target word inside short recognized phrase', () => {
  const result = evaluatePronunciation('notebook', ['a notebook']);
  assert.equal(result.isCorrect, true);
  assert.equal(result.scorePercent, 95);
});

test('normalizes hyphenated words and multi-word phrases', () => {
  const result = evaluatePronunciation('air conditioner', ['Air-Conditioner']);
  assert.equal(result.isCorrect, true);
  assert.equal(result.scorePercent, 100);
});

test('allows minor recognition variation for longer words', () => {
  const result = evaluatePronunciation('graduation', ['graduations']);
  assert.equal(result.isCorrect, true);
  assert.ok(result.scorePercent >= 80);
});

test('rejects short word mismatches and empty results safely', () => {
  const shortMismatch = evaluatePronunciation('cat', ['car']);
  assert.equal(shortMismatch.isCorrect, false);
  assert.equal(shortMismatch.heardText, 'car');
  assert.equal(submissionAnswer('cat', shortMismatch), 'car');

  const empty = evaluatePronunciation('cat', []);
  assert.equal(empty.isCorrect, false);
  assert.equal(submissionAnswer('cat', empty), '[pronunciation_skipped]');
});

test('auto-skips after 3 failed pronunciation attempts and marks word for end-of-quiz retry', () => {
  assert.equal(MAX_PRONUNCIATION_ATTEMPTS, 3);

  const first = recordPronunciationAttempt('apple', ['able'], 0);
  assert.equal(first.result.isCorrect, false);
  assert.equal(first.attempts, 1);
  assert.equal(first.shouldAutoSkip, false);

  const second = recordPronunciationAttempt('apple', ['april'], first.attempts);
  assert.equal(second.attempts, 2);
  assert.equal(second.shouldAutoSkip, false);

  const third = recordPronunciationAttempt('apple', ['banana'], second.attempts);
  assert.equal(third.attempts, 3);
  assert.equal(third.shouldAutoSkip, true);
  assert.equal(submissionAnswer('apple', third.result), 'banana');

  const recoveredOnThird = recordPronunciationAttempt('apple', ['apple'], second.attempts);
  assert.equal(recoveredOnThird.result.isCorrect, true);
  assert.equal(recoveredOnThird.shouldAutoSkip, false);
  assert.equal(recoveredOnThird.attempts, 2);
});

test('collectMissedWords deduplicates wrong words in order for end-of-quiz practice', () => {
  const missed = collectMissedWords([
    {is_correct: true, word: {vocabulary_id: 1, word: 'book'}},
    {is_correct: false, word: {vocabulary_id: 2, word: 'apple'}},
    {is_correct: false, word: {vocabulary_id: 3, word: 'laptop'}},
    {is_correct: false, word: {vocabulary_id: 2, word: 'apple'}},
  ]);
  assert.deepEqual(missed.map(w => w.vocabulary_id), [2, 3]);
});
