import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Capixaba, MATCH_TARGET } from '../src/capixaba.js';
import { Card, makeDeck, shuffle } from '../src/rules.js';
import { assertNoCardLostOrDuplicated, assertViewsHideCards, seeded } from './helpers.js';

// A deck dealt by seat 3, so seat 0 leads. Each seat gets the cards listed for it,
// [rank, suit], topped up from the rest of the deck; the trump card, if any, is last.
const deckFor = (hands, trump) => {
  const listed = [...hands.flat(), ...(trump ? [trump] : [])];
  const rest = makeDeck().filter((c) => !listed.some(([rank, suit]) => c.rank === rank && c.suit === suit));
  const full = hands.map((hand) => [...hand.map(([rank, suit]) => new Card(rank, suit)), ...rest.splice(0, 3 - hand.length)]);
  // Seat s's cards go round by round: seat s's card in round r is at s + 4r.
  const dealt = [0, 1, 2].flatMap((round) => full.map((hand) => hand[round]));
  return trump ? [...dealt, ...rest, new Card(...trump)] : [...dealt, ...rest];
};

const cut = (hands, trump = ['K', '♠'], before = [0, 0]) => new Capixaba(3, deckFor(hands, trump), true, before);
const kinds = (deal) => deal.awards.map((a) => `${a.kind} ${a.team} ${a.points}`);

test('a cut deck turns up the first card that is not an Ace or 7 as the trump card', () => {
  const deck = makeDeck().filter((c) => c.rank !== 'K' || c.suit !== '♦');
  const top = [new Card('A', '♠'), new Card('7', '♥'), new Card('K', '♦')];
  const rest = deck.filter((c) => !top.some((t) => t.equals(c)));
  const deal = Capixaba.deal(3, true, [0, 0], [...top, ...rest], () => 0.5);
  assert.deepEqual(deal.trumpCard, new Card('K', '♦'));
  assert.equal(deal.trumpSuit, '♦');
  assert.equal(deal.pile.at(-1), deal.trumpCard);
  // The Ace and 7 turned up first are buried in the deck, not left on top to be dealt.
  assert.deepEqual(deal.hands[0][0], rest[0]);
  assert.ok(top.slice(0, 2).every((t) => deal.pile.some((c) => c.equals(t))));
  assertNoCardLostOrDuplicated(deal);
});

test('cutting deals Aces and 7s evenly to every seat', () => {
  const random = seeded(1);
  const deals = 20000;
  const counts = [0, 0, 0, 0];
  for (let i = 0; i < deals; i++) {
    const deal = Capixaba.deal(3, true, [0, 0], shuffle(makeDeck(), random), random);
    deal.hands.forEach((hand, seat) => (counts[seat] += hand.filter((c) => c.rank === 'A' || c.rank === '7').length));
  }
  // 8 Aces and 7s among the 39 cards other than the trump card, 3 to a hand.
  const expected = (3 * 8) / 39;
  counts.forEach((count, seat) => assert.ok(Math.abs(count / deals - expected) < 0.03, `seat ${seat}: ${count / deals}`));
});

test('a knocked deck makes hearts trumps, with no trump card', () => {
  const deal = Capixaba.deal(3, false, [0, 0], shuffle(makeDeck(), seeded(1)));
  assert.equal(deal.trumpSuit, '♥');
  assert.equal(deal.trumpCard, null);
  assert.equal(deal.viewFor(0).trumpCard, null);
  assert.equal(deal.viewFor(0).match.knocked, true);
});

test('the 2 of trumps can be exchanged for the trump card before its holder plays', () => {
  const deal = cut([[], [['2', '♠']]]);
  assert.equal(deal.canExchange(0), false);
  assert.equal(deal.canExchange(1), true);
  deal.exchange(1);
  assert.deepEqual(deal.trumpCard, new Card('2', '♠'));
  assert.equal(deal.pile.at(-1), deal.trumpCard);
  assert.ok(deal.hands[1].some((c) => c.equals({ rank: 'K', suit: '♠' })));
  assert.equal(deal.canExchange(1), false);
  assert.deepEqual(deal.moves, [{ seat: 1, exchange: true }]);
});

test('the 2 of trumps cannot be exchanged once its holder has played, or on a knocked deck', () => {
  const deal = cut([[['2', '♠']]]);
  deal.play(0, deal.hands[0][1]);
  assert.equal(deal.canExchange(0), false);
  assert.throws(() => deal.exchange(0), /cannot exchange/);
  const knocked = new Capixaba(3, deckFor([[['2', '♥']]]), false, [0, 0]);
  assert.equal(knocked.canExchange(0), false);
});

