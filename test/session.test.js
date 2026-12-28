import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HOST, MAX_NAME_LENGTH, Session, parseState, playAhead } from '../src/session.js';
import { quickCard } from '../src/bot.js';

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

const trio = () => {
  const session = lobby('Ana', 'Bob');
  session.start(null);
  return session;
};

const playOn = (session) => {
  while (!session.game?.over) {
    if (session.botTurn) session.moveBot();
    else if (session.chooser !== null) session.act(session.seats[session.chooser].id, { type: 'trump', knock: false });
    else {
      const { turn } = session.game;
      session.act(session.seats[turn].id, { type: 'play', card: quickCard(session.game.viewFor(turn)) });
    }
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
  assert.equal(session.game.players, 2);
});

test('seats the chosen partner across from the host, with a bot for the fourth', () => {
  for (const [partner, names] of [
    [null, ['Host', 'Ana', null, 'Bob']],
    ['ana', ['Host', 'Bob', 'Ana', null]],
    ['bob', ['Host', 'Ana', 'Bob', null]],
  ]) {
    const session = lobby('Ana', 'Bob');
    session.start(partner);
    assert.deepEqual(session.stateFor(HOST).names, names);
  }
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

test('plays deals to the end with people and bots', () => {
  for (const session of [pair(), trio()]) {
    for (let deal = 1; deal <= 8; deal++) {
      assert.equal(session.deal, deal);
      playOn(session);
      session.next();
    }
  }
});

test('pauses while a person is missing, and goes on when they return', () => {
  const session = pair();
  session.leave('ana');
  const card = session.game.hands[1][0];
  assert.deepEqual(session.stateFor(HOST).missing, ['Ana']);
  assert.throws(() => session.act('ana', { type: 'play', card }), /paused/);
  session.join('ana');
  assert.deepEqual(session.stateFor(HOST).missing, ['Ana'], 'in the room, but maybe at another table');
  session.act('ana', { type: 'enter', name: 'Ana' });
  session.act('ana', { type: 'play', card });
  assert.equal(session.game.trick.length, 1);
});

test('goes back to the lobby after a game, with whoever is there by then', () => {
  const session = pair();
  session.join('bob');
  session.act('bob', { type: 'enter', name: 'Bob' });
  assert.throws(() => session.backToLobby(), /not over/);
  playOn(session);
  session.leave('ana');
  session.backToLobby();
  const { started, people, view } = session.stateFor('bob');
  assert.deepEqual({ started, people, view }, { started: false, people: ['Host', 'Bob'], view: null });
  session.start();
  assert.deepEqual(session.stateFor('bob').names, ['Host', 'Bob']);
});

test('is not paused by a person who leaves once the game is over', () => {
  const session = pair();
  playOn(session);
  session.leave('ana');
  assert.deepEqual(session.stateFor(HOST).missing, []);
  session.next();
  assert.deepEqual(session.stateFor(HOST).missing, ['Ana']);
});

test('stops the bots while a person is missing', () => {
  const session = trio();
  session.act('ana', { type: 'trump', knock: false });
  session.act('ana', { type: 'play', card: quickCard(session.game.viewFor(1)) });
  assert.equal(session.botTurn, true);
  session.leave('ana');
  assert.equal(session.botTurn, false);
});

test('lets only the player after the dealer choose the trump', () => {
  const session = trio();
  assert.throws(() => session.act(HOST, { type: 'trump', knock: true }), /not yours/);
  session.act('ana', { type: 'trump', knock: true });
  assert.equal(session.game.trumpSuit, '♥');
});

test('shows the dealer and the match score while the trump is chosen', () => {
  const session = trio();
  session.newDeal(0, [1, 2]);
  const { chooser, dealer, points, view } = session.stateFor(HOST);
  assert.deepEqual({ chooser, dealer, points, view }, { chooser: 1, dealer: 0, points: [1, 2], view: null });
});

test('refuses moves from people without a seat', () => {
  const session = pair();
  session.join('bob');
  assert.throws(() => session.act('bob', { type: 'play', card: session.game.hands[1][0] }), /not at the table/);
  assert.equal(session.stateFor('bob').view, null);
});

test('leaves the game unchanged after a malformed action', () => {
  const session = pair();
  const before = JSON.stringify(session);
  for (const action of [null, {}, { type: 'play' }, { type: 'play', card: null }, { type: 'exchange' }, { type: 'next' }]) {
    assert.throws(() => session.act('ana', action));
  }
  assert.equal(JSON.stringify(session), before);
});

test('restores a saved game, with everyone but the host missing', () => {
  for (const [session, guests] of [[pair(), ['Ana']], [trio(), ['Ana', 'Bob']]]) {
    if (session.chooser !== null) session.act('ana', { type: 'trump', knock: false });
    session.act('ana', { type: 'play', card: quickCard(session.game.viewFor(1)) });
    const restored = Session.fromJSON(JSON.parse(JSON.stringify(session)));
    assert.deepEqual(restored.stateFor(HOST).missing, guests);
    guests.forEach((name) => restored.act(name.toLowerCase(), { type: 'enter', name }));
    assert.deepEqual(restored.stateFor('ana').view, session.stateFor('ana').view);
    playOn(restored);
  }
});

test('goes on with a bot for whoever is missing, until they are back', () => {
  const session = lobby('Ana');
  session.start();
  session.leave('ana');
  assert.equal(session.botTurn, false);
  session.goOn();
  assert.deepEqual(session.missing, []);
  assert.equal(session.stateFor(HOST).names[1], null);
  while (!session.botTurn) session.act(HOST, { type: 'play', card: session.stateFor(HOST).view.playable[0] });
  session.moveBot();

  const restored = Session.fromJSON(JSON.parse(JSON.stringify(session)));
  for (const table of [session, restored]) {
    assert.deepEqual(table.missing, []);
    table.act('ana', { type: 'enter', name: 'Ana' });
    assert.equal(table.stateFor(HOST).names[1], 'Ana');
    assert.notEqual(table.stateFor('ana').view, null);
    table.leave('ana');
    assert.deepEqual(table.missing.map(({ name }) => name), ['Ana'], 'gone again, the game waits again');
  }
});

test('in Bisca Mineira, a bot also chooses the trump for whoever is missing', () => {
  const session = lobby('Ana', 'Bob', 'Cris');
  session.start('bob');
  const { id } = session.seats[session.chooser];
  session.leave(id);
  session.goOn();
  assert.equal(session.chooser, null);
  assert.notEqual(session.game, null);
});

test('restores a saved lobby with only the host in it', () => {
  const restored = Session.fromJSON(JSON.parse(JSON.stringify(lobby('Ana'))));
  assert.deepEqual(restored.stateFor(HOST).people, ['Host']);
});

test('plays a card ahead of the host just as the host then does', () => {
  for (const session of [pair(), trio()]) {
    if (session.chooser !== null) session.act('ana', { type: 'trump', knock: false });
    while (!session.game.over) {
      const { turn } = session.game;
      const person = session.seats[turn];
      if (person === null) {
        session.moveBot();
        continue;
      }
      const before = session.stateFor(person.id);
      const card = quickCard(before.view);
      const ahead = playAhead(before, card).view;
      session.act(person.id, { type: 'play', card });
      const { view } = session.stateFor(person.id);
      for (const key of ['version', 'trick', 'lastTrick', 'played', 'wonCounts', 'turn']) assert.deepEqual(ahead[key], view[key], key);
      assert.deepEqual(ahead.hand, view.hand.slice(0, ahead.hand.length));
      assert.deepEqual(ahead.playable, []);
      assert.equal(playAhead(session.stateFor(person.id), card), null);
    }
  }
});

test('plays no card ahead while the game is paused', () => {
  const session = pair();
  session.leave(HOST);
  assert.equal(playAhead(session.stateFor('ana'), session.game.hands[1][0]), null);
});

test('reads a state sent as JSON, cards included', () => {
  const session = trio();
  session.act('ana', { type: 'trump', knock: false });
  const state = session.stateFor('ana');
  assert.deepEqual(parseState(JSON.stringify(state)), state);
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
