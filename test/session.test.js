import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HOST, MAX_NAME_LENGTH, Session, playIn, seenIn } from '../src/session.js';
import { quickCard } from '../src/bot.js';
import { SharedDeal } from '../src/deal.js';
import { Game } from '../src/rules.js';
import { copy, talk } from './dealing.js';

const lobby = (...guests) => {
  const session = new Session('Host');
  for (const name of guests) {
    session.join(name.toLowerCase());
    session.act(name.toLowerCase(), { type: 'enter', name });
  }
  return session;
};

const pair = () => {
  const session = lobby('Ana');
  session.start();
  return session;
};

const four = () => {
  const session = lobby('Ana', 'Bob', 'Cris');
  session.start('bob');
  return session;
};

/** The deal as each of the people has it, the host first. */
const dealsOf = ({ shared }) => {
  const { terms } = shared;
  return [shared, ...terms.ids.slice(1).map((_, i) => new SharedDeal(copy(terms), i + 1, () => {}))];
};

/** Plays to the end, whether among people or against the computer. */
const playOn = async (session, deals = session.shared && dealsOf(session)) => {
  if (deals) await talk(deals);
  while (!session.game?.over) {
    if (deals) {
      const deal = deals[session.chooser ?? session.game.turn];
      const action = session.chooser === null ? { type: 'play', card: quickCard(deal.view) } : { type: 'trump', knock: true };
      if (deal === session.shared) session.act(HOST, action);
      else playIn(deal, action);
      await talk(deals);
    } else if (session.botTurn) session.moveBot();
    else session.act(HOST, { type: 'play', card: quickCard(session.stateFor(HOST).view) });
  }
};

test('lists people as they arrive, once each', () => {
  const session = lobby('Ana', 'Bob');
  session.act('ana', { type: 'enter', name: 'Ana' });
  assert.deepEqual(session.stateFor('ana').people, ['Host', 'Ana', 'Bob']);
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
  assert.deepEqual(session.stateFor(HOST).people, ['Host', 'Bob']);
});

test('starts Bisca for 2 against a bot with one person', () => {
  const session = lobby();
  session.start();
  assert.deepEqual(session.stateFor(HOST).names, ['Host', null]);
  assert.equal(session.game.players, 2);
});

test('starts Bisca for 2 with two people', () => {
  const session = pair();
  assert.deepEqual(session.stateFor('ana').names, ['Host', 'Ana']);
  assert.equal(session.shared.players, 2);
});

test('with three people, two play and the third waits for a fourth', () => {
  const session = lobby('Ana', 'Bob');
  session.start();
  assert.deepEqual(session.stateFor(HOST).names, ['Host', 'Ana']);
  assert.equal(session.stateFor('bob').seat, null);
});

test('seats the chosen partner across from the host with four people', () => {
  const session = lobby('Ana', 'Bob', 'Cris');
  session.start('bob');
  assert.deepEqual(session.stateFor(HOST).names, ['Host', 'Ana', 'Bob', 'Cris']);
});

test('refuses to start with a partner who is not there, or with none for four people', () => {
  const session = lobby('Ana', 'Bob', 'Cris');
  assert.throws(() => session.start('dani'), /partner/);
  assert.throws(() => session.start(), /partner/);
  assert.equal(session.started, false);
});

test('starts with the first four people, leaving out whoever came later', () => {
  const session = lobby('Ana', 'Bob', 'Cris', 'Dani');
  session.start('cris');
  assert.deepEqual(session.stateFor(HOST).names, ['Host', 'Ana', 'Cris', 'Bob']);
  assert.equal(session.stateFor('dani').seat, null);
});

test('plays deals to the end against the computer, and among people', async () => {
  const alone = lobby();
  alone.start();
  for (const [session, deals] of [[alone, 8], [pair(), 2], [four(), 1]]) {
    for (let deal = 1; deal <= deals; deal++) {
      assert.equal(session.deal, deal);
      await playOn(session);
      session.next();
    }
  }
});

test('sends no card between people: each sees them only in their own copy of the deal', async () => {
  const session = pair();
  const deals = dealsOf(session);
  await talk(deals);
  const { view, terms } = session.stateFor('ana');
  assert.deepEqual([view, terms], [null, session.shared.terms]);
  assert.deepEqual(seenIn(session.shared).view, session.stateFor(HOST).view);
  const hers = deals[1].view.hand.filter((card) => !card.equals(deals[1].view.trumpCard));
  const known = JSON.stringify([session.game, session.stateFor(HOST), session.stateFor('ana')]);
  for (const { rank, suit } of hers) assert.ok(!known.includes(JSON.stringify({ rank, suit })), 'the host does not have it');
});

test('goes back to the lobby from a deal that someone spoiled', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const session = pair();
  const deals = dealsOf(session);
  await talk(deals);
  assert.throws(() => session.backToLobby(), /not over/);
  deals[1].deck.announce({ play: 30 });
  await talk(deals);
  assert.equal(session.stateFor(HOST).spoiled, true);
  session.backToLobby();
  assert.equal(session.stateFor(HOST).spoiled, false);
});

