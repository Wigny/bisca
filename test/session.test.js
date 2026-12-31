import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HOST, MAX_NAME_LENGTH, Session, playIn } from '../src/online/session.js';
import { quickCard } from '../src/game/bot.js';
import { SharedDeal, checkScore } from '../src/online/deal.js';
import { Game } from '../src/game/rules.js';
import { copy, talk, talk as talkAll } from './dealing.js';

const lobby = (...guests) => {
  const session = new Session('Host');
  for (const name of guests) {
    session.join(name.toLowerCase());
    session.act(name.toLowerCase(), { type: 'enter', name });
  }
  return session;
};

/** Who is at the table. */
const named = (session) => session.tableFor(HOST).people.map(({ name }) => name);

const pair = () => {
  const session = lobby('Ana');
  session.start();
  return session;
};

/** The host plays with a guest or, for null, the computer. */
const trio = (partner) => {
  const session = lobby('Ana', 'Bob');
  session.act(HOST, { type: 'pair', with: partner });
  session.start();
  return session;
};

const four = () => {
  const session = lobby('Ana', 'Bob', 'Cris');
  session.act(HOST, { type: 'pair', with: 'bob' });
  session.start();
  return session;
};

/** The deal as each seat has it. Those in the host's browser are the session's own. */
const everyDeal = ({ shared, deals }) =>
  shared.terms.ids.map((_, seat) => deals.find((deal) => deal.seat === seat) ?? new SharedDeal(copy(shared.terms), seat, () => {}));

/** Plays to the end, whether among people or against the computer. */
const playOn = async (session, deals = session.shared && everyDeal(session), alter = undefined) => {
  const talk = (all) => talkAll(all, alter);
  if (deals) await talk(deals);
  while (!session.game?.over) {
    if (session.botTurn) {
      session.moveBot();
      if (deals) await talk(deals);
    } else if (deals) {
      const deal = deals[session.chooser ?? session.game.turn];
      const action = session.chooser === null ? { type: 'play', card: quickCard(deal.view) } : { type: 'trump', knock: true };
      if (deal === session.shared) session.act(HOST, action);
      else playIn(deal, action);
      await talk(deals);
    } else session.act(HOST, { type: 'play', card: quickCard(session.seen.view) });
  }
};

test('lists people as they arrive, once each', () => {
  const session = lobby('Ana', 'Bob');
  session.act('ana', { type: 'enter', name: 'Ana' });
  assert.deepEqual(named(session), ['Host', 'Ana', 'Bob']);
});

test('refuses an empty name, and shortens a long one', () => {
  const session = lobby();
  assert.throws(() => session.act('ana', { type: 'enter', name: '  ' }), /name is empty/);
  session.act('ana', { type: 'enter', name: 'x'.repeat(100) });
  assert.equal(session.people[1].name.length, MAX_NAME_LENGTH);
});

test('drops a person who leaves before the start', () => {
  const session = lobby('Ana', 'Bob');
  session.leave('ana');
  assert.deepEqual(named(session), ['Host', 'Bob']);
});

test('starts Bisca for 2 against a bot with one person', () => {
  const session = lobby();
  session.start();
  assert.deepEqual(session.tableFor(HOST).names, ['Host', null]);
  assert.equal(session.game.players, 2);
});

test('starts Bisca for 2 with two people', () => {
  const session = pair();
  assert.deepEqual(session.tableFor('ana').names, ['Host', 'Ana']);
  assert.equal(session.shared.players, 2);
});

test('seats the chosen partner across from the host, with a bot for the fourth, whose partner has its cards', () => {
  for (const [partner, names, ids, here] of [
    [null, ['Host', 'Ana', null, 'Bob'], [HOST, 'ana', HOST, 'bob'], [0, 2]],
    ['ana', ['Host', 'Bob', 'Ana', null], [HOST, 'bob', 'ana', 'bob'], [0]],
  ]) {
    const session = trio(partner);
    assert.deepEqual(session.tableFor(HOST).names, names);
    assert.deepEqual(session.shared.terms.ids, ids);
    assert.deepEqual(session.deals.map(({ seat }) => seat), here);
  }
});

