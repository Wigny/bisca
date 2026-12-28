import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Card, Game, makeDeck, shuffle, trickWinner } from '../src/game/rules.js';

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

test('shuffle gives every order the same chance', () => {
  // Three cards take two draws, one of 3 cards and one of 2. Each of the 6 ways
  // they may go, all as likely, leads to a different one of the 6 orders.
  const orders = [0, 1, 2].flatMap((first) => [0, 1].map((second) => {
    const draws = [(first + 0.5) / 3, (second + 0.5) / 2];
    return shuffle(['a', 'b', 'c'], () => draws.shift()).join('');
  }));
  assert.deepEqual(orders.sort(), ['abc', 'acb', 'bac', 'bca', 'cab', 'cba']);
});

test('highest card of the suit led wins when no trump is played', () => {
  const plays = [
    { seat: 0, card: new Card('K', '♥') },
    { seat: 1, card: new Card('A', '♥') },
  ];
  assert.equal(trickWinner(plays, '♠').seat, 1);
});

test('an off-suit card does not win, however high', () => {
  const plays = [
    { seat: 0, card: new Card('2', '♥') },
    { seat: 1, card: new Card('A', '♦') },
  ];
  assert.equal(trickWinner(plays, '♠').seat, 0);
});

test('any trump beats the suit led', () => {
  const plays = [
    { seat: 0, card: new Card('A', '♥') },
    { seat: 1, card: new Card('2', '♠') },
  ];
  assert.equal(trickWinner(plays, '♠').seat, 1);
});

test('highest trump wins among several, whoever led', () => {
  const plays = [
    { seat: 2, card: new Card('A', '♥') },
    { seat: 3, card: new Card('2', '♠') },
    { seat: 0, card: new Card('7', '♠') },
    { seat: 1, card: new Card('K', '♠') },
  ];
  assert.equal(trickWinner(plays, '♠').seat, 0);
});

test('deal gives 3 cards each, one at a time from the seat after the dealer', () => {
  const deck = makeDeck();
  const game = new Game(4, 0, deck);
  assert.deepEqual(game.hands[1], [deck[0], deck[4], deck[8]]);
  assert.deepEqual(game.hands[2], [deck[1], deck[5], deck[9]]);
  assert.deepEqual(game.hands[0], [deck[3], deck[7], deck[11]]);
  assert.equal(game.turn, 1);
});

test('deal leaves the rest as the pile, with the trump drawn last', () => {
  const deck = makeDeck();
  const game = new Game(2, 0, deck);
  assert.deepEqual(game.pile, deck.slice(6));
  assert.equal(game.trumpCard, deck[39]);
  assert.equal(game.pile.at(-1), game.trumpCard);
});

test('play rejects moves out of turn or with a card not in hand', () => {
  const game = new Game(2, 1, makeDeck());
  assert.throws(() => game.play(1, new Card('7', '♥')), /not your turn/);
  assert.throws(() => game.play(0, new Card('7', '♥')), /not in hand/);
  assert.equal(game.moves.length, 0);
});

test('play accepts a copy of a card, as received over the network', () => {
  const game = new Game(2, 1, makeDeck());
  game.play(0, new Card('K', '♥'));
  assert.deepEqual(game.hands[0], [new Card('A', '♥'), new Card('Q', '♥')]);
  assert.equal(game.turn, 1);
});

test('completed trick goes to the winner, who draws first and leads', () => {
  const deck = makeDeck();
  const game = new Game(2, 1, deck);
  game.play(0, new Card('K', '♥'));
  game.play(1, new Card('7', '♥'));
  assert.deepEqual(game.won[1], [new Card('K', '♥'), new Card('7', '♥')]);
  assert.equal(game.hands[1].at(-1), deck[6]);
  assert.equal(game.hands[0].at(-1), deck[7]);
  assert.equal(game.turn, 1);
  assert.equal(game.trick.length, 0);
});

test('a saved game with an illegal move is rejected on restore', () => {
  const game = new Game(2, 1, makeDeck());
  game.play(0, new Card('K', '♥'));
  const saved = JSON.parse(JSON.stringify(game));
  saved.moves[0].card = { rank: '7', suit: '♥' };
  assert.throws(() => Game.fromJSON(saved), /not in hand/);
});

test('deal rejects a wrong player count or deck size', () => {
  assert.throws(() => new Game(3));
  assert.throws(() => new Game(2, 0, makeDeck().slice(1)));
});

/** A game for 2 where seat 0 leads, holding the 2 of trumps, under which lies the King. */
const withTwo = () => {
  const first = new Card('2', '♠');
  const last = new Card('K', '♠');
  return new Game(2, 1, [first, ...makeDeck().filter((c) => !c.equals(first) && !c.equals(last)), last]);
};

test('whoever is dealt the 2 of trumps can exchange it for the trump card, before their first card', () => {
  const game = withTwo();
  assert.deepEqual([game.canExchange(0), game.canExchange(1)], [true, false]);
  assert.throws(() => game.exchange(1), /cannot exchange/);
  game.exchange(0);
  assert.ok(game.hands[0].some((c) => c.equals({ rank: 'K', suit: '♠' })));
  const { trumpCard, canExchange, exchangedBy, turn } = game.viewFor(0);
  assert.deepEqual([trumpCard, canExchange, exchangedBy, turn], [new Card('2', '♠'), false, 0, 0]);
  assert.deepEqual(Game.fromJSON(JSON.parse(JSON.stringify(game))).viewFor(0), game.viewFor(0));

  const late = withTwo();
  late.play(0, late.hands[0][1]);
  assert.throws(() => late.exchange(0), /cannot exchange/);
});
