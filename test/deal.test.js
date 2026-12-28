import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quickCard } from '../src/game/bot.js';
import { SharedDeal } from '../src/online/deal.js';
import { Mineira } from '../src/game/mineira.js';
import { Game } from '../src/game/rules.js';
import { copy, dealt, move, nobody, seats, spoiled, start, talk, terms } from './dealing.js';

for (const [name, players, knock] of [['Bisca', 2], ['Bisca Mineira', 4, false], ['Bisca Mineira, knocked', 4, true]]) {
  test(`${name}: each sees just what someone with the whole deck would show them`, async () => {
    const deals = await dealt(players, knock);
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
      const whole = players === 2 ? new Game(2, 0, cards) : new Mineira(0, cards, knock === true, [0, 0]);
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
      assert.deepEqual(again.view, deal.view);
      return again;
    });
  };
  reload();
  deals[1].chooseTrump(false);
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

test('a card played while another player exchanges leaves the hand at once', async () => {
  for (let i = 0; ; i++) {
    assert.ok(i < 100, 'nobody ever has the 2 of trumps');
    const deals = await dealt(4);
    const player = deals[deals[0].game.turn];
    // An opponent: partners see each other's hands by then.
    const exchanger = deals.find((deal) => deal.seat % 2 !== player.seat % 2 && deal.view.canExchange);
    if (!exchanger) continue;
    exchanger.exchange();
    for (const parcel of copy(exchanger.parcelsFor(player.seat))) player.receive(exchanger.seat, parcel);
    // The card of the exchange takes a moment to be opened.
    player.play(player.view.hand.find((card) => player.view.playable.includes(card)));
    assert.deepEqual([player.view.hand.length, player.view.trick.length], [2, 1]);
    await talk(deals);
    assert.ok(!spoiled(deals).includes(true));
    for (const { game } of deals) assert.deepEqual([game.exchangedBy, game.trick.length], [exchanger.seat, 1]);
    return;
  }
});

test('refuses what is not allowed, without spoiling the deal', async () => {
  const deals = await dealt(4);
  const player = deals[deals[0].game.turn];
  const other = deals[(player.seat + 1) % 4];
  const before = JSON.stringify(deals);
  assert.throws(() => other.play(other.view.hand[0]), /turn/);
  assert.throws(() => player.play(other.view.hand[0]), /not allowed/);
  assert.throws(() => other.chooseTrump(false), /not yours/);
  assert.equal(JSON.stringify(deals), before);
});
