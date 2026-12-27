// What the others at the table do is not trusted: see src/deal.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SharedDeal } from '../src/deal.js';
import { copy, dealt, nobody, spoiled, start, talk, terms } from './dealing.js';

test('is spoiled for the others by whoever does what is not allowed', async (t) => {
  t.mock.method(console, 'warn', nobody);
  /** What the player after the dealer, who leads, does with their deck. Their hand is in places 0, 4 and 8. */
  const cheats = {
    'a card that they did not draw': (deck) => deck.announce({ play: 20 }),
    "another's card": (deck) => deck.announce({ play: 1 }),
    'an exchange of what is not the 2 of trumps': (deck, deal) => {
      const place = [0, 4, 8].find((at) => deal.cards[at].rank !== '2');
      deck.reveal(place, 'all');
      deck.announce({ exchange: place });
    },
    nonsense: (deck) => deck.announce({ play: 'x' }),
  };
  await Promise.all(Object.entries(cheats).map(async ([name, cheat]) => {
    const deals = await dealt(4);
    const [cheater] = deals.splice(1, 1);
    assert.equal(cheater.game.turn, cheater.seat);
    cheat(cheater.deck, cheater);
    await talk([...deals, cheater]);
    assert.deepEqual(spoiled(deals), [true, true, true], name);
    assert.throws(() => deals[0].play(deals[0].view.hand[0]), /no game/);
  }));
});

test('holds a card announced out of turn until the turn comes', async () => {
  const deals = await dealt(4);
  const { deck } = deals[1];
  for (const place of [0, 4]) {
    deck.reveal(place, 'all');
    deck.announce({ play: place });
  }
  await talk(deals);
  assert.deepEqual(spoiled(deals), [false, false, false, false]);
  assert.deepEqual([deals[0].game.trick.length, deals[0].game.turn], [1, 2]);
});

test('stays with the dealer and the seats that it was first told', () => {
  const [deal] = start(terms(2));
  const again = SharedDeal.fromJSON(copy(deal), nobody);
  assert.deepEqual(again.terms, deal.terms);
  for (const wrong of [{ ids: ['ana', 'ana'] }, { ids: ['ana', 'bob', 'cris'] }, { dealer: 2 }, { dealer: '__proto__' }]) {
    assert.throws(() => new SharedDeal(terms(2, wrong), 0, nobody), /not a possible deal/);
  }
});
