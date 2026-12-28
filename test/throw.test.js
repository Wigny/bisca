import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDeck } from '../src/game/rules.js';
import { thrown } from '../src/ui/throw.js';

const throws = Array.from({ length: 10 }, (_, trick) => makeDeck().map((card) => thrown(card, trick))).flat();

test('a card always lands the same way in the same trick', () => {
  assert.deepEqual(thrown({ rank: 'A', suit: '♠' }, 3), thrown({ rank: 'A', suit: '♠' }, 3));
  assert.notDeepEqual(thrown({ rank: 'A', suit: '♠' }, 3), thrown({ rank: 'A', suit: '♠' }, 4));
  assert.notDeepEqual(thrown({ rank: 'A', suit: '♠' }, 3), thrown({ rank: 'A', suit: '♥' }, 3));
});

test('throws vary, to both sides, and only some are careless', () => {
  assert.equal(new Set(throws.map(({ tilt }) => tilt)).size, throws.length);
  const share = (/** @type {(tilt: number) => boolean} */ which) => throws.filter(({ tilt }) => which(tilt)).length / throws.length;
  assert.ok(Math.abs(share((tilt) => tilt > 0) - 1 / 2) < 0.1);
  assert.ok(Math.abs(share((tilt) => Math.abs(tilt) > 7) - 1 / 8) < 0.06);
  assert.ok(throws.every(({ tilt, out, across }) => Math.abs(tilt) <= 11 && Math.abs(out) <= 0.04 && Math.abs(across) <= 0.04));
});
