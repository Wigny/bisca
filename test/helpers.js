// Shared by the tests. Not a test file itself: node --test runs only *.test.js.
import assert from 'node:assert/strict';
import { Mineira, isAceOrSeven } from '../src/game/mineira.js';
import { makeDeck, shuffle } from '../src/game/rules.js';

// mulberry32: a small seeded generator, so any failing game can be replayed.
export const seeded = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// Every card is in exactly one place: a hand, the pile, the trick or a team's captures.
export const assertNoCardLostOrDuplicated = (game) => {
  const cards = [...game.hands.flat(), ...game.pile, ...game.trick.map((p) => p.card), ...game.won.flat()];
  assert.equal(cards.length, 40);
  assert.equal(new Set(cards).size, 40);
};

// Every { rank, suit } anywhere in a value, as "rank+suit" keys.
const cardsIn = (value) =>
  value && typeof value === 'object'
    ? 'rank' in value && 'suit' in value
      ? [value.rank + value.suit]
      : Object.values(value).flatMap(cardsIn)
    : [];

// No view, as sent over the network, shows another hand or the pile, bar the
// face-up trump and a partner's hand while it is shown.
export const assertViewsHideCards = (game) => {
  const trump = game.trumpCard && game.trumpCard.rank + game.trumpCard.suit;
  game.hands.forEach((_, seat) => {
    const visible = new Set(cardsIn(JSON.parse(JSON.stringify(game.viewFor(seat)))));
    const shown = game.viewFor(seat).partnerHand ? (seat + 2) % 4 : seat;
    const hidden = [...game.hands.filter((_, s) => s !== seat && s !== shown).flat(), ...game.pile]
      .map((c) => c.rank + c.suit)
      .filter((c) => c !== trump);
    hidden.forEach((c) => assert.ok(!visible.has(c), `seat ${seat} can see ${c}`));
  });
};

/** A deal of Bisca Mineira with all its cards open. */
export const mineiraDeal = (dealer, knocked, before, random = Math.random) => {
  let deck = shuffle(makeDeck(), random);
  while (!knocked && isAceOrSeven(deck[deck.length - 1])) deck = shuffle(makeDeck(), random);
  return new Mineira(dealer, deck, knocked, before);
};
