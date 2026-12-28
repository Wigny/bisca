import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Mineira, MATCH_TARGET } from '../src/mineira.js';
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

const turnedUp = (hands, trump = ['K', '♠'], before = [0, 0]) => new Mineira(3, deckFor(hands, trump), false, before);
const kinds = (deal) => deal.awards.map((a) => `${a.kind} ${a.team} ${a.points}`);

// The last trick of a deal: each seat holds one card, and the other 36 are captured.
const lastTrick = (cards) => {
  const deal = turnedUp([[], [], [], []]);
  deal.hands = cards.map(([rank, suit]) => [new Card(rank, suit)]);
  deal.pile = [];
  deal.won = [makeDeck().filter((c) => !deal.hands.flat().some((h) => h.equals(c))), []];
  return deal;
};

test('a deck not knocked on turns up the first card that is not an Ace or 7 as the trump card', () => {
  const deck = makeDeck().filter((c) => c.rank !== 'K' || c.suit !== '♦');
  const top = [new Card('A', '♠'), new Card('7', '♥'), new Card('K', '♦')];
  const rest = deck.filter((c) => !top.some((t) => t.equals(c)));
  const deal = Mineira.deal(3, false, [0, 0], [...top, ...rest], () => 0.5);
  assert.deepEqual(deal.trumpCard, new Card('K', '♦'));
  assert.equal(deal.trumpSuit, '♦');
  assert.equal(deal.pile.at(-1), deal.trumpCard);
  // The Ace and 7 turned up first are buried in the deck, not left on top to be dealt.
  assert.deepEqual(deal.hands[0][0], rest[0]);
  assert.ok(top.slice(0, 2).every((t) => deal.pile.some((c) => c.equals(t))));
  assertNoCardLostOrDuplicated(deal);
});

test('turning up a trump deals Aces and 7s evenly to every seat', () => {
  const random = seeded(1);
  const deals = 20000;
  const counts = [0, 0, 0, 0];
  for (let i = 0; i < deals; i++) {
    const deal = Mineira.deal(3, false, [0, 0], shuffle(makeDeck(), random), random);
    deal.hands.forEach((hand, seat) => (counts[seat] += hand.filter((c) => c.rank === 'A' || c.rank === '7').length));
  }
  // 8 Aces and 7s among the 39 cards other than the trump card, 3 to a hand.
  const expected = (3 * 8) / 39;
  counts.forEach((count, seat) => assert.ok(Math.abs(count / deals - expected) < 0.03, `seat ${seat}: ${count / deals}`));
});

test('reads a deal saved when the choice of the trump was called a cut', () => {
  for (const knocked of [true, false]) {
    const { knocked: _, ...saved } = Mineira.deal(3, knocked, [0, 0]).toJSON();
    assert.equal(Mineira.fromJSON({ ...saved, cut: !knocked }).knocked, knocked);
  }
});

test('a knocked deck makes hearts trumps, with no trump card', () => {
  const deal = Mineira.deal(3, true, [0, 0], shuffle(makeDeck(), seeded(1)));
  assert.equal(deal.trumpSuit, '♥');
  assert.equal(deal.trumpCard, null);
  assert.equal(deal.viewFor(0).trumpCard, null);
  assert.equal(deal.viewFor(0).match.knocked, true);
});

test('the 2 of trumps can be exchanged for the trump card before its holder plays', () => {
  const deal = turnedUp([[], [['2', '♠']]]);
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
  const deal = turnedUp([[['2', '♠']]]);
  deal.play(0, deal.hands[0][1]);
  assert.equal(deal.canExchange(0), false);
  assert.throws(() => deal.exchange(0), /cannot exchange/);
  const knocked = new Mineira(3, deckFor([[['2', '♥']]]), true, [0, 0]);
  assert.equal(knocked.canExchange(0), false);
});

// Leads the 7 of trumps from seat 0, and plays the Ace on it from another seat.
const aceOnSeven = (seat, suit = '♠') => {
  const hands = [[['7', suit]], [], [], []];
  hands[seat] = [['A', suit]];
  const deal = turnedUp(hands, ['K', suit]);
  deal.play(0, new Card('7', suit));
  for (let s = 1; s < seat; s++) deal.play(s, deal.hands[s][0]);
  deal.play(seat, new Card('A', suit));
  return deal;
};

test('Relo: the Ace played on an opponent\'s 7 scores 1, from either side, hearts or not', () => {
  assert.deepEqual(kinds(aceOnSeven(1)), ['relo 1 1']);
  assert.deepEqual(kinds(aceOnSeven(3)), ['relo 1 1']);
  assert.deepEqual(kinds(aceOnSeven(1, '♥')), ['relo 1 1']);
});

