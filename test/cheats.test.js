// What the others at the table do is not trusted: see src/online/deal.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quickCard } from '../src/game/bot.js';
import { SharedDeal, checkScore, isBot, isFair } from '../src/online/deal.js';
import { copy, dealt, move, nobody, seats, spoiled, start, talk, terms } from './dealing.js';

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
    for (const { seat, problem } of deals) assert.deepEqual(problem, { kind: 'refused', seat: 1, by: seat }, name);
    assert.throws(() => deals[0].play(deals[0].view.hand[0]), /no game/);
  }));
});

test('all are told of a move that only one of them saw not to be allowed', async (t) => {
  t.mock.method(console, 'warn', nobody);
  const deals = await dealt(4);
  const [ana, bob, cris, dani] = deals;
  bob.play(bob.view.playable[0]);
  await talk(deals, (messages, from, to) => {
    for (const { said } of messages) if (from === 1 && to === 2 && said?.play !== undefined) said.play = 20;
  });
  assert.deepEqual(cris.problem, { kind: 'refused', seat: 1, by: 2 });
  for (const { problem } of [ana, bob, dani]) assert.deepEqual(problem, { kind: 'refused', seat: 1, by: 2 });
});

test('a deal in which someone tells different plays to different players does not count', async (t) => {
  t.mock.method(console, 'warn', nobody);
  let found = 0;
  for (let i = 0; found === 0; i++) {
    assert.ok(i < 20, 'the others never got to the end');
    let deals = await dealt(4);
    const isLate = () => deals[0].game.pile.length === 0 && deals[0].game.trick.length === 0 && deals[0].game.hands[0].length === 2;
    while (!deals[0].over && !isLate()) {
      move(deals);
      await talk(deals);
    }
    if (deals[0].over) continue;
    const saved = copy(deals);
    for (const cheater of seats(4)) {
      deals = saved.map((each) => SharedDeal.fromJSON(copy(each), nobody));
      const victim = (cheater + 1) % 4;
      const swap = (messages, from, to) => {
        const plays = messages.filter(({ said }) => said?.play !== undefined);
        if (from === cheater && to === victim && plays.length === 2) [plays[0].said, plays[1].said] = [plays[1].said, plays[0].said];
      };
      const { deck, cards, game } = deals[cheater];
      for (const card of game.hands[cheater]) {
        deck.reveal(cards.indexOf(card), 'all');
        deck.announce({ play: cards.indexOf(card) });
      }
      await talk(deals, swap);
      for (let player; (player = deals.find(({ seat, spoiled, view }) => seat !== cheater && !spoiled && view?.turn === seat && view.playable.length > 0)); ) {
        player.play(quickCard(player.view));
        await talk(deals, swap);
      }
      // Sometimes the others cannot even finish, as they do not agree on whose turn it is.
      if (!deals.every((deal) => deal.over)) continue;
      found++;
      assert.ok(!deals.some((deal) => deal.agreed));
      assert.ok(deals.some((deal) => deal.spoiled));
    }
  }
});

test('nobody spoils a deal once all agreed on it', async () => {
  const deals = await dealt(2);
  while (!deals[0].over) {
    move(deals);
    await talk(deals);
  }
  assert.deepEqual(deals.map((deal) => deal.agreed), [true, true]);
  // Bob can no longer announce anything, but he could send it all the same.
  assert.throws(() => deals[1].deck.announce({ foul: 0 }), /finished/);
  const letter = copy(deals[1].deck.outgoing(0));
  deals[0].deck.receive(1, { ...letter, version: letter.version + 1, from: letter.from + letter.messages.length, messages: [{ said: { foul: 0 } }] });
  await talk(deals);
  assert.deepEqual([deals[0].problem, deals[0].agreed], [null, true]);
});

test('a deal is agreed on only once all checked its cards', async () => {
  const deals = await dealt(4);
  // Cris's browser, changed, does not check them.
  const { deck } = deals[2];
  deck.finish = () => {};
  while (!deals[0].over) {
    move(deals);
    await talk(deals);
  }
  assert.deepEqual(deals.map((deal) => deal.agreed), [false, false, false, false]);
  assert.deepEqual(deals.map((deal) => deal.problem), [null, null, null, null]);
  delete deck.finish;
  deck.finish();
  await talk(deals);
  assert.deepEqual(deals.map((deal) => deal.agreed), [true, true, true, true]);
});

test('all are told when someone has another version of the game', async () => {
  const deals = await dealt(2);
  const letter = copy(deals[1].deck.outgoing(0));
  deals[0].deck.receive(1, { ...letter, format: letter.format + 1, version: letter.version + 1 });
  await talk(deals);
  assert.deepEqual(deals.map((deal) => deal.problem), [{ kind: 'version' }, { kind: 'version' }]);
});

test('takes from the host only a new match, or a score that comes of the last deal, and cannot check one without it', async () => {
  const before = /** @type {const} */ ([1, 2]);
  const deals = await dealt(4, false, { before });
  const [last] = deals;
  const { ids } = last.terms;
  const check = (dealer, before, deal = last, who = ids) => checkScore({ id: 'next', ids: who, dealer, before }, deal);
  const right = (...args) => check(...args) === 'right';
  assert.ok(right(0, [0, 0]) && right(2, [0, 0], undefined));
  assert.ok(right(0, [1, 2]), 'the same again, as it is not over');
  for (const wrong of [[1, [1, 2]], [0, [3, 2]], [0, [2, 1]]]) assert.equal(check(...wrong), 'wrong', JSON.stringify(wrong));
  assert.equal(check(0, [1, 2], null), 'unknown', 'without a copy');
  assert.equal(check(0, [1, 2], last, ['ana', 'bob', 'cris', 'eva']), 'unknown', 'with someone else');
  while (!last.over) {
    move(deals);
    await talk(deals);
  }
  const { next } = last;
  assert.ok(right(next.dealer, next.before));
  assert.ok(!right(0, [1, 2]), 'the same again, once all agreed on it');
});

test('holds a card announced out of turn until the turn comes', async () => {
  const deals = await dealt(4);
  const { deck, cards, view } = deals[1];
  // The first must be allowed: the Ace of trumps, or the 7, may have to wait.
  const places = [0, 4, 8].sort((a, b) => Number(view.playable.includes(cards[b])) - Number(view.playable.includes(cards[a])));
  for (const place of places.slice(0, 2)) {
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
  for (const wrong of [{ ids: ['ana', 'bob', 'cris'] }, { dealer: 2 }, { dealer: '__proto__' }, { before: [-1, 0] }, { before: [0] }]) {
    assert.throws(() => new SharedDeal(terms(2, wrong), 0, nobody), /not a possible deal/);
  }
});

test('a bot has its cards with its partner, and nobody has those of an opponent', () => {
  for (const [ids, bots] of [[['a', 'b'], []], [['a', 'b', 'c', 'd'], []], [['a', 'b', 'a', 'd'], [2]], [['a', 'b', 'c', 'b'], [3]]]) {
    assert.equal(isFair(ids), true, ids.join());
    assert.deepEqual([...ids.keys()].filter((seat) => isBot(ids, seat)), bots);
  }
  for (const ids of [['a', 'a'], ['a', 'a', 'c', 'd'], ['a', 'b', 'b', 'd'], ['a', 'b', 'c', 'a']]) assert.equal(isFair(ids), false, ids.join());
});
