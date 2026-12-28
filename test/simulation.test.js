import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, makeDeck, shuffle } from '../src/game/rules.js';
import { assertNoCardLostOrDuplicated, assertViewsHideCards, seeded } from './helpers.js';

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