test('the Ace played on a partner\'s 7 scores nothing for anybody', () => {
  const deal = aceOnSeven(2);
  assert.deepEqual(kinds(deal), []);
  deal.play(3, deal.playable(3)[0]);
  assert.deepEqual(kinds(deal), []);
});

test('the 7 played after the Ace, as can happen in the last trick, scores nothing', () => {
  const byOpponent = lastTrick([['A', '♠'], ['7', '♠'], ['3', '♥'], ['4', '♥']]);
  const byPartner = lastTrick([['A', '♠'], ['3', '♥'], ['7', '♠'], ['4', '♥']]);
  for (const deal of [byOpponent, byPartner]) {
    [0, 1, 2, 3].forEach((seat) => deal.play(seat, deal.hands[seat][0]));
    assert.ok(!deal.awards.some((a) => a.kind === 'relo'));
  }
});

test('the Ace of trumps cannot be played before the 7, even by whoever holds both', () => {
  const [ace, seven] = [new Card('A', '♠'), new Card('7', '♠')];
  const deal = turnedUp([[['A', '♠'], ['7', '♠'], ['2', '♥']], [], [], []]);
  assert.deepEqual(deal.viewFor(0).playable, [seven, new Card('2', '♥')]);
  assert.throws(() => deal.play(0, ace), /not allowed/);
  assert.equal(deal.viewFor(0).match.sevenPlayed, false);
  deal.play(0, seven);
  assert.equal(deal.viewFor(0).match.sevenPlayed, true);
  assert.ok(deal.playable(0).some((c) => c.equals(ace)));
  // The Ace of another suit is free.
  assert.equal(turnedUp([[['A', '♥']], [], [], []]).playable(0).length, 3);
});

test('Rodar o 7: the 7 led and not beaten scores 1 for its team', () => {
  const deal = turnedUp([[['7', '♠']], [['2', '♥']], [['3', '♥']], [['4', '♥']]]);
  [0, 1, 2, 3].forEach((seat) => deal.play(seat, deal.hands[seat][0]));
  assert.deepEqual(kinds(deal), ['rodarO7 0 1']);
});

test('Rodar o 7 scores only in the first trick', () => {
  // Seat 0 wins the first trick with a trump, then leads the 7.
  const deal = turnedUp([[['K', '♠'], ['7', '♠']], [['2', '♥'], ['5', '♥']], [['3', '♥'], ['6', '♥']], [['4', '♥'], ['Q', '♥']]], ['J', '♠']);
  [0, 1, 2, 3].forEach((seat) => deal.play(seat, deal.hands[seat][0]));
  assert.equal(deal.turn, 0);
  [0, 1, 2, 3].forEach((seat) => deal.play(seat, deal.hands[seat][0]));
  assert.ok(deal.lastTrick[0].card.equals({ rank: '7', suit: '♠' }));
  assert.deepEqual(kinds(deal), []);
});

test('7 no fundo: the last player to a trick cannot play the 7 of trumps', () => {
  const seven = new Card('7', '♠');
  const deal = turnedUp([[], [], [], [['7', '♠'], ['4', '♦'], ['5', '♦']]]);
  assert.equal(deal.playable(3).length, 3);
  [0, 1, 2].forEach((seat) => deal.play(seat, deal.hands[seat][0]));
  assert.deepEqual(deal.viewFor(3).playable, [new Card('4', '♦'), new Card('5', '♦')]);
  assert.throws(() => deal.play(3, seven), /not allowed/);
  assert.equal(deal.moves.length, 3);
  deal.play(3, new Card('4', '♦'));
});

test('7 no fundo: allowed to whoever also holds the Ace of trumps, and to any other player', () => {
  const withAce = turnedUp([[], [], [], [['7', '♠'], ['A', '♠']]]);
  [0, 1, 2].forEach((seat) => withAce.play(seat, withAce.hands[seat][0]));
  withAce.play(3, new Card('7', '♠'));
  const third = turnedUp([[], [], [['7', '♠']], []]);
  [0, 1].forEach((seat) => third.play(seat, third.hands[seat][0]));
  third.play(2, new Card('7', '♠'));
});

test('7 no fundo: allowed in the last trick', () => {
  const deal = lastTrick([['2', '♥'], ['3', '♥'], ['4', '♥'], ['7', '♠']]);
  [0, 1, 2, 3].forEach((seat) => deal.play(seat, deal.hands[seat][0]));
  assert.equal(deal.over, true);
});

