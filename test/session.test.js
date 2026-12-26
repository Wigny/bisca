import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HOST, MAX_NAME_LENGTH, Session, parseState } from '../src/session.js';
import { chooseCard } from '../src/bot.js';

const lobby = (players) => {
  const session = new Session(players);
  session.act(HOST, { type: 'sit', seat: 0, name: 'Host' });
  session.join('ana');
  return session;
};

const started = (players) => {
  const session = lobby(players);
  session.act('ana', { type: 'sit', seat: 1, name: 'Ana' });
  session.start();
  return session;
};

const playOn = (session) => {
  while (!session.game?.over) {
    if (session.botTurn) session.moveBot();
    else if (session.cutter !== null) session.act(session.seats[session.cutter].id, { type: 'cut', cut: true });
    else {
      const { turn } = session.game;
      session.act(session.seats[turn].id, { type: 'play', card: chooseCard(session.game.viewFor(turn)) });
    }
  }
};

test('moves a person who sits elsewhere', () => {
  const session = lobby(4);
  session.act('ana', { type: 'sit', seat: 1, name: 'Ana' });
  session.act('ana', { type: 'sit', seat: 2, name: ' Ana B ' });
  assert.deepEqual(session.stateFor('ana').names, ['Host', null, 'Ana B', null]);
  assert.equal(session.stateFor('ana').seat, 2);
});

test('refuses a seat that is taken or does not exist, or an empty name', () => {
  const session = lobby(2);
  for (const action of [
    { type: 'sit', seat: 0, name: 'Ana' },
    { type: 'sit', seat: 2, name: 'Ana' },
    { type: 'sit', seat: 'length', name: 'Ana' },
    { type: 'sit', seat: 1, name: '  ' },
  ]) {
    assert.throws(() => session.act('ana', action));
    assert.deepEqual(session.stateFor('ana').names, ['Host', null]);
  }
});

test('shortens a long name', () => {
  const session = lobby(2);
  session.act('ana', { type: 'sit', seat: 1, name: 'x'.repeat(100) });
  assert.equal(session.seats[1].name.length, MAX_NAME_LENGTH);
});

test('frees the seat of a person who leaves before the start', () => {
  const session = lobby(2);
  session.act('ana', { type: 'sit', seat: 1, name: 'Ana' });
  session.leave('ana');
  assert.deepEqual(session.stateFor(HOST).names, ['Host', null]);
});

test('plays deals to the end with people and bots', () => {
  for (const players of [2, 4]) {
    const session = started(players);
    for (let deal = 1; deal <= 8; deal++) {
      assert.equal(session.deal, deal);
      playOn(session);
      session.next();
    }
  }
});

test('pauses while a person is missing, and goes on when they return', () => {
  const session = started(2);
  session.leave('ana');
  const card = session.game.hands[1][0];
  assert.deepEqual(session.stateFor(HOST).missing, ['Ana']);
  assert.throws(() => session.act('ana', { type: 'play', card }), /paused/);
  session.join('ana');
  session.act('ana', { type: 'play', card });
  assert.equal(session.game.trick.length, 1);
});

test('stops the bots while a person is missing', () => {
  const session = started(4);
  session.act('ana', { type: 'cut', cut: true });
  session.act('ana', { type: 'play', card: chooseCard(session.game.viewFor(1)) });
  assert.equal(session.botTurn, true);
  session.leave('ana');
  assert.equal(session.botTurn, false);
});

test('lets only the player after the dealer cut', () => {
  const session = started(4);
  assert.throws(() => session.act(HOST, { type: 'cut', cut: false }), /not yours/);
  session.act('ana', { type: 'cut', cut: false });
  assert.equal(session.game.trumpSuit, '♥');
});

test('refuses moves from people without a seat', () => {
  const session = started(2);
  session.join('bob');
  assert.throws(() => session.act('bob', { type: 'play', card: session.game.hands[1][0] }), /not at the table/);
  assert.equal(session.stateFor('bob').view, null);
});

test('leaves the game unchanged after a malformed action', () => {
  const session = started(2);
  const before = JSON.stringify(session);
  for (const action of [null, {}, { type: 'play' }, { type: 'play', card: null }, { type: 'exchange' }, { type: 'next' }]) {
    assert.throws(() => session.act('ana', action));
  }
  assert.equal(JSON.stringify(session), before);
});

test('restores a saved game, with everyone but the host missing', () => {
  for (const players of [2, 4]) {
    const session = started(players);
    if (players === 4) session.act('ana', { type: 'cut', cut: true });
    session.act('ana', { type: 'play', card: chooseCard(session.game.viewFor(1)) });
    const restored = Session.fromJSON(JSON.parse(JSON.stringify(session)));
    assert.deepEqual(restored.stateFor(HOST).missing, ['Ana']);
    restored.join('ana');
    assert.deepEqual(restored.stateFor('ana'), session.stateFor('ana'));
    playOn(restored);
  }
});

test('restores a saved lobby with only the host seated', () => {
  const session = lobby(2);
  session.act('ana', { type: 'sit', seat: 1, name: 'Ana' });
  const restored = Session.fromJSON(JSON.parse(JSON.stringify(session)));
  assert.deepEqual(restored.stateFor(HOST).names, ['Host', null]);
});

test('reads a state sent as JSON, cards included', () => {
  const session = started(4);
  session.act('ana', { type: 'cut', cut: true });
  const state = session.stateFor('ana');
  assert.deepEqual(parseState(JSON.stringify(state)), state);
});
