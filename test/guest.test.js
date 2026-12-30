import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quickCard } from '../src/game/bot.js';
import { SharedDeal } from '../src/online/deal.js';
import { GuestSession } from '../src/online/guest.js';
import { Hosting } from '../src/online/host.js';
import { HOST, Session } from '../src/online/session.js';

/** Keeps a guest's deals in memory, as their browser would. */
const memory = () => {
  let kept = null;
  return {
    save: (deals) => (kept = JSON.stringify(deals)),
    load: (onChange) => kept && SharedDeal.allFromJSON(JSON.parse(kept), onChange),
    forget: () => (kept = null),
  };
};

/** What a guest sends, as it would go over the network. */
const outbox = (id = 'ana') => {
  const sent = [];
  return { connection: { id, send: (to, text) => sent.push({ to, ...JSON.parse(text) }), close: () => {} }, sent };
};

/** A host and their guests, joined over a network that carries text between them. */
const table = (...names) => {
  const session = new Session('Host');
  const hosting = new Hosting(session);
  const guests = new Map(names.map((name) => [name.toLowerCase(), new GuestSession(name, HOST, memory())]));
  /** @type {{ to: string, from: string, text: string }[]} */
  const queue = [];
  const network = (from) => ({ id: from, send: (to, text) => queue.push({ to, from, text }), close: () => {} });
  hosting.setConnection(network(HOST));
  for (const [id, guest] of guests) {
    guest.setConnection(network(id));
    hosting.join(id);
  }
  for (const [id, guest] of guests) for (const other of [HOST, ...guests.keys()]) if (other !== id) guest.join(other);
  /** Delivers all there is, until nobody has more to say. */
  const settle = async () => {
    for (let i = 0; i < 5000; i++) {
      await Promise.all([...session.deals, ...[...guests.values()].flatMap((guest) => guest.deals)].map((deal) => deal.idle()));
      const message = queue.shift();
      if (!message) return;
      const to = message.to === HOST ? hosting : guests.get(message.to);
      to.receive(message.from, message.text);
    }
    assert.fail('they never stop talking');
  };
  /** @param {() => void} change Of the host's session. */
  const host = async (change) => {
    hosting.update(change);
    await settle();
  };
  /** Plays the deal to the end, each with their own copy, the bots too. */
  const playDeal = async () => {
    while (!session.seen.finished) {
      const bot = [...guests.values()].find((guest) => guest.botDeal);
      if (session.botTurn) await host(() => session.moveBot());
      else if (bot) {
        bot.moveBot();
        await settle();
      } else await move();
    }
  };
  /** Whoever has the turn, or is to choose the trump, does so. */
  const move = async () => {
    const { view, chooser } = session.seen;
    const seat = chooser ?? view?.turn;
    assert.notEqual(seat, undefined, 'nobody can move');
    const action = chooser !== null ? { type: 'trump', knock: false } : null;
    if (session.seatOf(HOST) === seat) await host(() => session.act(HOST, action ?? { type: 'play', card: quickCard(view) }));
    else {
      const guest = guests.get(session.seats[seat].id);
      guest.act(action ?? { type: 'play', card: quickCard(guest.deals[0].view) });
      await settle();
    }
  };
  return { session, guests, guest: guests.values().next().value, host, settle, playDeal };
};

test('follows whoever took over the room, but not while its host is here, nor once their game started', () => {
  const lobby = (name) => JSON.stringify(new Session(name).tableFor('ana'));
  const guest = new GuestSession('Ana', 'host-id', memory());
  const { connection } = outbox();
  guest.setConnection(connection);
  guest.receive('heir', lobby('Heir'));
  assert.equal(guest.host, 'heir', 'its host was not there');
  guest.receive('host-id', lobby('Host'));
  assert.equal(guest.host, 'heir', 'while the heir is here');
  guest.leave('heir');
  const ended = new Session('Gone');
  ended.ended = true;
  guest.receive('gone', JSON.stringify(ended.tableFor('ana')));
  assert.equal(guest.host, 'heir', 'not one who quit');
  guest.receive('host-id', lobby('Host'));
  assert.equal(guest.host, 'host-id', 'once the heir is gone');
  const playing = new Session('Host');
  playing.join('ana');
  playing.act('ana', { type: 'enter', name: 'Ana' });
  playing.start();
  guest.receive('host-id', JSON.stringify(playing.tableFor('ana')));
  guest.leave('host-id');
  guest.receive('heir', lobby('Heir'));
  assert.equal(guest.host, 'host-id', 'a game under way waits for its own host');
});