test('anyone chooses with whom they play, and the others play together, until someone is ready', () => {
  const session = lobby('Ana', 'Bob', 'Cris');
  const choose = (id, partner) => session.act(id, { type: 'pair', with: partner });
  assert.deepEqual(session.pair, [HOST, 'ana'], 'until someone chooses');
  choose('ana', 'bob');
  for (const partner of ['ana', 'dani', null, 3]) assert.throws(() => choose('ana', partner), /no such player/);
  assert.throws(() => choose('dani', 'ana'), /not at the table/);
  session.act('ana', { type: 'ready', ready: true });
  for (const id of ['cris', 'ana']) assert.throws(() => choose(id, HOST), /someone is ready/);
  assert.deepEqual([session.pair, session.people[1].ready], [['ana', 'bob'], true]);
  session.act('ana', { type: 'ready', ready: false });
  choose('cris', 'ana');
  session.start();
  const { names } = session.tableFor(HOST);
  assert.equal((names.indexOf('Cris') + 2) % 4, names.indexOf('Ana'));
  assert.throws(() => choose('ana', 'bob'), /already started/);
});

test('the computer is the fourth of three, and anyone can choose it', () => {
  for (const id of [HOST, 'ana', 'bob']) {
    const session = lobby('Ana', 'Bob');
    session.act(id, { type: 'pair', with: null });
    session.start();
    const { names, seat } = session.tableFor(id);
    assert.equal(names[(seat + 2) % 4], null, id);
  }
  assert.throws(() => lobby('Ana').act('ana', { type: 'pair', with: null }), /nobody to choose/);
});

test('takes up to four people, who are always in pairs, those of before as far as they are here', () => {
  const session = lobby('Ana', 'Bob');
  session.act('ana', { type: 'pair', with: 'bob' });
  session.act('cris', { type: 'enter', name: 'Cris' });
  assert.deepEqual(session.pair, ['ana', 'bob'], 'Cris takes the place of the computer');
  assert.throws(() => session.act('dani', { type: 'enter', name: 'Dani' }), /full/);
  assert.equal(session.present.has('dani'), false);
  session.act('ana', { type: 'pair', with: 'cris' });
  session.leave('cris');
  assert.deepEqual(session.pair, [HOST, 'bob'], 'still together, and Ana is with the computer');
  session.leave('bob');
  assert.equal(session.pair, null);
  session.start();
  assert.deepEqual(session.tableFor('ana').names, ['Host', 'Ana']);
  assert.throws(() => session.act('dani', { type: 'enter', name: 'Dani' }), /already started/);
});

test('tells people of the same name apart, by a number', () => {
  const session = lobby('Guest');
  session.act('other', { type: 'enter', name: 'Guest' });
  session.act('max', { type: 'enter', name: 'Maximiliana Wxyz' });
  assert.deepEqual(named(session), ['Host', 'Guest', 'Guest 2', 'Maximiliana Wxyz']);
  // Whoever says it again keeps theirs.
  session.act('other', { type: 'enter', name: 'Guest' });
  assert.equal(named(session)[2], 'Guest 2');
  session.act(HOST, { type: 'enter', name: 'Maximiliana Wxyz' });
  assert.equal(named(session)[0], 'Maximiliana Wx 2');
});

test('counts down once all are ready, unless that changes', () => {
  const session = lobby();
  const ready = (id, is = true) => {
    session.act(id, { type: 'ready', ready: is });
    session.settle();
    return session.clock?.kind;
  };
  assert.throws(() => ready(HOST), /nobody to play with/);
  session.act('ana', { type: 'enter', name: 'Ana' });
  assert.deepEqual([ready(HOST), ready('ana')], [undefined, 'soon']);
  assert.equal(ready('ana', false), undefined);
  assert.equal(ready('ana'), 'soon');
  session.act('bob', { type: 'enter', name: 'Bob' });
  assert.equal(session.clock, null, 'they did not say so of this game');
  session.act('bob', { type: 'pair', with: HOST });
  assert.deepEqual([ready(HOST), ready('ana'), ready('bob')], [undefined, undefined, 'soon']);
  session.timeUp();
  assert.deepEqual(session.tableFor(HOST).names, ['Host', 'Ana', 'Bob', null]);
  assert.ok(session.people.every((person) => !person.ready), 'for the next, they say so again');
});