test('pauses while a person is missing, and goes on when they return', async () => {
  const session = pair();
  // The host leads.
  session.newDeal(1, [0, 0]);
  await talk(dealsOf(session));
  session.leave('ana');
  const play = () => session.act(HOST, { type: 'play', card: session.stateFor(HOST).view.hand[0] });
  assert.deepEqual(session.stateFor(HOST).missing, ['Ana']);
  assert.throws(play, /paused/);
  session.join('ana');
  assert.deepEqual(session.stateFor(HOST).missing, ['Ana'], 'in the room, but maybe at another table');
  session.act('ana', { type: 'enter', name: 'Ana' });
  play();
  assert.equal(session.game.trick.length, 1);
});

test('goes back to the lobby after a game, with whoever is there by then', async () => {
  const session = pair();
  session.join('bob');
  session.act('bob', { type: 'enter', name: 'Bob' });
  assert.throws(() => session.backToLobby(), /not over/);
  await playOn(session);
  session.leave('ana');
  session.backToLobby();
  const { started, people, view } = session.stateFor('bob');
  assert.deepEqual({ started, people, view }, { started: false, people: ['Host', 'Bob'], view: null });
  session.start();
  assert.deepEqual(session.stateFor('bob').names, ['Host', 'Bob']);
});

test('is not paused by a person who leaves once the game is over', async () => {
  const session = pair();
  await playOn(session);
  session.leave('ana');
  assert.deepEqual(session.stateFor(HOST).missing, []);
  session.next();
  assert.deepEqual(session.stateFor(HOST).missing, ['Ana']);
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
  const { chooser, dealer, points, view } = session.stateFor(HOST);
  assert.deepEqual({ chooser, dealer, points, view }, { chooser: 1, dealer: 0, points: [1, 2], view: null });
});

test('refuses moves from people without a seat', () => {
  const session = pair();
  session.join('bob');
  assert.throws(() => session.act('bob', { type: 'play', card: null }), /not at the table/);
  const { view, terms } = session.stateFor('bob');
  assert.deepEqual([view, terms], [null, null]);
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
  const deals = dealsOf(session);
  await talk(deals);
  playIn(deals[1], { type: 'play', card: quickCard(deals[1].view) });
  await talk(deals);
  const restored = Session.fromJSON(copy(session));
  await restored.shared.idle();
  assert.deepEqual(restored.stateFor(HOST), { ...session.stateFor(HOST), people: ['Host'], missing: ['Ana'] });
  restored.act('ana', { type: 'enter', name: 'Ana' });
  await playOn(restored, [restored.shared, deals[1]]);
  assert.equal(restored.stateFor(HOST).spoiled, false);
});

test('restores a saved game against the computer', async () => {
  const session = lobby();
  session.start();
  const restored = Session.fromJSON(copy(session));
  assert.deepEqual(restored.stateFor(HOST), session.stateFor(HOST));
  await playOn(restored);
});

test('deals again a game between people saved by an earlier version, with all hands in it', () => {
  const { shared, ...old } = copy(pair());
  const restored = Session.fromJSON({ ...old, game: copy(new Game(2, 0)) });
  assert.notEqual(restored.shared, null);
  assert.equal(restored.own, null);
  assert.deepEqual(restored.stateFor(HOST).missing, ['Ana']);
});

test('cancels a game that someone left, back to the lobby', () => {
  for (const session of [pair(), four()]) {
    assert.throws(() => session.backToLobby(), /not over/);
    session.leave('ana');
    session.backToLobby();
    assert.equal(session.started, false);
    assert.ok(!session.stateFor(HOST).people.includes('Ana'));
  }
});

test('restores a saved lobby with only the host in it', () => {
  const restored = Session.fromJSON(JSON.parse(JSON.stringify(lobby('Ana'))));
  assert.deepEqual(restored.stateFor(HOST).people, ['Host']);
});

test('of two hosts in a room, one gives way: never the one with company or a game', () => {
  const host = lobby();
  const heir = new Session('Heir', true);
  const crowded = new Session('Heir', true);
  crowded.enter('ana', 'Ana');
  const playing = lobby();
  playing.start();
  const yields = (a, b, bFirst) => a.yieldsTo(b.stateFor(HOST), bFirst);
  for (const first of [true, false]) {
    assert.equal(yields(heir, host, first), true);
    assert.equal(yields(host, heir, !first), false);
    assert.equal(yields(host, crowded, first), true);
    assert.equal(yields(crowded, host, !first), false);
    assert.equal(yields(crowded, playing, first), false);
    assert.equal(yields(heir, playing, first), true);
    assert.equal(yields(playing, heir, !first), false);
    assert.notEqual(yields(heir, new Session('Other', true), first), yields(new Session('Other', true), heir, !first));
  }
  host.ended = true;
  assert.equal(yields(heir, host, true), false);
});