test('a host gives way to another in the room as its Session says, once it knows its own id', () => {
  const hosting = new Hosting(new Session('Heir', true));
  const joined = [];
  hosting.onYield = (id) => joined.push(id);
  const first = JSON.stringify(new Session('Host').tableFor(HOST));
  hosting.receive('b-host', first);
  assert.deepEqual(joined, []);
  hosting.setConnection({ id: 'a-heir', send: () => {}, close: () => {} });
  assert.deepEqual(joined, ['b-host']);
});

test('tells the host who they are once its table comes, and again each time it comes back', () => {
  const guest = new GuestSession('Ana', 'host-id', memory());
  const { connection, sent } = outbox();
  guest.setConnection(connection);
  guest.join('host-id');
  guest.join('bob');
  assert.deepEqual(sent, [], 'nothing before the host is known to be there');
  const lobby = JSON.stringify(new Session('Host').tableFor('ana'));
  guest.receive('host-id', lobby);
  guest.receive('host-id', lobby);
  assert.deepEqual(sent, [
    { to: 'host-id', type: 'enter', name: 'Ana' },
    { to: 'host-id', type: 'reach', ids: ['host-id', 'bob'] },
  ]);
  guest.leave('bob');
  assert.deepEqual(sent.at(-1), { to: 'host-id', type: 'reach', ids: ['host-id'] });
  guest.leave('host-id');
  assert.equal(guest.hostHere, false);
  guest.join('host-id');
  guest.receive('host-id', lobby);
  assert.deepEqual(sent.slice(-2), [
    { to: 'host-id', type: 'enter', name: 'Ana' },
    { to: 'host-id', type: 'reach', ids: ['host-id'] },
  ]);
});

test('plays a whole deal with the host, over text alone', async () => {
  const { session, guest, host, settle, playDeal } = table('Ana');
  await settle();
  assert.deepEqual(session.tableFor(HOST).people, ['Host', 'Ana']);
  await host(() => session.start());
  await playDeal();
  assert.deepEqual(guest.deals[0].view.result, session.seen.view.result);
  assert.ok(guest.deals[0].agreed);
});

test('plays Bisca Mineira with the computer as the host\'s partner, its cards in the host\'s browser', async () => {
  const { session, guests, host, settle, playDeal } = table('Ana', 'Bob');
  await settle();
  await host(() => session.start(null));
  assert.deepEqual(session.deals.map(({ seat }) => seat), [0, 2]);
  await playDeal();
  for (const guest of guests.values()) assert.deepEqual(guest.deals[0].view.match, session.seen.view.match);
});

test('refuses a deal whose score does not follow from the last, and tells the host', async () => {
  const { session, guest, host, settle } = table('Ana');
  await settle();
  await host(() => session.start());
  // As a host who changed their page could.
  await host(() => session.newDeal(session.afterDealer, [3, 0]));
  assert.equal(guest.refused, session.shared?.terms.id);
  assert.deepEqual(guest.deals, []);
  assert.equal(session.refusedBy, 'Ana');
});

test('tells that a game starts to who waited for it and plays, but not to who comes to one under way', async () => {
  const { session, guests, host, settle } = table('Ana', 'Bob', 'Cris', 'Dani');
  const told = [];
  for (const [id, guest] of guests) guest.onStart = ({ people }) => told.push(`${id}: ${people[0]}`);
  await settle();
  assert.deepEqual(told, []);
  await host(() => session.start('ana'));
  // Of five people, the last is left out.
  assert.deepEqual(told.sort(), ['ana: Host', 'bob: Host', 'cris: Host']);

  const late = new GuestSession('Ana', HOST, memory());
  late.onStart = () => assert.fail('it had started');
  late.setConnection(outbox('ana').connection);
  for (let i = 0; i < 2; i++) late.receive(HOST, JSON.stringify({ ...session.tableFor('ana'), terms: null }));
});

test('tells that a game ended to who waited without a seat, not to who played it', async () => {
  const { session, guests, host, settle } = table('Ana', 'Bob', 'Cris', 'Dani');
  const told = [];
  for (const [id, guest] of guests) guest.onEnd = () => told.push(id);
  await settle();
  await host(() => session.start('ana'));
  assert.deepEqual(told, []);
  // Someone leaves, so the host can cancel it.
  await host(() => session.leave('ana'));
  await host(() => session.backToLobby());
  assert.deepEqual(told, ['dani']);
});
