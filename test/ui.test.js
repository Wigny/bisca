// The page in a real browser: that what is on the screen can be clicked, where
// one element may cover another. The rules are tested without it, elsewhere.
// It needs Chrome, or the Chromium at CHROMIUM_PATH, and no network.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { quickCard } from '../src/bot.js';
import { HOST, Session } from '../src/session.js';

const SITE = 'http://localhost/';
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.md': 'text/markdown', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const SIZES = [
  ['a phone', { width: 360, height: 640 }],
  ['a phone on its side', { width: 844, height: 390 }],
  ['a computer', { width: 1280, height: 800 }],
];

let browser;
before(async () => {
  const executablePath = process.env.CHROMIUM_PATH;
  browser = await chromium.launch(executablePath ? { executablePath } : { channel: 'chrome' });
});
after(() => browser?.close());

/** Stands in for Trystero. What the page listens for is left in `net`. */
const FAKE_NETWORK = `export function joinRoom() {
  const net = (window.net = {});
  return {
    makeAction: () => ({ onMessage: (f) => (net.message = f), send: async () => {} }),
    onPeerJoin: (f) => (net.join = f),
    onUserLeave() {}, onPeerStream() {}, onError() {},
    getSelf: async () => ({ userId: 'me' }),
    leave: async () => {},
  };
}`;

/** Brings a friend to the table. */
const arrive = (page, name) =>
  page.evaluate((id) => {
    net.join({ peerId: id, userId: id });
    net.message(JSON.stringify({ type: 'enter', name: id }), { userId: id });
  }, name);

/** Answers with a file of the repository. */
const serve = async (route, path) => {
  const file = fileURLToPath(new URL(`../${path}`, import.meta.url));
  const headers = { 'access-control-allow-origin': '*' };
  await route.fulfill({ body: await readFile(file), contentType: TYPES[extname(file)], headers });
};

/**
 * Opens the page, with everything it loads coming from this repository.
 * @param {import('node:test').TestContext} t
 * @param {{ width: number, height: number }} viewport
 * @param {Session | null} [session] A game to resume, as if this browser had hosted it.
 * @param {boolean} [friends] Whether friends will come, through arrive().
 */
const open = async (t, viewport, session = null, friends = false) => {
  const context = await browser.newContext({ viewport, locale: 'en-US', reducedMotion: 'reduce' });
  t.after(() => context.close());
  context.setDefaultTimeout(5000);
  await context.route('**/*', (route) => route.abort());
  await context.route(`${SITE}**`, (route) => serve(route, new URL(route.request().url()).pathname.slice(1) || 'index.html'));
  await context.route('https://cdn.jsdelivr.net/npm/**', (route) =>
    serve(route, new URL(route.request().url()).pathname.replace(/^\/npm\/(.+?)@[\d.]+\//, 'node_modules/$1/')),
  );
  // The relays through which friends connect: they never answer.
  await context.routeWebSocket(/.*/, () => {});
  if (friends) {
    // Instead of the network, with friends whom the test brings in.
    await context.route('**/@trystero-p2p/nostr@*/**', (route) =>
      route.fulfill({ body: FAKE_NETWORK, contentType: TYPES['.js'], headers: { 'access-control-allow-origin': '*' } }),
    );
    const index = await readFile(new URL('../index.html', import.meta.url), 'utf8');
    // It is not the file whose hash the page expects.
    await context.route(SITE, (route) => route.fulfill({ body: index.replace(/,\s*"integrity": \{[^}]*\}/, ''), contentType: TYPES['.html'] }));
  }
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));
  if (session) {
    await context.addInitScript((hosted) => {
      if (localStorage.getItem('bisca:name')) return;
      localStorage.setItem('bisca:name', 'Ana');
      localStorage.setItem('bisca:hosted', hosted);
    }, JSON.stringify({ room: 'room', session }));
  }
  await page.goto(session ? `${SITE}#room` : SITE);
  return page;
};

