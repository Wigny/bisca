import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EXERCISES, answer } from '../src/lesson.js';

const right = (exercise) => exercise.hand.filter((card) => answer(exercise, card).right).map((c) => c.rank + c.suit);

test('each exercise of the guide has a single right card', () => {
  assert.deepEqual(right(EXERCISES.follow), ['7♣']);
  assert.deepEqual(right(EXERCISES.trump), ['3♥']);
  assert.deepEqual(right(EXERCISES.discard), ['4♠']);
});

test('no trump comes before trumps are explained, and no card wins when the guide says so', () => {
  const { follow, discard } = EXERCISES;
  assert.ok([follow.led, ...follow.hand].every((card) => card.suit !== follow.trump));
  assert.ok(discard.hand.every((card) => !answer(discard, card).wins));
});

test('counts the points of both cards of the trick', () => {
  assert.equal(answer(EXERCISES.follow, EXERCISES.follow.hand[1]).points, 14);
});