// The end of a deal in which team 0 takes these cards and team 1 the rest.
const dealEnd = (isTeam0, trump) => {
  const deal = turnedUp([[], [], [], []], trump);
  deal.won = [makeDeck().filter(isTeam0), makeDeck().filter((c) => !isTeam0(c))];
  deal.scoreDeal();
  return { scores: deal.scores, awards: kinds(deal) };
};

test('a deal won scores 1, or 2 with hearts as trumps, and a capote always 1 more', () => {
  const hearts = ['K', '♥'];
  const most = (c) => c.suit !== '♠' && c.suit !== '♣' || c.rank === 'A';
  assert.deepEqual(dealEnd(most), { scores: [82, 38], awards: ['game 0 1'] });
  assert.deepEqual(dealEnd(most, hearts), { scores: [82, 38], awards: ['game 0 2'] });
  const capote = (c) => c.suit === '♠';
  assert.deepEqual(dealEnd(capote), { scores: [30, 90], awards: ['game 1 1', 'capote 1 1'] });
  assert.deepEqual(dealEnd(capote, hearts), { scores: [30, 90], awards: ['game 1 2', 'capote 1 1'] });
  // 31 is enough to escape it; every point is a capote like any other.
  const escaped = (c) => c.rank === 'A' && c.suit !== '♠' && c.suit !== '♣' || c.rank === 'J' && c.suit !== '♠';
  assert.deepEqual(dealEnd(escaped), { scores: [31, 89], awards: ['game 1 1'] });
  assert.deepEqual(dealEnd(() => true), { scores: [120, 0], awards: ['game 0 1', 'capote 0 1'] });
  const half = (c) => c.suit === '♠' || c.suit === '♣';
  assert.deepEqual(dealEnd(half), { scores: [60, 60], awards: [] });
});

test('partners see each other\'s hands until they play, at the start and when the pile runs out', () => {
  // From far behind, so that nothing ends the deal early.
  const deal = Mineira.deal(3, true, [-100, -100], shuffle(makeDeck(), seeded(1)));
  let shown = 0;
  while (!deal.over) {
    const trick = (deal.won[0].length + deal.won[1].length) / 4;
    for (const seat of [0, 1, 2, 3]) {
      const expected = (trick === 0 || trick === 7) && !deal.trick.some((p) => p.seat === seat);
      const { partnerHand } = deal.viewFor(seat);
      assert.deepEqual(partnerHand, expected ? deal.hands[(seat + 2) % 4] : null, `trick ${trick}, seat ${seat}`);
      if (partnerHand) shown++;
    }
    deal.play(deal.turn, deal.playable(deal.turn)[0]);
  }
  assert.equal(shown, 20);
});

test('a relo that reaches the target wins the match at once', () => {
  const deal = turnedUp([[['7', '♠']], [['A', '♠']]], ['K', '♠'], [0, MATCH_TARGET - 1]);
  deal.play(0, new Card('7', '♠'));
  deal.play(1, new Card('A', '♠'));
  assert.equal(deal.matchWinner, 1);
  assert.equal(deal.over, true);
  assert.throws(() => deal.play(2, deal.hands[2][0]), /game is over/);
});

test('random deals score by the rules, and restore from JSON', () => {
  for (let seed = 1; seed <= 500; seed++) {
    const random = seeded(seed);
    const deal = Mineira.deal(seed % 4, seed % 3 === 0, [0, 0], shuffle(makeDeck(), random), random);
    while (!deal.over) {
      const seat = deal.turn;
      if (deal.canExchange(seat) && random() < 0.5) deal.exchange(seat);
      const hand = deal.playable(seat);
      deal.play(seat, hand[Math.floor(random() * hand.length)]);
      assertNoCardLostOrDuplicated(deal);
      assertViewsHideCards(deal);
      assert.deepEqual(Mineira.fromJSON(JSON.parse(JSON.stringify(deal))), deal, `seed ${seed}`);
    }
    if (deal.matchWinner !== null) continue; // Won before the deal ended.
    const [a, b] = deal.scores;
    const scored = deal.awards.filter((x) => x.kind === 'game' || x.kind === 'capote');
    const team = a > 60 ? 0 : 1;
    const expected = [];
    if (a !== 60) expected.push({ team, kind: 'game', points: deal.trumpSuit === '♥' ? 2 : 1 });
    if (Math.min(a, b) < 31) expected.push({ team, kind: 'capote', points: 1 });
    assert.deepEqual(scored, expected, `seed ${seed}`);
  }
});
