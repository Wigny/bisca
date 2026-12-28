// People at a table over the real network code, each in a browser profile of their
// own: how they find each other, and what happens to the rest when one is gone.
// Only the relays are stood in for, here, so it needs no network.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { SITE, button, launch, relay, serve } from './browser.js';

let browser;
before(async () => {
  // Without it, the browsers would find each other by names that need multicast.
  browser = await launch(['--disable-features=WebRtcHideLocalIpsWithMdns']);
});
after(() => browser?.close());

/**
 * @param {import('node:test').TestContext} t
 * @returns A way for people to come, by name, to a table of their own or to a link.
 */
const network = (t) => {
  const connect = relay();
  return async (name, url = SITE) => {
    const context = await browser.newContext({ locale: 'en-US', reducedMotion: 'reduce', serviceWorkers: 'block' });
    t.after(() => context.close());
    context.setDefaultTimeout(30_000);
    await context.route('**/*', (route) => route.abort());
    await context.route(`${SITE}**`, serve);
    await context.routeWebSocket(/.*/, connect);
    await context.addInitScript(() => {
      navigator.share = async () => {};
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    t.after(() => assert.deepEqual(errors, [], name));
    await page.goto(url);
    await page.getByLabel('Your name').fill(name);
    await button(page, 'Continue').click();
    return page;
  };
};

/** Opens a room from the page's lobby, and returns its link. */
const invite = async (page) => {
  await button(page, 'Invite friends').click();
  await page.waitForURL(/#.+\..+/);
  return page.url();
};

/** Waits for the lobby to have exactly these people. */
const people = (page, ...names) =>
  page.waitForFunction((expected) => {
    const shown = [...document.querySelectorAll('.people li:not(.empty, .invite)')].map((li) => li.textContent.trim());
    return shown.sort().join() === expected;
  }, names.sort().join());

const hand = (page) => page.locator('.play-card').first().waitFor();

const paused = (page) => page.locator('.paused').waitFor();
const resumed = (page) => page.locator('.paused').waitFor({ state: 'detached' });

/** A game for 2, of a host and a guest. */
const game = async (t) => {
  const come = network(t);
  const ana = await come('Ana');
  const link = await invite(ana);
  const bob = await come('Bob', link);
  await people(ana, 'Ana', 'Bob');
  await button(ana, 'Start game').click();
  await Promise.all([hand(ana), hand(bob)]);
  return { come, ana, bob, link };
};

// They mostly wait for time to pass, so they do so together.
test('online', { concurrency: 4 }, async (t) => {
  const scenarios = {
    'a game goes on after the host reloads, and after a guest does': async (t) => {
      const { ana, bob } = await game(t);
      for (const page of [ana, bob, ana]) {
        await page.reload();
        await Promise.all([hand(ana), hand(bob)]);
        await Promise.all([resumed(ana), resumed(bob)]);
      }
    },

    'with the host gone for good, a guest opens a new table': async (t) => {
      const { come, ana, bob, link } = await game(t);
      const cris = await come('Cris', link);
      await cris.getByText('A game is being played', { exact: false }).waitFor();
      await ana.goto('about:blank');
      await paused(bob);
      await button(bob, 'Open a new table').click();
      // Those who only watched are not left waiting either.
      await button(cris, 'Open a new table').click();
      await Promise.all([people(bob, 'Bob', 'Cris'), people(cris, 'Bob', 'Cris')]);
    },

    'a host who comes back has the guest back from their new table': async (t) => {
      const { ana, bob } = await game(t);
      const address = ana.url();
      await ana.goto('about:blank');
      await paused(bob);
      await button(bob, 'Open a new table').click();
      await button(bob, 'Start game').waitFor();
      await ana.goto(address);
      await Promise.all([hand(ana), hand(bob)]);
      await Promise.all([resumed(ana), resumed(bob)]);
    },

    'a host who comes back to guests in a new game can go on without them': async (t) => {
      const { ana, bob } = await game(t);
      const address = ana.url();
      await ana.goto('about:blank');
      await paused(bob);
      await button(bob, 'Open a new table').click();
      await button(bob, 'Start game').click();
      await hand(bob);
      await ana.goto(address);
      await hand(ana);
      // Bob is in the room, but not at this table.
      await ana.waitForTimeout(3000);
      await button(ana, 'Go on with the computer in their place').click();
      await resumed(ana);
      await ana.locator('.play-card:not(:disabled, [aria-disabled])').first().click();
      assert.equal(await bob.locator('.paused').count(), 0);
    },

    'the host goes on without a guest, who has the seat back later': async (t) => {
      const { ana, bob } = await game(t);
      const address = bob.url();
      await bob.goto('about:blank');
      await paused(ana);
      await button(ana, 'Go on with the computer in their place').click();
      await resumed(ana);
      await ana.locator('.play-card:not(:disabled, [aria-disabled])').first().click();
      await bob.goto(address);
      await hand(bob);
      await resumed(ana);
    },

    'a guest who reloads at once is not shown as gone': async (t) => {
      const { ana, bob } = await game(t);
      let shown = false;
      await ana.exposeFunction('paused', () => (shown = true));
      await ana.evaluate(() => new MutationObserver(() => document.querySelector('.paused') && window.paused()).observe(document.body, { childList: true, subtree: true }));
      await bob.reload();
      await hand(bob);
      await ana.waitForTimeout(500);
      assert.equal(shown, false);
    },

    'a host who quits tells the guests': async (t) => {
      const { ana, bob } = await game(t);
      await ana.locator('.quit-button').click();
      await ana.locator('dialog.quit[open] .secondary').click();
      await bob.getByText('The host ended the game.').waitFor();
      await button(bob, 'Continue').click();
      await button(bob, 'Start game').waitFor();
    },

    'when the host leaves the lobby, the guests end up at one table': async (t) => {
      const come = network(t);
      const ana = await come('Ana');
      const link = await invite(ana);
      const guests = [await come('Bob', link), await come('Cris', link), await come('Dani', link)];
      await people(ana, 'Ana', 'Bob', 'Cris', 'Dani');
      await ana.goto('about:blank');
      await Promise.all(guests.map((page) => people(page, 'Bob', 'Cris', 'Dani')));
    },

    'a link leads to the table even if its host is now a guest there': async (t) => {
      const come = network(t);
      const ana = await come('Ana');
      const link = await invite(ana);
      const bob = await come('Bob', link);
      await people(ana, 'Ana', 'Bob');
      await ana.goto('about:blank');
      await button(bob, 'Start game').waitFor();
      const cris = await come('Cris', link);
      await people(bob, 'Bob', 'Cris');
      await ana.goto(link);
      await people(bob, 'Ana', 'Bob', 'Cris');
      // Whether they first meet the host or the guest is up to chance.
      const late = await Promise.all(['D1', 'D2', 'D3', 'D4', 'D5'].map((name) => come(name, link)));
      await Promise.all(late.map((page) => page.getByText('Waiting for the host to start').waitFor()));
    },
  };
  await Promise.all(Object.entries(scenarios).map(([name, scenario]) => t.test(name, scenario)));
});
