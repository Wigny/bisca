// What hardly ever happens in a deal between people, by playing many of them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { Mineira } from '../src/game/mineira.js';
import { seeded } from './helpers.js';
import { chance } from './plain-deck.js';

registerHooks({
  resolve: (name, context, next) =>
    name === 'secret-deck' ? { url: new URL('./plain-deck.js', import.meta.url).href, shortCircuit: true } : next(name, context),
});
const { SharedDeal } = await import('../src/online/deal.js');

test('nobody sees what they may not, nor takes an allowed card for a foul, however the cards fall', () => {
  const found = { acesShown: 0, exchanges: 0, wonEarly: 0, reshuffled: 0 };
  for (let seed = 1; seed <= 400; seed++) {
    const random = seeded(seed);
    chance.random = random;
    const players = seed % 4 === 0 ? 2 : 4;
    const terms = { id: `${seed}`, ids: ['ana', 'bob', 'cris', 'dani'].slice(0, players), dealer: seed % players, before: [seed % 4, 0] };
    const deals = terms.ids.map((_, seat) => new SharedDeal(terms, seat, () => {}));
    deals.find((deal) => deal.chooser === deal.seat)?.chooseTrump(seed % 3 === 0);
    while (!deals[0].over) {
      const deal = deals[deals[0].game.turn];
      if (deal.view.canExchange) {
        deal.exchange();
        found.exchanges += 1;
      }
      const { playable, trick, hand } = deal.view;
      const { game } = deal;
      // Whoever has the 7 of trumps, and the Ace too, keeps it for when they have to show the Ace.
      const seven = playable.find((card) => card.rank === '7' && card.suit === game.trumpSuit);
      const hasAce = hand.some((card) => card.rank === 'A' && card.suit === game.trumpSuit);
      const others = playable.filter((card) => card !== seven || !hasAce);
      const needsAce = seven && hasAce && trick.length === players - 1 && game instanceof Mineira && hand.length > 1;
      if (needsAce) found.acesShown += 1;
      const card = needsAce || others.length === 0 ? seven : others[Math.floor(random() * others.length)];
      deal.play(card);
      assert.ok(!deals.some((each) => each.spoiled), `seed ${seed}`);
      for (const { view, seat } of deals) {
        assert.deepEqual(view.hand, deals[seat].game.hands[seat]);
        if (deals[0].over) continue;
        const seen = deals[seat].game.hands.flatMap((cards, other) => (cards.some((each) => each.rank) ? [other] : []));
        const partner = (seat + 2) % 4;
        for (const other of seen) {
          // Bar the Ace shown for the 7, the trump card, and what partners show.
          if (other === seat || (players === 4 && other === partner)) continue;
          const open = deals[seat].game.hands[other].filter((each) => each.rank);
          for (const each of open) assert.ok(each.suit === deals[0].game.trumpSuit, `seed ${seed}: ${seat} sees the ${each.rank}${each.suit} of ${other}`);
        }
      }
    }
    if (players === 4) {
      found.wonEarly += deals[0].game.hands[0].length > 0;
      found.reshuffled += deals[0].decks.length > 1;
    }
  }
  for (const [what, times] of Object.entries(found)) assert.ok(times > 0, `never happened: ${what}`);
  console.log(found);
});

test('all find out who exchanges another card than the 2 of trumps, even while they do have it', (t) => {
  t.mock.method(console, 'warn', () => {});
  for (let seed = 1; ; seed++) {
    assert.ok(seed < 100, 'nobody ever has the 2 of trumps');
    chance.random = seeded(seed);
    const terms = { id: `exchange${seed}`, ids: ['ana', 'bob', 'cris', 'dani'], dealer: 0, before: [0, 0] };
    const deals = terms.ids.map((_, seat) => new SharedDeal(terms, seat, () => {}));
    deals[1].chooseTrump(false);
    const cheater = deals.find((deal) => deal.view.canExchange);
    if (!cheater) continue;
    const other = cheater.view.hand.find((card) => card.rank !== '2');
    const place = cheater.cards.indexOf(other);
    cheater.deck.reveal(place, 'all');
    cheater.deck.announce({ exchange: place });
    assert.deepEqual(deals.map((deal) => deal.spoiled), [true, true, true, true]);
    return;
  }
});
