import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Card, makeDeck, shuffle, trickWinner } from '../src/rules.js';

test('deck has 40 distinct cards worth 120 points', () => {
  const deck = makeDeck();
  assert.equal(deck.length, 40);
  assert.equal(new Set(deck.map((c) => c.rank + c.suit)).size, 40);
  assert.equal(deck.reduce((t, c) => t + c.points(), 0), 120);
});

test('shuffle returns the same cards and leaves the input unchanged', () => {
  const deck = makeDeck();
  const before = [...deck];
  const shuffled = shuffle(deck);
  assert.deepEqual(deck, before);
  assert.equal(shuffled.length, 40);
  assert.deepEqual(new Set(shuffled), new Set(deck));
});

test('shuffle uses only the randomness it is given', () => {
  // With random() always 0, every step swaps with the first slot: a left rotation.
  assert.deepEqual(shuffle(['a', 'b', 'c'], () => 0), ['b', 'c', 'a']);
  // With random() just below 1, every step swaps a slot with itself: no change.
  assert.deepEqual(shuffle(['a', 'b', 'c'], () => 0.999), ['a', 'b', 'c']);
});

test('highest card of the suit led wins when no trump is played', () => {
  const plays = [
    { seat: 0, card: new Card('K', '♥') },
    { seat: 1, card: new Card('A', '♥') },
  ];
  assert.equal(trickWinner(plays, '♠'), 1);
});

test('an off-suit card does not win, however high', () => {
  const plays = [
    { seat: 0, card: new Card('2', '♥') },
    { seat: 1, card: new Card('A', '♦') },
  ];
  assert.equal(trickWinner(plays, '♠'), 0);
});

test('any trump beats the suit led', () => {
  const plays = [
    { seat: 0, card: new Card('A', '♥') },
    { seat: 1, card: new Card('2', '♠') },
  ];
  assert.equal(trickWinner(plays, '♠'), 1);
});

test('highest trump wins among several, whoever led', () => {
  const plays = [
    { seat: 2, card: new Card('A', '♥') },
    { seat: 3, card: new Card('2', '♠') },
    { seat: 0, card: new Card('7', '♠') },
    { seat: 1, card: new Card('K', '♠') },
  ];
  assert.equal(trickWinner(plays, '♠'), 0);
});
