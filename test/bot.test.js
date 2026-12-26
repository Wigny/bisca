import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chooseCard } from '../src/bot.js';
import { Card, Game, makeDeck, shuffle } from '../src/rules.js';

// The parts of a View the bot reads. Trump is spades throughout.
const view = ({ hand, trick = [], players = 2, seat = 1 }) => ({
  players,
  seat,
  hand: hand.map(([rank, suit]) => new Card(rank, suit)),
  trick: trick.map(([seat, rank, suit]) => ({ seat, card: new Card(rank, suit) })),
  trump: new Card('2', '♠'),
});
const played = (card) => card.rank + card.suit;

test('leads its cheapest card, keeping points and trumps', () => {
  assert.equal(played(chooseCard(view({ hand: [['A', '♥'], ['3', '♠'], ['4', '♦']] }))), '4♦');
});

test('wins with a higher card of the same suit, taking the most points', () => {
  const v = view({ hand: [['A', '♥'], ['7', '♥'], ['2', '♣']], trick: [[0, 'K', '♥']] });
  assert.equal(played(chooseCard(v)), 'A♥');
});

test('trumps a trick worth it, with its lowest winning trump', () => {
  const v = view({ hand: [['7', '♠'], ['3', '♠'], ['4', '♦']], trick: [[0, 'A', '♥']] });
  assert.equal(played(chooseCard(v)), '3♠');
});

test('does not spend a trump on a worthless trick', () => {
  const v = view({ hand: [['3', '♠'], ['5', '♦']], trick: [[0, '4', '♥']] });
  assert.equal(played(chooseCard(v)), '5♦');
});

test('throws its cheapest card when it cannot win', () => {
  const v = view({ hand: [['K', '♦'], ['2', '♣']], trick: [[0, 'A', '♠']] });
  assert.equal(played(chooseCard(v)), '2♣');
});

test('adds points to a trick its partner is winning, but only when playing last', () => {
  // Seat 0's partner is seat 2, winning with A♥.
  const hand = [['7', '♦'], ['4', '♣']];
  const last = view({ players: 4, seat: 0, hand, trick: [[1, '2', '♥'], [2, 'A', '♥'], [3, '3', '♥']] });
  assert.equal(played(chooseCard(last)), '7♦');
  const notLast = view({ players: 4, seat: 0, hand, trick: [[2, 'A', '♥']] });
  assert.equal(played(chooseCard(notLast)), '4♣');
});

// mulberry32: a small seeded generator, so results are repeatable.
const seeded = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

test('beats a random player in most 2-player games', () => {
  let wins = 0;
  const games = 1000;
  for (let seed = 1; seed <= games; seed++) {
    const random = seeded(seed);
    const bot = seed % 2; // The bot takes each seat in turn.
    const game = new Game(2, seed % 2, shuffle(makeDeck(), random));
    while (!game.over) {
      const hand = game.hands[game.turn];
      const card = game.turn === bot ? chooseCard(game.viewFor(game.turn)) : hand[Math.floor(random() * hand.length)];
      game.play(game.turn, card);
    }
    if (game.winner === bot) wins++;
  }
  assert.ok(wins / games > 0.6, `bot won ${wins} of ${games}`);
  console.log(`bot won ${wins} of ${games} games against a random player`);
});
