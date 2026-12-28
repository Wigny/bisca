// The MCP server, run as its clients do, at a table with people in the built page.
// Only the relays are stood in for, so it needs no network.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { WebSocketServer } from 'ws';
import { SITE, button, launch, relay, serve } from './browser.js';
import { SharedDeal } from '../src/deal.js';
import { describe } from '../src/mcp/describe.js';
import { Storage } from '../src/mcp/storage.js';
import { parseLink } from '../src/mcp/table.js';
import { HOST, Session, seenIn } from '../src/session.js';
import { move, start, talk, terms } from './dealing.js';
import { Player, parseCard } from '../src/mcp/player.js';

const MAIN = fileURLToPath(new URL('../src/mcp/main.js', import.meta.url));

let browser;
before(async () => {
  // Without it, the browsers would find each other by names that need multicast.
  browser = await launch(['--disable-features=WebRtcHideLocalIpsWithMdns']);
});
after(() => browser?.close());

const folder = async (t) => {
  const path = await mkdtemp(join(tmpdir(), 'bisca-'));
  t.after(() => rm(path, { recursive: true, force: true }));
  return path;
};

/** A network of its own, with ways for people and for MCP clients to come to it. */
const network = async (t) => {
  const pass = relay();
  const relays = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  relays.on('connection', (socket) =>
    pass({
      onMessage: (listen) => socket.on('message', (data) => listen(String(data))),
      onClose: (listen) => socket.on('close', listen),
      send: (text) => socket.send(text),
    }),
  );
  await new Promise((resolve) => relays.once('listening', resolve));
  t.after(() => {
    for (const socket of relays.clients) socket.terminate();
    relays.close();
  });

  const person = async (name, url = SITE) => {
    const context = await browser.newContext({ locale: 'en-US', reducedMotion: 'reduce', serviceWorkers: 'block' });
    t.after(() => context.close());
    context.setDefaultTimeout(30_000);
    await context.route('**/*', (route) => route.abort());
    await context.route(`${SITE}**`, serve);
    await context.routeWebSocket(/.*/, pass);
    await context.addInitScript(() => {
      navigator.share = async () => {};
    });
    const page = await context.newPage();
    await page.goto(url);
    await page.getByLabel('Your name').fill(name);
    await button(page, 'Continue').click();
    return page;
  };

  const ai = async (data) => {
    const client = new Client({ name: 'test', version: '0' });
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [MAIN],
      env: { ...process.env, BISCA_DATA: data, BISCA_RELAYS: `ws://127.0.0.1:${relays.address().port}` },
      stderr: 'ignore',
    });
    await client.connect(transport);
    t.after(() => client.close());
    const call = async (name, args = {}) => {
      const { content, isError } = await client.callTool({ name, arguments: args });
      if (isError) throw new Error(content[0].text);
      return name === 'read_rules' ? content[0].text : JSON.parse(content[0].text);
    };
    /** Waits as a client would, until the table is so. */
    const until = async (ready) => {
      const deadline = Date.now() + 40_000;
      let table = await call('get_table');
      while (!ready(table)) {
        assert.ok(Date.now() < deadline, `still ${JSON.stringify(table)}`);
        table = await call('wait_for_change', { seconds: 1 });
      }
      return table;
    };
    return { client, call, until };
  };
  return { person, ai };
};

