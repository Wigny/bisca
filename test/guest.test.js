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

test('listens to no other host', () => {
  const guest = new GuestSession('Ana', 'host-id', memory());
  guest.setConnection(outbox().connection);
  guest.receive('other', JSON.stringify(new Session('Other').tableFor('ana')));
  assert.equal(guest.table, null);
});

test('asks for its place again if the table lost it, or the host does not answer', () => {
  const guest = new GuestSession('Ana', 'host-id', memory());
  const { connection, sent } = outbox();
  guest.setConnection(connection);
  const session = new Session('Host');
  const tell = () => guest.receive('host-id', JSON.stringify(session.tableFor('ana')));
  const asked = () => sent.filter(({ type }) => type === 'enter').length;
  tell();
  guest.insist();
  assert.equal(asked(), 2);
  session.act('ana', { type: 'enter', name: 'Ana' });
  tell();
  guest.insist();
  assert.equal(asked(), 2);
  session.leave('ana');
  tell();
  assert.equal(asked(), 3);
});

test('the host tells the table again to who asks for a place they already have', () => {
  const hosting = new Hosting(new Session('Host'));
  const { connection, sent } = outbox(HOST);
  hosting.setConnection(connection);
  hosting.join('ana');
  const enter = () => hosting.receive('ana', JSON.stringify({ type: 'enter', name: 'Ana' }));
  enter();
  enter();
  assert.deepEqual(sent.map(({ you }) => you), [-1, 1, 1]);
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
  assert.deepEqual(session.tableFor(HOST).people.map(({ name }) => name), ['Host', 'Ana']);
  await host(() => session.start());
  await playDeal();
  assert.deepEqual(guest.deals[0].view.result, session.seen.view.result);
  assert.ok(guest.deals[0].agreed);
});

test('plays Bisca Mineira with the computer as the host\'s partner, its cards in the host\'s browser', async () => {
  const { session, guests, host, settle, playDeal } = table('Ana', 'Bob');
  await settle();
  await host(() => session.act('bob', { type: 'pair', with: 'ana' }));
  await host(() => session.start());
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
