import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quickCard } from '../src/bot.js';
import { SharedDeal } from '../src/deal.js';
import { Mineira } from '../src/mineira.js';
import { Game } from '../src/rules.js';
import { copy, dealt, move, nobody, seats, spoiled, start, talk, terms } from './dealing.js';

for (const [name, players, cut] of [['Bisca', 2], ['Bisca Mineira', 4, true], ['Bisca Mineira, knocked', 4, false]]) {
  test(`${name}: each sees just what someone with the whole deck would show them`, async () => {
    const deals = await dealt(players, cut);
    /** What each saw after each move, and the moves by then. */
    const steps = [];
    const settle = async () => {
      await talk(deals);
      steps.push({ views: deals.map((deal) => deal.view), moves: deals[0].game.moves });
    };
    await settle();
    while (!deals[0].over) {
      const deal = deals[deals[0].game.turn];
      if (deal.view.canExchange) {
        deal.exchange();
        await settle();
      }
      deal.play(quickCard(deal.view));
      await settle();
    }
    assert.ok(!spoiled(deals).includes(true));
    const { cards } = deals[0];
    assert.ok(cards.every((card) => card.rank), 'at the end, all is shown');
    for (const { views, moves } of steps) {
      const whole = players === 2 ? new Game(2, 0, cards) : new Mineira(0, cards, !cut, [0, 0]);
      moves.forEach((played) => (played.exchange ? whole.exchange(played.seat) : whole.replay(played)));
      assert.deepEqual(views, seats(players).map((seat) => whole.viewFor(seat)));
    }
  });
}

test('goes on after any reloads, at any moment', async () => {
  let deals = start(terms(4));
  const reload = () => {
    deals = deals.map((deal) => {
      const again = SharedDeal.fromJSON(copy(deal), nobody);
      assert.deepEqual(again.view && { ...again.view, playable: deal.view.playable, canExchange: deal.view.canExchange }, deal.view);
      return again;
    });
  };
  reload();
  deals[1].cut(true);
  reload();
  await talk(deals);
  while (!deals[0].over) {
    move(deals);
    if (deals[0].game.moves.length % 9 === 0) reload();
    await talk(deals);
  }
  assert.ok(!spoiled(deals).includes(true));
  for (const { game } of deals) assert.deepEqual(game.scores, deals[0].game.scores);
});

test('after a reload, shows the cards at once, but lets none be played before the keys are ready', async () => {
  const deals = await dealt(2);
  const deal = deals[deals[0].game.turn];
  const again = SharedDeal.fromJSON(copy(deal), nobody);
  assert.deepEqual(again.view.hand, deal.view.hand);
  assert.deepEqual(again.view.playable, []);
  assert.throws(() => again.play(deal.view.hand[0]), /not allowed now/);
  await again.idle();
  assert.deepEqual(again.view, deal.view);
  again.play(deal.view.hand[0]);
});

test('until the next card can be seen, shows the table before anyone draws', async () => {
  const deals = await dealt(2);
  move(deals);
  await talk(deals);
  const player = move(deals);
  const { view } = player;
  assert.deepEqual([view.hand.length, view.handCounts, view.pileSize, view.playable], [2, [2, 2], 34, []]);
  assert.equal(view.lastTrick.length, 2);
  assert.ok(view.trumpCard);
  assert.throws(() => player.play(view.hand[0]), /not/);
  await talk(deals);
  assert.deepEqual([player.view.hand.length, player.view.pileSize], [3, 32]);
});

test('refuses what is not allowed, without spoiling the deal', async () => {
  const deals = await dealt(4);
  const player = deals[deals[0].game.turn];
  const other = deals[(player.seat + 1) % 4];
  const before = JSON.stringify(deals);
  assert.throws(() => other.play(other.view.hand[0]), /turn/);
  assert.throws(() => player.play(other.view.hand[0]), /not allowed/);
  assert.throws(() => other.cut(true), /cut/);
  assert.equal(JSON.stringify(deals), before);
});