const invite = async (page) => {
  await button(page, 'Invite friends').click();
  await page.waitForURL(/#.+\..+/);
  return page.url();
};

/** The link that the server gives is to the public site: this is the same, to the one tested. */
const here = (link) => SITE + new URL(link).hash;

const inLobby = (page, name) => page.locator('.people li', { hasText: name }).waitFor();
const FREE_CARD = '.play-card:not(:disabled, [aria-disabled])';

/** Has a person play whatever they may, until the returned function is called. */
const autoplay = (page) => {
  let on = true;
  const run = (async () => {
    while (on) {
      await page.locator(FREE_CARD).first().click({ timeout: 300 }).catch(() => {});
    }
  })();
  return () => {
    on = false;
    return run;
  };
};

/** Has the AI play until the deal is over. */
const playOut = async ({ call, until }) => {
  let plays = 0;
  for (;;) {
    const table = await until(({ status }) => status === 'your turn' || status === 'deal over');
    if (table.status === 'deal over') return { table, plays };
    await call('play_card', { card: table.playable[0] });
    plays++;
  }
};

test('MCP server', { concurrency: 5 }, async (t) => {
  const scenarios = {
    'offers its tools and the rules': async (t) => {
      const { ai } = await network(t);
      const { client, call } = await ai(await folder(t));
      const { tools } = await client.listTools();
      assert.ok(tools.some(({ name }) => name === 'join_table'));
      assert.match(await call('read_rules'), /^# Rules/);
      const { contents } = await client.readResource({ uri: 'bisca://rules/pt' });
      assert.match(contents[0].text, /^# Regras/);
      assert.equal((await call('get_table')).status, 'none');
      await assert.rejects(call('play_card', { card: '7♥' }), /not at a table/);
      await assert.rejects(call('join_table', { link: 'https://example.com', name: 'AI' }), /not an invite link/);
      await assert.rejects(call('resume_table'), /no table/);
    },

    'plays a whole game as a guest': async (t) => {
      const { person, ai } = await network(t);
      const ana = await person('Ana');
      const link = await invite(ana);
      const bot = await ai(await folder(t));
      const lobby = await bot.call('join_table', { link, name: 'Robot' });
      assert.deepEqual([lobby.status, lobby.people, lobby.link], ['lobby', ['Ana', 'Robot'], link]);
      await inLobby(ana, 'Robot');
      await assert.rejects(bot.call('start_game'), /only the host/);
      await button(ana, 'Start game').click();
      const first = await bot.until(({ status }) => status === 'your turn');
      await assert.rejects(bot.call('play_card', { card: ['A♥', '7♥', 'K♥', 'J♥'].find((c) => !first.hand.includes(c)) }), /not in your hand/);
      const stop = autoplay(ana);
      const { table, plays } = await playOut(bot);
      await stop();
      assert.equal(plays, 20);
      assert.equal(table.tricksPlayed.length, 20);
      assert.equal(table.result.cardPoints.yours + table.result.cardPoints.theirs, 120);
      await ana.locator('.quit-button').click();
      await ana.locator('dialog.quit[open] .secondary').click();
      assert.deepEqual((await bot.until(({ status }) => status === 'ended')).tools, ['open_table', 'join_table']);
    },

    'hosts a deal of Bisca Mineira, with the computer as the fourth': async (t) => {
      const { person, ai } = await network(t);
      const bot = await ai(await folder(t));
      const { link } = await bot.call('open_table', { name: 'Robot' });
      const ana = await person('Ana', here(link));
      await bot.until(({ people }) => people.length === 2);
      const bob = await person('Bob', here(link));
      await bot.until(({ people }) => people.length === 3);
      await assert.rejects(bot.call('start_game', { partner: 'Cris' }), /not one of: Ana, Bob/);
      const started = await bot.call('start_game', { partner: 'Bob' });
      assert.deepEqual(started.players.map(({ team }) => team), ['yours', 'theirs', 'yours', 'theirs']);
      assert.equal(started.choosingTrump, 'Ana (seat 1)');
      await button(ana, 'Turn up').click();
      const stops = [autoplay(ana), autoplay(bob)];
      const { table } = await playOut(bot);
      for (const stop of stops) await stop();
      assert.equal(table.match.target, 4);
      assert.ok(table.tools.includes('next_deal'));
      const next = await bot.call('next_deal');
      assert.equal(next.dealer, 'Ana (seat 1)');
      assert.deepEqual(next.match.points, table.match.winner ? { yours: 0, theirs: 0 } : table.match.points);
      await bot.call('leave_table');
      await ana.getByText('The host ended the game.').waitFor();
    },

    'as a guest, has the computer for a partner, whose cards it keeps to itself': async (t) => {
      const { person, ai } = await network(t);
      const ana = await person('Ana');
      const link = await invite(ana);
      const bob = await person('Bob', link);
      await inLobby(ana, 'Bob');
      const bot = await ai(await folder(t));
      await bot.call('join_table', { link, name: 'Robot' });
      await inLobby(ana, 'Robot');
      await button(ana, 'Start game').click();
      await button(ana, 'Bob').click();
      const first = await bot.until(({ status }) => status === 'choosing trump' || status === 'your turn');
      assert.deepEqual(first.players.filter(({ team }) => team === 'yours').map(({ player }) => player).sort(), ['computer (seat 3)', 'you']);
      await bot.call('choose_trump', { choice: 'knock' });
      const stops = [autoplay(ana), autoplay(bob)];
      const { table } = await playOut(bot);
      for (const stop of stops) await stop();
      assert.equal(table.trumpSuit, '♥');
      assert.ok(!table.tools.includes('next_deal'), 'only the host deals');
    },

    'has its seat back after a restart, as a guest': async (t) => {
      const { person, ai } = await network(t);
      const data = await folder(t);
      const ana = await person('Ana');
      const link = await invite(ana);
      const bot = await ai(data);
      await bot.call('join_table', { link, name: 'Robot' });
      await button(ana, 'Start game').click();
      const { hand } = await bot.until(({ status }) => status === 'your turn');
      await bot.client.close();
      await ana.locator('.paused').waitFor();
      const again = await ai(data);
      assert.equal((await again.call('get_table')).tools[0], 'resume_table');
      // The link leads to the same seat, with the same cards.
      await again.call('join_table', { link, name: 'Robot' });
      const back = await again.until(({ status }) => status === 'your turn');
      assert.equal(back.link, link);
      assert.deepEqual([back.status, back.hand], ['your turn', hand]);
      await ana.locator('.paused').waitFor({ state: 'detached' });
    },

    'has its game back after a restart, as the host': async (t) => {
      const { person, ai } = await network(t);
      const data = await folder(t);
      const bot = await ai(data);
      const { link } = await bot.call('open_table', { name: 'Robot' });
      const ana = await person('Ana', here(link));
      await bot.until(({ people }) => people.length === 2);
      await bot.call('start_game');
      const { hand } = await bot.until(({ hand }) => hand);
      await ana.locator(FREE_CARD).first().click();
      await bot.until(({ status }) => status === 'your turn');
      await bot.client.close();
      await ana.locator('.paused').waitFor();
      const again = await ai(data);
      assert.equal((await again.call('resume_table')).link, link);
      const back = await again.until(({ status }) => status === 'your turn');
      assert.deepEqual(back.hand, hand);
      await ana.locator('.paused').waitFor({ state: 'detached' });
      // And it can leave a game that someone left.
      await ana.goto('about:blank');
      await again.until(({ status }) => status === 'paused');
      const lobby = await again.call('back_to_lobby');
      assert.deepEqual([lobby.status, lobby.people], ['lobby', ['Robot']]);
    },

    'two servers at once are two people': async (t) => {
      const { ai } = await network(t);
      const data = await folder(t);
      const [one, two] = [await ai(data), await ai(data)];
      const { link } = await one.call('open_table', { name: 'One' });
      const { status, people } = await two.call('join_table', { link, name: 'Two' });
      assert.deepEqual([status, people], ['lobby', ['One', 'Two']]);
      await one.until(({ people }) => people.length === 2);
      await one.call('start_game');
      const [mine, theirs] = [await one.until(({ hand }) => hand), await two.until(({ hand }) => hand)];
      assert.ok(mine.hand.every((card) => !theirs.hand.includes(card)));
      // What the first keeps is not the second's to change.
      assert.equal(JSON.parse(await readFile(join(data, 'table.json'), 'utf8')).role, 'host');
    },
  };
  await Promise.all(Object.entries(scenarios).map(([name, scenario]) => t.test(name, { timeout: 90_000 }, scenario)));
});

test('reads cards and links', () => {
  for (const text of ['7♥', ' 7 ♥️', '7♥\uFE0F']) assert.ok(parseCard(text).equals({ rank: '7', suit: '♥' }), text);
  assert.ok(parseCard('q♠').equals({ rank: 'Q', suit: '♠' }));
  for (const text of ['', '8♥', '10♥', 'Ax', '♥7']) assert.throws(() => parseCard(text), /not a card/, text);
  assert.deepEqual(parseLink(`${SITE}#a-b.c_d`), { site: SITE, room: 'a-b', host: 'c_d' });
  assert.deepEqual(parseLink(' https://example.com/pr/4/#a.b '), { site: 'https://example.com/pr/4/', room: 'a', host: 'b' });
  for (const link of ['', SITE, `${SITE}#a`, 'a.b']) assert.throws(() => parseLink(link), /not an invite link/, link);
});

test('shows no card of others, nor calls a game that is paused our turn', async () => {
  const session = new Session('Host');
  session.join('ana');
  session.enter('ana', 'Ana');
  session.start();
  const table = { role: 'host', link: null, hostHere: true, failed: false, distrust: null };
  const seen = () => describe({ ...table, state: { ...session.tableFor(HOST), ...session.seen } });
  assert.equal(seen().status, 'dealing');
  const [host] = session.deals;
  const ana = new SharedDeal(host.terms, 1, () => {});
  await talk([host, ana]);
  const { hand } = ana.view;
  const shown = JSON.stringify(seen());
  for (const card of hand) assert.ok(!shown.includes(card.rank + card.suit), card.rank + card.suit);
  assert.equal(seen().status, 'waiting for others');
  ana.play(hand[0]);
  await talk([host, ana]);
  assert.equal(seen().status, 'your turn');
  session.leave('ana');
  assert.deepEqual([seen().status, seen().waitingFor], ['paused', ['Ana']]);
});

/** The table as one of four has it, whose deal is this. */
const guestOf = (deal) => ({
  role: 'guest', link: null, hostHere: true, failed: false, distrust: null,
  get state() {
    const names = ['Ana', 'Bob', 'Cris', 'Dani'];
    return { people: names, names, seat: deal.seat, started: true, ended: false, heir: false, missing: [], apart: [], refusedBy: null, deal: 1, terms: deal.terms, ...seenIn([deal]) };
  },
});

test('waits for the hand that the partner shows, but not for ever', async () => {
  const deals = start(terms(4));
  deals[1].chooseTrump(false);
  const [leader, partner] = [deals[1], deals[3]];
  const table = guestOf(leader);
  const cardsCame = () => leader.view !== null && leader.awaitsPartnerHand;
  // Passes on one thing at a time, until the leader has their own cards but not the partner's.
  for (let i = 0; i < 100 && !cardsCame(); i++) {
    await Promise.all(deals.map((deal) => deal.idle()));
    for (const from of deals) {
      for (const to of from.waiting) {
        if (!cardsCame()) for (const parcel of JSON.parse(JSON.stringify(from.parcelsFor(to)))) deals[to].receive(from.seat, parcel);
      }
    }
  }
  assert.equal(describe(table).status, 'your turn');
  assert.match(describe(table).partnerHand, /on its way/);

  const player = new Player(new Storage('/nowhere'));
  player.table = table;
  const slow = await player.wait(10_000);
  assert.match(slow.partnerHand, /on its way/, 'a slow partner does not hold up the game');

  const waiting = player.wait(10_000);
  await talk(deals);
  for (const wake of player.waiting) wake();
  assert.deepEqual((await waiting).partnerHand, partner.view.hand.map(({ rank, suit }) => rank + suit));
});

test('tells who played what, who exchanged, and when a card is being drawn', async () => {
  let deals;
  // Until someone has the 2 of trumps.
  do {
    deals = start(terms(4));
    deals[1].chooseTrump(false);
    await talk(deals);
  } while (!deals.some(({ view }) => view.canExchange));
  const holder = deals.find(({ view }) => view.canExchange).seat;
  while (deals[0].game.lastTrick === null) {
    move(deals);
    await talk(deals);
  }
  const [trick] = describe(guestOf(deals[0])).tricksPlayed;
  assert.equal(trick.cards.length, 4);
  assert.match(trick.cards[0], /^Bob \(seat 1\): /);
  assert.equal(trick.wonBy, describe(guestOf(deals[0])).turn);
  const other = deals[(holder + 1) % 4];
  assert.match(describe(guestOf(other)).exchangedTheTwoOfTrumps, new RegExp(`seat ${holder}`));
  assert.equal(describe(guestOf(deals[holder])).exchangedTheTwoOfTrumps, 'you');

  // Whoever wins a trick by playing last to it has not drawn yet. For 2, it soon happens.
  const pair = start(terms(2));
  await talk(pair);
  let shown;
  do {
    assert.ok(pair[0].view.pileSize > 0);
    const { seat } = move(pair);
    shown = describe(guestOf(pair[seat]));
    await talk(pair);
  } while (shown.turn !== 'you');
  assert.deepEqual([shown.status, shown.playable, shown.tools], ['drawing', [], ['wait_for_change', 'leave_table']]);
});

test('what is kept outlives a server that crashed, but not one that runs', async (t) => {
  const path = await folder(t);
  await writeFile(join(path, 'lock'), '999999999');
  const storage = new Storage(path);
  assert.equal(await storage.claim(), true);
  assert.equal(await new Storage(path).claim(), false);
  await storage.release();
  assert.equal(await new Storage(path).claim(), true);
});
