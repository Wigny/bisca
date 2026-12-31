// People who open tables, come to them and leave them, each a Member, over a network that carries
// text between them. The browsers, and the network itself, are tested in online.test.js.
import { after, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { quickCard } from '../src/game/bot.js';
import { SharedDeal } from '../src/online/deal.js';
import { Member } from '../src/online/member.js';
import { Session } from '../src/online/session.js';

after(() => mock.timers.reset());

/** What a browser keeps, as text. */
const memory = () => {
  const kept = { game: null, playing: null, deals: null };
  return {
    kept,
    store: {
      game: () => kept.game && Session.fromJSON(JSON.parse(kept.game)),
      saveGame: (session) => (kept.game = JSON.stringify(session)),
      forgetGame: () => (kept.game = null),
      playing: () => kept.playing,
      savePlaying: (place) => (kept.playing = place),
      forgetPlaying: () => (kept.playing = null),
      deals: {
        save: (deals) => (kept.deals = JSON.stringify(deals)),
        load: (onChange) => kept.deals && SharedDeal.allFromJSON(JSON.parse(kept.deals), onChange),
        forget: () => (kept.deals = null),
      },
    },
  };
};

const room = () => {
  mock.timers.reset();
  mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  /** @type {Map<string, Member>} */
  const members = new Map();
  const memories = new Map();
  /** @type {{ from: string, to: string, text: string }[]} */
  const queue = [];
  const others = (id) => [...members].filter(([other]) => other !== id);

  /** Delivers all there is, until nobody has more to say. */
  const settle = async () => {
    for (let i = 0; i < 20_000; i++) {
      const deals = [...members.values()].flatMap(({ role }) => (role ? ('session' in role ? role.session.deals : role.deals) : []));
      await Promise.all(deals.map((deal) => deal.idle()));
      const message = queue.shift();
      if (!message) return;
      const to = members.get(message.to);
      if (!to?.people.has(message.from)) continue;
      to.receive(message.from, message.text);
    }
    assert.fail('they never stop talking');
  };
  /** @param {string} name Also their id, in small letters. */
  const come = async (name) => {
    const id = name.toLowerCase();
    if (!memories.has(id)) memories.set(id, memory());
    const member = new Member(name, memories.get(id).store);
    members.set(id, member);
    for (const [other, each] of others(id)) {
      member.join(other);
      each.join(id);
    }
    const send = (to, text) => queue.push({ from: id, to, text });
    member.setConnection({ id, send, say: () => {}, talk: () => {}, setCompany: () => {}, close: () => {} });
    await settle();
    return member;
  };
  /** The page closes, without a word, as when it reloads or the connection is lost. */
  const vanish = async (name) => {
    const id = name.toLowerCase();
    members.get(id).close();
    members.delete(id);
    for (const [, each] of others(id)) each.leave(id);
    await settle();
  };
  /** The first of them opens a table, and the others come to it, one after the other. With more than two, the first two are a pair. */
  const sit = async (host, ...guests) => {
    get(host).open();
    await settle();
    for (const name of guests) {
      get(name).visit(get(host).at);
      await settle();
    }
    if (guests.length > 1) await act(host, { type: 'pair', with: guests[0].toLowerCase() });
  };
  /** The same, for people who are yet to open the page. */
  const table = async (...names) => {
    for (const name of names) await come(name);
    await sit(...names);
  };
  const quit = async (name) => {
    get(name).leaveTable();
    await settle();
  };
  const act = async (name, action) => {
    members.get(name.toLowerCase()).act(action);
    await settle();
  };
  const ready = async (...names) => {
    for (const name of names) await act(name, { type: 'ready', ready: true });
    if ([...members.values()].some(({ clock }) => clock?.kind === 'soon')) await wait(3);
  };
  const wait = async (seconds) => {
    for (let i = 0; i < seconds * 2; i++) {
      mock.timers.tick(500);
      await settle();
    }
  };
  const get = (name) => members.get(name.toLowerCase());
  /** What all at a table see of who is there. */
  const people = (...names) => {
    const seen = names.map((name) => get(name).state?.people.map((person) => person.name).sort().join());
    assert.equal(new Set(seen).size, 1, seen.join(' / '));
    return seen[0];
  };
  const playDeal = async () => {
    for (let i = 0; i < 200; i++) {
      const all = [...members.values()];
      const bot = all.find((member) => member.botTurn);
      if (bot) {
        bot.moveBot();
        await settle();
        continue;
      }
      const chooser = all.find(({ state }) => state && state.seat !== null && state.chooser === state.seat);
      const player = all.find(({ state }) => state?.view && !state.view.result && state.view.turn === state.seat && state.view.playable.length > 0);
      if (!chooser && !player) return;
      if (chooser) chooser.act({ type: 'trump', knock: false });
      else player.act({ type: 'play', card: quickCard(player.state.view) });
      await settle();
    }
  };
  return { members, memories, come, vanish, quit, act, ready, wait, get, people, sit, table, playDeal, settle };
};

const started = (member) => member.state?.started === true && member.state.seat !== null;

test('tables are listed for all, whoever came first, until whoever opened them leaves', async () => {
  const { come, sit, quit, vanish, get } = room();
  const listed = (name) => [...get(name).tables].map(([host, { people }]) => `${host} ${people.length}`).sort().join();
  await come('Ana');
  await sit('Ana');
  await come('Bob');
  assert.equal(listed('Bob'), 'ana 1');
  await come('Cris');
  await come('Dani');
  await sit('Cris', 'Dani');
  assert.equal(listed('Bob'), 'ana 1,cris 2');
  await quit('Dani');
  assert.deepEqual([get('Dani').role, get('Dani').at, get('Dani').notice], [null, null, null]);
  await quit('Cris');
  assert.equal(listed('Dani'), 'ana 1');
  await vanish('Ana');
  assert.equal(listed('Dani'), '');
});

test('the link of a table leads to it, now or once it is there, and away from another', async () => {
  const { come, sit, vanish, get, people, settle } = room();
  await come('Ana');
  await sit('Ana');
  const link = get('Ana').at;
  await vanish('Ana');
  await come('Bob');
  await come('Cris');
  await sit('Cris', 'Bob');
  get('Bob').visit(link);
  await settle();
  assert.equal(people('Cris'), 'Cris');
  assert.deepEqual([get('Bob').role, get('Bob').at], [null, link], 'it is not there');
  await come('Ana');
  assert.equal(people('Ana', 'Bob'), 'Ana,Bob');
  get('Cris').visit('table-00000000');
  await settle();
  assert.equal(get('Ana').tables.size, 0);
  get('Cris').leaveTable();
  assert.deepEqual([get('Cris').at, get('Cris').notice], [null, null]);
});

test('several tables play at the same time, each on its own', async () => {
  const { come, sit, ready, get, people, playDeal } = room();
  for (const name of ['Ana', 'Bob', 'Cris', 'Dani']) await come(name);
  await sit('Ana', 'Bob');
  await sit('Cris', 'Dani');
  assert.deepEqual([people('Ana', 'Bob'), people('Cris', 'Dani')], ['Ana,Bob', 'Cris,Dani']);
  assert.deepEqual([get('Ana').company, get('Dani').company], [['bob'], ['cris']], 'whom each talks to');
  assert.deepEqual(['ana', 'bob', 'cris'].map((id) => get('Bob').nameOf(id)), ['Ana', null, null], 'who writes to them there');
  assert.equal(get('Ana').nameOf('bob'), 'Bob');
  await ready('Ana', 'Bob', 'Cris', 'Dani');
  await playDeal();
  for (const name of ['Ana', 'Bob', 'Cris', 'Dani']) assert.deepEqual([get(name).state.finished, get(name).state.view.players], [true, 2]);
});

test('whoever comes too late to a table is told why, and stays where the tables are', async () => {
  const { come, sit, get, settle, ready } = room();
  for (const name of ['Ana', 'Bob', 'Cris', 'Dani', 'Eva']) await come(name);
  await sit('Ana', 'Bob', 'Cris');
  get('Dani').visit(get('Ana').at);
  get('Eva').visit(get('Ana').at);
  await settle();
  assert.deepEqual(get('Ana').company, ['bob', 'cris', 'dani']);
  assert.deepEqual([get('Eva').at, get('Eva').notice], [null, { kind: 'full', name: 'Ana' }]);
  await get('Ana').act({ type: 'pair', with: 'bob' });
  await ready('Ana', 'Bob', 'Cris', 'Dani');
  get('Eva').visit(get('Ana').at);
  await settle();
  assert.deepEqual([get('Eva').at, get('Eva').notice], [null, { kind: 'playing', name: 'Ana' }]);
});

test('a game starts 3 seconds after all are ready, and not before', async () => {
  const { table, act, wait, get } = room();
  await table('Ana', 'Bob');
  await act('Ana', { type: 'ready', ready: true });
  await wait(10);
  assert.equal(get('Bob').state.started, false);
  await act('Bob', { type: 'ready', ready: true });
  assert.equal(get('Bob').clock.kind, 'soon');
  await wait(2);
  assert.equal(get('Bob').state.started, false);
  await wait(2);
  for (const name of ['Ana', 'Bob']) assert.deepEqual([started(get(name)), get(name).state.view.players], [true, 2]);
});

test('with three, the computer is the fourth, and any of them can be its partner', async () => {
  for (const alone of ['Ana', 'Bob', 'Cris']) {
    const { table, ready, act, get, playDeal } = room();
    await table('Ana', 'Bob', 'Cris');
    await act(alone, { type: 'pair', with: null });
    await ready('Ana', 'Bob', 'Cris');
    const { names } = get('Ana').state;
    assert.equal(names[(names.indexOf(null) + 2) % 4], alone);
    await playDeal();
    for (const name of ['Ana', 'Bob', 'Cris']) assert.ok(get(name).state.finished, `${name}, with ${alone} for the computer`);
  }
});

test('after a deal, both say that they go on, or either takes both back to the table', async () => {
  const { table, ready, act, get, playDeal, people } = room();
  await table('Ana', 'Bob');
  await ready('Ana', 'Bob');
  await playDeal();
  await ready('Bob');
  assert.equal(get('Bob').state.deal, 1);
  await ready('Ana');
  assert.equal(get('Bob').state.deal, 2);
  await playDeal();
  await act('Bob', { type: 'lobby' });
  assert.equal(get('Ana').state.started, false);
  assert.equal(people('Ana', 'Bob'), 'Ana,Bob');
});

test('the next deal of a match does not wait for whoever does not say so', async () => {
  const { table, ready, wait, get, playDeal } = room();
  await table('Ana', 'Bob', 'Cris', 'Dani');
  await ready('Ana', 'Bob', 'Cris', 'Dani');
  await playDeal();
  if (get('Ana').state.view.match.winner !== null) return;
  await wait(20);
  assert.equal(get('Ana').state.deal, 1, 'but someone has to');
  await ready('Dani');
  await wait(11);
  assert.equal(get('Ana').state.deal, 2);
});

test('who vanishes has their game back within a minute, host or guest', async () => {
  for (const name of ['Ana', 'Bob']) {
    const { table, come, ready, vanish, wait, get, playDeal } = room();
    await table('Ana', 'Bob');
    await ready('Ana', 'Bob');
    const other = name === 'Ana' ? 'Bob' : 'Ana';
    const { hand } = get(name).state.view;
    await vanish(name);
    assert.equal(get(other).clock.kind, 'pause');
    await wait(50);
    await come(name);
    assert.deepEqual(get(name).state.view.hand, hand, name);
    assert.equal(get(other).clock, null);
    await playDeal();
    assert.ok(get('Ana').state.finished && get('Bob').state.finished);
  }
});

test('who reloads before the game is back at the table, host or guest', async () => {
  for (const name of ['Ana', 'Bob']) {
    const { table, come, vanish, wait, people } = room();
    await table('Ana', 'Bob', 'Cris');
    await vanish(name);
    await wait(5);
    await come(name);
    assert.equal(people('Ana', 'Bob', 'Cris'), 'Ana,Bob,Cris', name);
  }
});

test('after a minute, the game ends for those left, who are told who left', async () => {
  const { table, ready, vanish, wait, get, people } = room();
  await table('Ana', 'Bob', 'Cris', 'Dani');
  await ready('Ana', 'Bob', 'Cris', 'Dani');
  await vanish('Cris');
  await wait(70);
  for (const name of ['Ana', 'Bob', 'Dani']) assert.deepEqual([get(name).state.started, get(name).state.left], [false, 'Cris']);
  assert.equal(people('Ana', 'Bob', 'Dani'), 'Ana,Bob,Dani');
});

test('without its host, a table closes: after a minute in a game, and before that without one', async () => {
  for (const [playing, still, over] of [[true, 50, 15], [false, 5, 10]]) {
    const { table, ready, vanish, wait, get, memories } = room();
    await table('Ana', 'Bob');
    if (playing) await ready('Ana', 'Bob');
    await vanish('Ana');
    await wait(still);
    assert.notEqual(get('Bob').role, null);
    await wait(over);
    assert.deepEqual([get('Bob').role, get('Bob').notice], [null, { kind: 'closed', name: 'Ana' }]);
    assert.deepEqual(memories.get('bob').kept, { game: null, playing: null, deals: null });
  }
});

test('whoever quits ends the game at once, and the table too if it is theirs', async () => {
  for (const name of ['Ana', 'Bob']) {
    const { table, ready, quit, people, get, memories } = room();
    await table('Ana', 'Bob', 'Cris', 'Dani');
    await ready('Ana', 'Bob', 'Cris', 'Dani');
    await quit(name);
    assert.deepEqual([get(name).role, get(name).notice], [null, null]);
    assert.deepEqual(memories.get(name.toLowerCase()).kept, { game: null, playing: null, deals: null });
    if (name === 'Bob') {
      assert.equal(people('Ana', 'Cris', 'Dani'), 'Ana,Cris,Dani');
      for (const each of ['Ana', 'Cris', 'Dani']) assert.deepEqual([get(each).state.started, get(each).state.left], [false, name]);
    } else for (const each of ['Bob', 'Cris', 'Dani']) assert.deepEqual([get(each).role, get(each).notice.kind], [null, 'closed']);
  }
});

test('whoever does not want to wait for the other, host or guest, can leave', async () => {
  for (const [gone, left] of [['Ana', 'Bob'], ['Bob', 'Ana']]) {
    const { table, come, ready, vanish, quit, sit, get } = room();
    await table('Ana', 'Bob');
    await ready('Ana', 'Bob');
    await vanish(gone);
    await vanish(left);
    // Back from a reload, to nobody.
    await come(left);
    assert.equal(get(left).clock.kind, 'pause');
    await quit(left);
    await sit(left);
    assert.deepEqual([get(left).state.started, get(left).state.people.length], [false, 1]);
  }
});

test('takes nothing from who does not host its table, nor what is no table', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const { table, come, get } = room();
  await table('Ana', 'Bob');
  await come('Cris');
  for (const type of ['closed', 'full']) get('Bob').receive('cris', JSON.stringify({ type }));
  assert.notEqual(get('Bob').role, null);
  for (const text of ['', 'null', '{"people":[]}', '{"id":"table-00000000","people":[]}', '{"id":"table-00000000","people":[{}]}', '{"id":"x","people":[{"name":"x"}]}']) get('Bob').receive('cris', text);
  assert.equal(get('Bob').tables.size, 1);
});