test('whoever leaves for good ends the game, and frees their place', () => {
  const session = four();
  session.act('ana', { type: 'leave' });
  assert.deepEqual([session.started, session.left, named(session)], [false, 'Ana', ['Host', 'Bob', 'Cris']]);
  assert.throws(() => session.act('ana', { type: 'ready', ready: true }), /not at the table/);
  session.act('bob', { type: 'leave' });
  assert.equal(session.left, 'Ana', 'there was no game to end');
});

test('plays deals to the end against the computer, and among people', async () => {
  const alone = lobby();
  alone.start();
  for (const [session, deals] of [[alone, 8], [pair(), 2], [trio(null), 1]]) {
    for (let deal = 1; deal <= deals; deal++) {
      assert.equal(session.deal, deal);
      await playOn(session);
      session.next();
    }
  }
});

test('sends no card between people: each sees them only in their own copy of the deal', async () => {
  const session = pair();
  const deals = everyDeal(session);
  await talk(deals);
  assert.deepEqual(session.tableFor('ana').terms, session.shared.terms);
  const hers = deals[1].view.hand.filter((card) => !card.equals(deals[1].view.trumpCard));
  const known = JSON.stringify([session.game, session.seen, session.tableFor('ana')]);
  for (const { rank, suit } of hers) assert.ok(!known.includes(JSON.stringify({ rank, suit })), 'the host does not have it');
});

test('deals again, or goes back to the lobby, from a deal that someone spoiled', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const session = four();
  session.newDeal(3, [2, 1]);
  session.act(HOST, { type: 'trump', knock: false });
  const deals = everyDeal(session);
  await talk(deals);
  assert.throws(() => session.backToLobby(), /not over/);
  assert.throws(() => session.dealAgain(), /nothing/);
  session.act(HOST, { type: 'play', card: session.seen.view.playable[0] });
  deals[1].deck.announce({ play: 30 });
  await talk(deals);
  assert.deepEqual(session.seen.problem, { kind: 'refused', seat: 1, by: 0 });
  const { id } = session.shared.terms;
  session.dealAgain();
  assert.notEqual(session.shared.terms.id, id);
  assert.deepEqual([session.dealer, session.before, session.spoiled], [3, [2, 1], false]);
  assert.throws(() => session.act('ana', { type: 'refuse', deal: id }), /not this deal/);
  session.act('ana', { type: 'refuse', deal: session.shared.terms.id });
  assert.equal(session.tableFor('bob').refusedBy, 'Ana');
  session.backToLobby();
  assert.deepEqual([session.spoiled, session.started], [false, false]);
});

test('pauses while two guests cannot reach each other', () => {
  const session = four();
  session.act('ana', { type: 'reach', ids: [HOST, 'bob', 'cris'] });
  assert.equal(session.paused, false, 'the others are yet to tell');
  session.act('bob', { type: 'reach', ids: [HOST, 'ana'] });
  assert.deepEqual(session.tableFor(HOST).apart, [['Bob', 'Cris']]);
  assert.ok(session.paused);
  session.act('bob', { type: 'reach', ids: [HOST, 'ana', 'cris'] });
  assert.equal(session.paused, false);
  session.act('cris', { type: 'reach', ids: [HOST] });
  session.leave('cris');
  assert.deepEqual([session.tableFor(HOST).apart, session.tableFor(HOST).missing], [[], ['Cris']], 'they are missing instead');
  session.backToLobby();
});

test('pauses while a person is missing, and goes on when they return', async () => {
  const session = pair();
  // The host leads.
  session.newDeal(1, [0, 0]);
  await talk(everyDeal(session));
  session.leave('ana');
  const play = () => session.act(HOST, { type: 'play', card: session.seen.view.hand[0] });
  assert.deepEqual(session.tableFor(HOST).missing, ['Ana']);
  assert.throws(play, /paused/);
  session.join('ana');
  assert.deepEqual(session.tableFor(HOST).missing, ['Ana'], 'in the room, but yet to come back to the table');
  session.act('ana', { type: 'enter', name: 'Ana' });
  play();
  assert.equal(session.game.trick.length, 1);
});