test('Heley: the Ace played directly on the 7 scores 1 for the Ace', () => {
  const deal = cut([[['7', '♠']], [['A', '♠']]]);
  deal.play(0, new Card('7', '♠'));
  deal.play(1, new Card('A', '♠'));
  assert.deepEqual(kinds(deal), ['heley 1 1']);
});

test('Heley scores double with hearts as trumps', () => {
  const deal = cut([[['7', '♥']], [['A', '♥']]], ['K', '♥']);
  deal.play(0, new Card('7', '♥'));
  deal.play(1, new Card('A', '♥'));
  assert.deepEqual(kinds(deal), ['heley 1 2']);
});

test('the 7 played after the Ace by an opponent scores 2 for the Ace', () => {
  const deal = cut([[['A', '♠']], [['7', '♠']]]);
  deal.play(0, new Card('A', '♠'));
  deal.play(1, new Card('7', '♠'));
  assert.deepEqual(kinds(deal), ['heleyAfter 0 2']);
});

test('Heley de Roda: the 7 led and taken by the Ace fourth scores 2 for the Ace', () => {
  const deal = cut([[['7', '♠']], [], [], [['A', '♠']]]);
  deal.play(0, new Card('7', '♠'));
  deal.play(1, deal.hands[1][0]);
  deal.play(2, deal.hands[2][0]);
  deal.play(3, new Card('A', '♠'));
  assert.deepEqual(kinds(deal), ['heleyDeRoda 1 2']);
});

test('Heley de Parceiros: partners playing the Ace and 7 score 2 for their opponents', () => {
  const deal = cut([[['7', '♠']], [], [['A', '♠']]]);
  deal.play(0, new Card('7', '♠'));
  deal.play(1, deal.hands[1][0]);
  deal.play(2, new Card('A', '♠'));
  assert.deepEqual(kinds(deal), ['heleyDeParceiros 1 2']);
});

test('Rodar o 7: the 7 led and not beaten scores 1 for its team', () => {
  const deal = cut([[['7', '♠']], [['2', '♥']], [['3', '♥']], [['4', '♥']]]);
  [0, 1, 2, 3].forEach((seat) => deal.play(seat, deal.hands[seat][0]));
  assert.deepEqual(kinds(deal), ['rodarO7 0 1']);
});

test('a Heley that reaches the target wins the match at once', () => {
  const deal = cut([[['7', '♠']], [['A', '♠']]], ['K', '♠'], [0, MATCH_TARGET - 1]);
  deal.play(0, new Card('7', '♠'));
  deal.play(1, new Card('A', '♠'));
  assert.equal(deal.matchWinner, 1);
  assert.equal(deal.over, true);
  assert.throws(() => deal.play(2, deal.hands[2][0]), /game is over/);
});

test('random deals score by the rules, and restore from JSON', () => {
  const dealPoints = { game: [1, 2], capote: [2, 3], all: [4, 4] };
  for (let seed = 1; seed <= 500; seed++) {
    const random = seeded(seed);
    const deal = Capixaba.deal(seed % 4, seed % 3 > 0, [0, 0], shuffle(makeDeck(), random), random);
    while (!deal.over) {
      const seat = deal.turn;
      if (deal.canExchange(seat) && random() < 0.5) deal.exchange(seat);
      const hand = deal.hands[seat];
      deal.play(seat, hand[Math.floor(random() * hand.length)]);
      assertNoCardLostOrDuplicated(deal);
      assertViewsHideCards(deal);
      assert.deepEqual(Capixaba.fromJSON(JSON.parse(JSON.stringify(deal))), deal, `seed ${seed}`);
    }
    if (deal.matchWinner !== null) continue; // Won by a Heley before the deal ended.
    const [a, b] = deal.scores;
    const last = deal.awards.at(-1);
    if (a === 60) {
      assert.ok(!last || !(last.kind in dealPoints), `seed ${seed}`);
      continue;
    }
    const team = a > 60 ? 0 : 1;
    const other = team === 0 ? b : a;
    const kind = other === 0 ? 'all' : other < 31 ? 'capote' : 'game';
    const hearts = deal.trumpSuit === '♥' ? 1 : 0;
    assert.deepEqual(last, { team, kind, points: dealPoints[kind][hearts] }, `seed ${seed}`);
  }
});
