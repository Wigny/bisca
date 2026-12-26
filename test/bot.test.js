import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chooseCard, chooseCut, quickCard } from '../src/bot.js';
import { Mineira } from '../src/mineira.js';
import { Card, Game, makeDeck, shuffle } from '../src/rules.js';
import { seeded } from './helpers.js';

// The parts of a View the bot reads. Trump is spades throughout.
const view = ({ hand, trick = [], players = 2, seat = 1, match = null, lastTrick = [], partnerHand = null }) => ({
  players,
  match,
  seat,
  hand: hand.map(([rank, suit]) => new Card(rank, suit)),
  playable: hand.map(([rank, suit]) => new Card(rank, suit)),
  partnerHand: partnerHand && partnerHand.map(([rank, suit]) => new Card(rank, suit)),
  lastTrick,
  trick: trick.map(([seat, rank, suit]) => ({ seat, card: new Card(rank, suit) })),
  trumpSuit: '♠',
});
const played = (card) => card.rank + card.suit;
// A Bisca Mineira view: 4 players, the bot in seat 1, its partner in seat 3.
const mineira = (hand, trick, more = {}) => view({ ...more, hand, trick, players: 4, match: { points: [0, 0], awards: [], winner: null, knocked: false, sevenPlayed: more.sevenPlayed ?? false, exchangedBy: null } });

test('leads its cheapest card, keeping points and trumps', () => {
  assert.equal(played(quickCard(view({ hand: [['A', '♥'], ['3', '♠'], ['4', '♦']] }))), '4♦');
});

test('wins with a higher card of the same suit, taking the most points', () => {
  const v = view({ hand: [['A', '♥'], ['7', '♥'], ['2', '♣']], trick: [[0, 'K', '♥']] });
  assert.equal(played(quickCard(v)), 'A♥');
});

test('trumps a trick worth it, with its lowest winning trump', () => {
  const v = view({ hand: [['7', '♠'], ['3', '♠'], ['4', '♦']], trick: [[0, 'A', '♥']] });
  assert.equal(played(quickCard(v)), '3♠');
});

test('does not spend a trump on a worthless trick', () => {
  const v = view({ hand: [['3', '♠'], ['5', '♦']], trick: [[0, '4', '♥']] });
  assert.equal(played(quickCard(v)), '5♦');
});

test('throws its cheapest card when it cannot win', () => {
  const v = view({ hand: [['K', '♦'], ['2', '♣']], trick: [[0, 'A', '♠']] });
  assert.equal(played(quickCard(v)), '2♣');
});

test('adds points to a trick its partner is winning, but only when playing last', () => {
  // Seat 0's partner is seat 2, winning with A♥.
  const hand = [['7', '♦'], ['4', '♣']];
  const last = view({ players: 4, seat: 0, hand, trick: [[1, '2', '♥'], [2, 'A', '♥'], [3, '3', '♥']] });
  assert.equal(played(quickCard(last)), '7♦');
  const notLast = view({ players: 4, seat: 0, hand, trick: [[2, 'A', '♥']] });
  assert.equal(played(quickCard(notLast)), '4♣');
});

// mulberry32: a small seeded generator, so results are repeatable.
test('the quick rules beat a random player in most 2-player games', () => {
  let wins = 0;
  const games = 1000;
  for (let seed = 1; seed <= games; seed++) {
    const random = seeded(seed);
    const bot = seed % 2; // The bot takes each seat in turn.
    const game = new Game(2, seed % 2, shuffle(makeDeck(), random));
    while (!game.over) {
      const hand = game.hands[game.turn];
      const card = game.turn === bot ? quickCard(game.viewFor(game.turn)) : hand[Math.floor(random() * hand.length)];
      game.play(game.turn, card);
    }
    if (game.winner === bot) wins++;
  }
  assert.ok(wins / games > 0.6, `bot won ${wins} of ${games}`);
  console.log(`bot won ${wins} of ${games} games against a random player`);
});

test('Mineira: takes an opponent\'s 7 of trumps with the Ace, for the relo', () => {
  assert.equal(played(quickCard(mineira([['A', '♠'], ['4', '♦'], ['K', '♥']], [[0, '7', '♠']]))), 'A♠');
});

test('Mineira: does not play the Ace of trumps on its partner\'s 7', () => {
  const sevenByPartner = [[3, '7', '♠']];
  assert.notEqual(played(quickCard(mineira([['A', '♠'], ['K', '♠'], ['2', '♥']], sevenByPartner))), 'A♠');
});

test('Mineira: leads the 7 of trumps to the first trick only when its team holds the Ace', () => {
  const hand = [['7', '♠'], ['4', '♦'], ['2', '♥']];
  const ace = [['A', '♠'], ['5', '♦'], ['3', '♥']];
  const none = [['K', '♠'], ['5', '♦'], ['3', '♥']];
  assert.equal(played(quickCard(mineira(hand, [], { lastTrick: null, partnerHand: ace }))), '7♠');
  assert.notEqual(played(quickCard(mineira(hand, [], { lastTrick: null, partnerHand: none }))), '7♠');
  assert.notEqual(played(quickCard(mineira(hand, [], { partnerHand: ace }))), '7♠');
});