test('goes back to the lobby after a game, with the place of who left for another', async () => {
  const session = pair();
  assert.throws(() => session.backToLobby(), /not over/);
  await playOn(session);
  session.leave('ana');
  assert.equal(session.clock.kind, 'lobby');
  session.timeUp();
  session.join('bob');
  session.act('bob', { type: 'enter', name: 'Bob' });
  const { started, people, terms } = session.tableFor('bob');
  assert.deepEqual({ started, people: people.map(({ name }) => name), terms }, { started: false, people: ['Host', 'Bob'], terms: null });
  assert.equal(session.seen.view, null);
  session.start();
  assert.deepEqual(session.tableFor('bob').names, ['Host', 'Bob']);
});

test('is not paused by a person who leaves once the game is over', async () => {
  const session = pair();
  await playOn(session);
  session.leave('ana');
  assert.deepEqual(session.tableFor(HOST).missing, []);
  session.next();
  assert.deepEqual(session.tableFor(HOST).missing, ['Ana']);
});

test('lets only the player after the dealer choose the trump', () => {
  const session = four();
  assert.throws(() => session.act(HOST, { type: 'trump', knock: true }), /not yours/);
  session.newDeal(3, [0, 0]);
  session.act(HOST, { type: 'trump', knock: true });
  assert.equal(session.chooser, null);
});

test('shows the dealer and the match score while the trump is chosen', () => {
  const session = four();
  session.newDeal(0, [1, 2]);
  const { chooser, dealer, points, view } = session.seen;
  assert.deepEqual({ chooser, dealer, points, view }, { chooser: 1, dealer: 0, points: [1, 2], view: null });
});

test('refuses moves from people without a seat', () => {
  const session = pair();
  session.join('bob');
  assert.throws(() => session.act('bob', { type: 'play', card: null }), /not at the table/);
  assert.equal(session.tableFor('bob').terms, null);
});

test('leaves the game unchanged after a malformed action', () => {
  const session = pair();
  const before = JSON.stringify(session);
  for (const action of [null, {}, { type: 'play' }, { type: 'play', card: null }, { type: 'exchange' }, { type: 'next' }]) {
    assert.throws(() => session.act('ana', action));
    assert.throws(() => session.act(HOST, action));
  }
  assert.equal(JSON.stringify(session), before);
});

test('restores a saved game, with everyone but the host missing', async () => {
  const session = pair();
  const deals = everyDeal(session);
  await talk(deals);
  playIn(deals[1], { type: 'play', card: quickCard(deals[1].view) });
  await talk(deals);
  const restored = Session.fromJSON(copy(session));
  assert.deepEqual(restored.seen, session.seen);
  const { people, clock, ...rest } = restored.tableFor(HOST);
  const { people: before, clock: none, ...same } = session.tableFor(HOST);
  assert.deepEqual(rest, { ...same, missing: ['Ana'] });
  assert.deepEqual([named(restored), clock.kind, none], [['Host'], 'pause', null]);
  restored.act('ana', { type: 'enter', name: 'Ana' });
  await playOn(restored, [restored.shared, deals[1]]);
  assert.equal(restored.seen.problem, null);
});

test('restores a saved game against the computer', async () => {
  const session = lobby();
  session.start();
  const restored = Session.fromJSON(copy(session));
  assert.deepEqual([restored.tableFor(HOST), restored.seen], [session.tableFor(HOST), session.seen]);
  await playOn(restored);
});

test('refuses a game between people whose deal another version saved', () => {
  const session = pair();
  const saved = copy(session);
  for (const deal of saved.deals) for (const deck of deal.decks) delete deck.format;
  assert.throws(() => Session.fromJSON(saved), /cannot be read/);
});

test('the next deal waits for all to check the cards of the last, but the host can go back to the lobby', async () => {
  const session = four();
  const deals = everyDeal(session);
  // Cris's browser, changed, does not check them.
  deals[3].deck.finish = () => {};
  await playOn(session, deals);
  assert.deepEqual([session.seen.finished, session.paused, session.spoiled], [false, false, false]);
  assert.throws(() => session.next(), /not over/);
  session.backToLobby();
  assert.equal(session.started, false);
});

