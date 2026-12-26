import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, makeDeck, shuffle } from '../src/rules.js';

// mulberry32: a small seeded generator, so any failing game can be replayed.
const seeded = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// Every card is in exactly one place: a hand, the pile, the trick or a team's captures.
const assertNoCardLostOrDuplicated = (game) => {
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

// No view, as sent over the network, shows another hand or the pile (bar the face-up trump).
const assertViewsHideCards = (game) => {
  const trump = game.trumpCard && game.trumpCard.rank + game.trumpCard.suit;
  game.hands.forEach((_, seat) => {
    const visible = new Set(cardsIn(JSON.parse(JSON.stringify(game.viewFor(seat)))));
    const hidden = [...game.hands.filter((_, s) => s !== seat).flat(), ...game.pile]
      .map((c) => c.rank + c.suit)
      .filter((c) => c !== trump);
    hidden.forEach((c) => assert.ok(!visible.has(c), `seat ${seat} can see ${c}`));
  });
};

for (const players of [2, 4]) {
  test(`${players}-player random games finish with 120 points and no card lost`, () => {
    for (let seed = 1; seed <= 500; seed++) {
      const random = seeded(seed);
      const game = new Game(players, seed % players, shuffle(makeDeck(), random));
      while (!game.over) {
        const hand = game.hands[game.turn];
        game.play(game.turn, hand[Math.floor(random() * hand.length)]);
        assertNoCardLostOrDuplicated(game);
        assertViewsHideCards(game);
        assert.deepEqual(Game.fromJSON(JSON.parse(JSON.stringify(game))), game, `seed ${seed}`);
      }
      assert.equal(game.moves.length, 40, `seed ${seed}`);
      assert.equal(game.scores[0] + game.scores[1], 120, `seed ${seed}`);
      assert.notEqual(game.winner, null, `seed ${seed}`);
    }
  });
}