test('Mineira: gives points to a partner who plays last and has shown the Ace of trumps', () => {
  const hand = [['A', '♦'], ['4', '♣'], ['2', '♥']];
  const trick = [[0, 'K', '♥']];
  const partnerHand = [['A', '♠'], ['5', '♦'], ['3', '♥']];
  assert.equal(played(quickCard(mineira(hand, trick, { partnerHand, sevenPlayed: true }))), 'A♦');
  // Until the 7 is out, the partner cannot play the Ace.
  assert.notEqual(played(quickCard(mineira(hand, trick, { partnerHand }))), 'A♦');
  assert.notEqual(played(quickCard(mineira(hand, trick))), 'A♦');
});

test('Mineira: bots always choose a card they may play, for whole deals', () => {
  for (let seed = 1; seed <= 500; seed++) {
    const random = seeded(seed);
    const deal = Mineira.deal(seed % 4, seed % 3 > 0, [0, 0], shuffle(makeDeck(), random), random);
    while (!deal.over) deal.play(deal.turn, quickCard(deal.viewFor(deal.turn)));
  }
});

test('Mineira: knocks for hearts only when the dealer\'s team is ahead', () => {
  assert.equal(chooseCut(0, [2, 1]), false);
  assert.equal(chooseCut(0, [1, 2]), true);
  assert.equal(chooseCut(1, [1, 1]), true);
});

// Time enough for every try, however slow the computer, so that results repeat; but
// fewer tries than in a real game, as whole games are played.
const think = (view, random, deals = 60) => chooseCard(view, random, Infinity, deals);

test('does not waste a trump on a worthless one by chance', () => {
  // Positions, by the seed of the deck and the moves made, where that is a mistake that few tries make.
  for (const [seed, moves] of [[97, 19], [25, 15], [41, 13], [56, 13]]) {
    const game = new Game(2, 0, shuffle(makeDeck(), seeded(seed)));
    while (game.moves.length < moves) game.play(game.turn, quickCard(game.viewFor(game.turn)));
    const view = game.viewFor(game.turn);
    const { card: led } = view.trick[0];
    assert.ok(led.suit === view.trumpSuit && led.points() === 0);
    for (let i = 1; i <= 10; i++) {
      const card = think(view, seeded(i), 400);
      assert.ok(!card.beats(led, view.trumpSuit), `${played(card)} on ${played(led)}`);
    }
  }
});

test('thinking beats the quick rules in most 2-player games', () => {
  let wins = 0;
  const games = 200;
  for (let i = 0; i < games; i++) {
    // Each deck is played twice, from both seats.
    const random = seeded(i >> 1);
    const bot = i % 2;
    const game = new Game(2, 0, shuffle(makeDeck(), random));
    while (!game.over) {
      const view = game.viewFor(game.turn);
      game.play(game.turn, game.turn === bot ? think(view, random) : quickCard(view));
    }
    if (game.winner === bot) wins++;
  }
  assert.ok(wins / games > 0.5, `bot won ${wins} of ${games}`);
  console.log(`bot won ${wins} of ${games} games against the quick rules`);
});

test('Mineira: thinking chooses a card it may play, for whole deals', () => {
  for (let seed = 1; seed <= 10; seed++) {
    const random = seeded(seed);
    const deal = Mineira.deal(seed % 4, seed % 3 > 0, [seed % 4, 0], shuffle(makeDeck(), random), random);
    while (!deal.over) {
      if (deal.canExchange(deal.turn)) deal.exchange(deal.turn);
      deal.play(deal.turn, think(deal.viewFor(deal.turn), random));
    }
  }
});

test('the hidden cards make no difference to the choice', () => {
  const random = seeded(7);
  for (const game of [new Game(2, 0, shuffle(makeDeck(), random)), Mineira.deal(0, true, [1, 2], shuffle(makeDeck(), random), random)]) {
    for (let i = 0; i < 13; i++) game.play(game.turn, quickCard(game.viewFor(game.turn)));
    const { turn } = game;
    const before = think(game.viewFor(turn), seeded(1));
    // Swap another player's hand with cards of the pile.
    const other = (turn + 1) % game.players;
    const held = game.hands[other];
    [game.hands[other], game.pile] = [game.pile.slice(0, held.length), [...held, ...game.pile.slice(held.length)]];
    assert.ok(think(game.viewFor(turn), seeded(1)).equals(before));
  }
});

test('takes no longer than it may', () => {
  const start = performance.now();
  chooseCard(Mineira.deal(0, true, [0, 0]).viewFor(1), Math.random, 0);
  assert.ok(performance.now() - start < 100);
});

test('an imagined game is the real one, when the cards lie as imagined', () => {
  const random = seeded(3);
  for (const game of [new Game(2, 0, shuffle(makeDeck(), random)), Mineira.deal(0, true, [1, 2], shuffle(makeDeck(), random), random)]) {
    while (!game.over) {
      const seat = game.turn;
      const { version, ...view } = game.viewFor(seat);
      const imagined = game.constructor.imagine(game.viewFor(seat), game.hands, game.pile);
      assert.deepEqual({ ...imagined.viewFor(seat), version }, { ...view, version });
      assert.deepEqual(imagined.scores, game.scores);
      game.play(seat, quickCard(game.viewFor(seat)));
    }
  }
});