/** A game of the host against bots, with only the host's last card left to play. */
const almostOver = (players) => {
  const session = new Session('Ana');
  session.seats = [{ id: HOST, name: 'Ana' }, ...Array(players - 1).fill(null)];
  // With the last seat dealing the host leads, and in Bisca Mineira they cut.
  session.newDeal(players - 1, [0, 0]);
  if (session.cutter !== null) session.cut(true);
  const { game } = session;
  while (game.hands[0].length > 1 || game.turn !== 0) {
    if (game.over) return almostOver(players); // A match can be won mid-deal.
    game.play(game.turn, quickCard(game.viewFor(game.turn)));
  }
  return session;
};

const button = (page, name) => page.getByRole('button', { name, exact: true });

/** @param {import('playwright-core').Page} page Its game has only the viewer's last card left. */
const finish = async (page) => {
  await page.locator('.play-card').click();
  await page.locator('.next').waitFor();
};

for (const [device, size] of SIZES) {
  test(`${device}: from giving a name to playing a card`, async (t) => {
    const page = await open(t, size);
    await page.getByLabel('Your name').fill('Ana');
    await button(page, 'Continue').click();
    await button(page, 'Start game').click();
    await page.locator('.play-card:not(:disabled)').first().click();
    await page.locator('.trick .play').first().waitFor();
  });

  test(`${device}: friends sit down, and the host picks a partner`, async (t) => {
    const page = await open(t, size, null, true);
    await page.addInitScript(() => Object.defineProperty(navigator, 'share', { value: async () => {} }));
    await page.reload();
    await page.getByLabel('Your name').fill('Ana');
    await button(page, 'Continue').click();
    await button(page, 'Invite friends').click();
    await page.waitForFunction(() => window.net?.message);
    const across = (name) => page.locator('.seat.top', { hasText: name }).waitFor();
    await arrive(page, 'Bia');
    await across('Bia');
    await arrive(page, 'Leo');
    await page.getByRole('button', { name: 'Leo' }).click();
    await across('Leo');
    await page.getByRole('button', { name: 'Computer' }).click();
    await across('Computer');
    await page.getByRole('button', { name: 'Bia' }).click();
    await across('Bia');
    await button(page, 'Start game').click();
    await page.locator('.undealt').waitFor();
  });

  test(`${device}: after a game for 2, another, or back to the lobby`, async (t) => {
    const page = await open(t, size, almostOver(2));
    await finish(page);
    await button(page, 'New game').click();
    await page.locator('.play-card').nth(2).waitFor();

    const other = await open(t, size, almostOver(2));
    await finish(other);
    await button(other, 'Back to lobby').click();
    await button(other, 'Start game').waitFor();
  });

  test(`${device}: after a deal of Bisca Mineira, the next`, async (t) => {
    const page = await open(t, size, almostOver(4));
    await finish(page);
    await page.locator('.new-game').click();
    await page.locator('.summary').waitFor({ state: 'detached' });
  });

  test(`${device}: the rules open and close, and so does quitting`, async (t) => {
    const page = await open(t, size, almostOver(2));
    await page.locator('.help-button').click();
    await page.locator('dialog.help[open] button').first().click();
    await page.locator('dialog.help[open]').waitFor({ state: 'detached' });
    await page.locator('.quit-button').click();
    await button(page, 'Keep playing').click();
    await page.locator('.quit-button').click();
    await page.locator('dialog.quit[open] .secondary').click();
    await button(page, 'Start game').waitFor();
  });
}

test('Chrome finds nothing that keeps the page from being installed as an app', async (t) => {
  const page = await open(t, SIZES[0][1]);
  const devtools = await page.context().newCDPSession(page);
  const { url, errors } = await devtools.send('Page.getAppManifest');
  assert.equal(url, `${SITE}manifest.webmanifest`);
  assert.deepEqual(errors, []);
  const { installabilityErrors } = await devtools.send('Page.getInstallabilityErrors');
  // The tests browse in private windows, where nothing can be installed.
  assert.deepEqual(installabilityErrors.map((e) => e.errorId).filter((id) => id !== 'in-incognito'), []);
});