test('a false hash of the plays told to the host alone does not stop the match, nor let them deal it again', async () => {
  const session = four();
  // Within a match: its first deal, dealt again, is a new match, which the host can always start.
  session.newDeal(1, [2, 0]);
  const deals = everyDeal(session);
  await playOn(session, deals, (messages, from, to) => {
    for (const message of messages) if (from === 1 && to === 0 && 'digest' in message) message.digest = 'false';
  });
  assert.deepEqual([session.seen.problem, session.seen.finished, session.shared.agreed], [null, true, false]);
  const { terms } = session.shared;
  // A deal that counted for the guests cannot be dealt again, as a host who lost it would.
  for (const deal of deals.slice(1)) assert.equal(checkScore({ ...terms, id: 'again' }, deal), 'wrong');
  session.next();
  for (const deal of deals.slice(1)) assert.equal(checkScore(session.shared.terms, deal), 'right');
});

test('cancels a game that someone left, back to the lobby', () => {
  for (const session of [pair(), four()]) {
    assert.throws(() => session.backToLobby(), /not over/);
    session.leave('ana');
    session.backToLobby();
    assert.equal(session.started, false);
    assert.ok(!named(session).includes('Ana'));
  }
});

test('restores a saved lobby with only the host in it, under the same link', () => {
  const session = lobby('Ana', 'Bob');
  session.act(HOST, { type: 'pair', with: 'ana' });
  const restored = Session.fromJSON(copy(session));
  assert.deepEqual([named(restored), restored.id, restored.pair], [['Host'], session.id, null]);
});

test('counts the games each won in Bisca for 2, for as long as both stay', async () => {
  for (const session of [lobby(), pair()]) {
    if (!session.started) session.start();
    const expected = [0, 0];
    const play = async () => {
      assert.deepEqual(session.seen.points, expected);
      const deals = session.shared && everyDeal(session);
      await playOn(session, deals);
      const { winner } = session.game;
      if (winner !== 'draw') expected[winner]++;
      return deals;
    };
    const deals = await play();
    session.next();
    if (deals) {
      assert.equal(checkScore(session.shared.terms, deals[1]), 'right');
      assert.equal(checkScore({ ...session.shared.terms, before: [9, 0] }, deals[1]), 'wrong', 'a guest refuses a made up count');
    }
    await play();
    session.backToLobby();
    const restored = Session.fromJSON(copy(session));
    assert.deepEqual(restored.tally, session.tally);
    session.start();
    assert.deepEqual(session.seen.points, expected, 'through the lobby');
  }
});

test('forgets the games won once the other player leaves', async () => {
  const again = (session) => {
    session.act('ana', { type: 'enter', name: 'Ana' });
    session.start();
    assert.deepEqual(session.seen.points, [0, 0]);
  };
  const won = () => {
    const session = pair();
    session.newDeal(0, [2, 1]);
    return session;
  };
  const midGame = won();
  midGame.leave('ana');
  midGame.act('ana', { type: 'enter', name: 'Ana' });
  assert.deepEqual(midGame.seen.points, [2, 1], 'but not while their seat waits for them');
  midGame.leave('ana');
  midGame.backToLobby();
  again(midGame);

  const inLobby = won();
  await playOn(inLobby);
  inLobby.backToLobby();
  assert.notEqual(inLobby.tally, null);
  inLobby.leave('ana');
  again(inLobby);
});

test('keeps the count of games through one of Bisca Mineira, which does not start with it', async () => {
  const session = pair();
  session.newDeal(0, [2, 1]);
  await playOn(session);
  session.backToLobby();
  const { games } = session.tally;
  session.act('bob', { type: 'enter', name: 'Bob' });
  session.act(HOST, { type: 'pair', with: 'ana' });
  session.start();
  assert.deepEqual(session.seen.points, [0, 0]);
  session.leave('bob');
  session.backToLobby();
  session.start();
  assert.deepEqual(session.seen.points, games);
});
