// People at a table over the real network code, each in a browser profile of their
// own: how they find each other, and what happens to the rest when one is gone.
// Only the relays are stood in for, here, so it needs no network.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { SITE, button, launch, relay, serve } from './browser.js';
import { Session } from '../src/online/session.js';

/**
 * Has the host start another deal with a score of their own, as one who changed their page could.
 * @param {import('playwright-core').Page} page The host's.
 * @param {[number, number]} before
 */
const makeUpScore = async (page, before) => {
  const [key, kept] = await page.evaluate(() => {
    const key = Object.keys(localStorage).find((each) => each.startsWith('bisca:hosted:'));
    return [key, JSON.parse(localStorage.getItem(key))];
  });
  const session = Session.fromJSON(kept.session);
  session.newDeal(session.dealer, before);
  await page.evaluate(([key, saved]) => {
    localStorage.setItem(key, saved);
    // Until the page reloads, it would save the real game over it.
    Storage.prototype.setItem = () => {};
  }, [key, JSON.stringify({ ...kept, session })]);
};

let browser;
before(async () => {
  // Without it, the browsers would find each other by names that need multicast.
  // And a microphone that plays a tone, allowed without asking.
  browser = await launch(['--disable-features=WebRtcHideLocalIpsWithMdns', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']);
});
after(() => browser?.close());

/**
 * @param {import('node:test').TestContext} t
 * @param {(from: string, to: string) => boolean} [passes] Whether two people can find each other.
 * @returns A way for people to come, by name, to a table of their own or to a link.
 */
const network = (t, passes) => {
  const connect = relay(passes);
  return async (name, url = SITE, prepare = async (context) => {}) => {
    // Playwright's Firefox knows no microphone permission: its preferences allow it instead (browser.js).
    const permissions = process.env.BROWSER === 'firefox' ? [] : ['microphone'];
    const context = await browser.newContext({ locale: 'en-US', reducedMotion: 'reduce', serviceWorkers: 'block', permissions });
    t.after(() => context.close());
    context.setDefaultTimeout(30_000);
    await context.route('**/*', (route) => route.abort());
    await context.route(`${SITE}**`, serve);
    await context.routeWebSocket(/.*/, (socket) => connect(socket, name));
    await context.addInitScript(() => {
      navigator.share = async () => {};
    });
    await prepare(context);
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
    const shown = [...document.querySelectorAll('.people li:not(.empty, .invite)')].map((li) => li.firstChild.textContent.trim());
    return shown.sort().join() === expected;
  }, names.sort().join());

/** Writes to everyone in the room, opening the chat if it is closed. */
const write = async (page, text) => {
  if (!(await page.locator('.chat').isVisible())) await page.locator('.chat-button').click();
  await page.getByLabel('Message').fill(text);
  await button(page, 'Send').click();
};

/**
 * Stands in for the browser's notifications, whose question cannot be answered here. To be run in the page.
 * @param {boolean} onClick Whether it only asks on a click.
 */
const fakeNotifications = (onClick) => {
  let clicked = !onClick;
  addEventListener('click', ({ target }) => (clicked ||= target === document.body), { capture: true });
  window.notified = [];
  window.Notification = class {
    static permission = 'default';
    static requestPermission = async () => (this.permission = clicked ? 'granted' : 'default');
    constructor(title) {
      window.notified.push(title);
    }
  };
};
const notified = (page) => page.evaluate(() => window.notified);
/** Has the person at the page, or looking elsewhere. */
const look = (page, here) => page.evaluate((focused) => void (document.hasFocus = () => focused), here);

const CANCEL = 'Back to lobby';

const hand = (page) => page.locator('.play-card').first().waitFor();

/** Plays until the deal is over for all, the first of them being the host. */
const playDeal = async (pages) => {
  const isOver = (page) => page.locator('.next').isVisible();
  while (!(await isOver(pages[0]))) {
    for (const page of pages) {
      const card = page.locator('.play-card:not(:disabled, [aria-disabled])').first();
      if (await card.isVisible()) await card.click();
    }
    await pages[0].waitForTimeout(20);
  }
  await Promise.all(pages.map((page) => page.locator('.next').waitFor()));
};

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

    'two people play a whole deal, neither having the cards of the other': async (t) => {
      const { ana, bob } = await game(t);
      const kept = await ana.evaluate(() => JSON.stringify({ ...localStorage }));
      assert.ok(!/rank/.test(kept), 'what the host keeps names no card');
      await playDeal([ana, bob]);
      const [hers, his] = await Promise.all([ana, bob].map(async (page) => (await page.locator('.status').textContent()).match(/\d+/g).map(Number).sort()));
      assert.deepEqual(hers, his);
      const games = async (page) => (await page.locator('.scoreboard td').allTextContents()).join();
      const won = await games(ana);
      await button(ana, 'New game').click();
      await Promise.all([hand(ana), hand(bob)]);
      // Each sees their own first.
      assert.deepEqual([await games(ana), await games(bob)], [won, won.split(',').reverse().join()]);
    },

    'four people play a deal of Bisca Mineira, though two reload while they shuffle': async (t) => {
      const come = network(t);
      const ana = await come('Ana');
      const link = await invite(ana);
      const guests = await Promise.all(['Bob', 'Cris', 'Dani'].map((name) => come(name, link)));
      const all = [ana, ...guests];
      await people(ana, 'Ana', 'Bob', 'Cris', 'Dani');
      await button(ana, 'Start game').click();
      await button(ana, 'Bob').click();
      // Their browsers shuffle as soon as the table is laid, with animations or not.
      await ana.locator('.undealt').waitFor();
      await Promise.all([ana.reload(), guests[0].reload()]);
      // After the shuffle, whoever chooses the trump has it turned up.
      const chooser = await Promise.any(guests.map((page) => button(page, 'Turn up').waitFor().then(() => page)));
      await button(chooser, 'Turn up').click();
      await Promise.all(all.map(hand));
      await Promise.all(all.map(resumed));
      await playDeal(all);
    },

    'three people play a deal of Bisca Mineira with the computer, whose partner reloads and has its cards': async (t) => {
      const come = network(t);
      const ana = await come('Ana');
      const link = await invite(ana);
      const [bob, cris] = await Promise.all(['Bob', 'Cris'].map((name) => come(name, link)));
      const all = [ana, bob, cris];
      await people(ana, 'Ana', 'Bob', 'Cris');
      await button(ana, 'Start game').click();
      await button(ana, 'Bob').click();
      // Cris sits after the dealer, across from the computer.
      await button(cris, 'Turn up').click();
      await Promise.all(all.map(hand));
      const seats = (page) => page.evaluate(() => Object.entries(localStorage).flatMap(([key, value]) => {
        if (key.startsWith('bisca:deal:')) return JSON.parse(value).deals.map(({ seat }) => seat);
        return key.startsWith('bisca:hosted:') ? JSON.parse(value).session.deals.map(({ seat }) => seat) : [];
      }));
      assert.deepEqual(await Promise.all(all.map(seats)), [[0], [2], [1, 3]]);
      await cris.reload();
      await Promise.all(all.map(hand));
      await Promise.all(all.map(resumed));
      await playDeal(all);
    },

    'a game waits for two guests who cannot reach each other, and can be cancelled': async (t) => {
      const apart = ['Bob', 'Cris'];
      const come = network(t, (from, to) => from === to || !(apart.includes(from) && apart.includes(to)));
      const ana = await come('Ana');
      const link = await invite(ana);
      const guests = await Promise.all(apart.map((name) => come(name, link)));
      await people(ana, 'Ana', 'Bob', 'Cris');
      await button(ana, 'Start game').click();
      await button(ana, 'Bob').click();
      await Promise.all([ana, ...guests].map((page) => page.locator('.paused').getByText('cannot reach each other').waitFor()));
      await button(ana, CANCEL).click();
      await people(ana, 'Ana', 'Bob', 'Cris');
    },

    'a guest whose browser is full goes on': async (t) => {
      const come = network(t);
      const ana = await come('Ana');
      const bob = await come('Bob', await invite(ana));
      await people(ana, 'Ana', 'Bob');
      await bob.evaluate(() => {
        const save = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
          if (key.startsWith('bisca:deal:')) throw new DOMException('full', 'QuotaExceededError');
          save.call(this, key, value);
        };
      });
      await button(ana, 'Start game').click();
      await playDeal([ana, bob]);
    },

    'guests refuse a deal for which the host makes up a score': async (t) => {
      const come = network(t);
      const ana = await come('Ana');
      const link = await invite(ana);
      const guests = await Promise.all(['Bob', 'Cris'].map((name) => come(name, link)));
      await people(ana, 'Ana', 'Bob', 'Cris');
      await button(ana, 'Start game').click();
      await button(ana, 'Bob').click();
      await Promise.all(guests.map((page) => page.locator('.undealt').waitFor()));
      // As a host who starts another deal, with 3 points for their team.
      await makeUpScore(ana, [3, 0]);
      await ana.reload();
      await Promise.all([ana, ...guests].map((page) => page.getByText('This deal cannot start').waitFor()));
      await button(ana, 'Back to lobby').click();
      await people(ana, 'Ana', 'Bob', 'Cris');
    },

    'a guest without a copy of the last deal takes its score, having nothing to check it with': async (t) => {
      const { ana, bob } = await game(t);
      // A next deal, with 3 points for the host.
      await makeUpScore(ana, [3, 0]);
      // Bob's copy is lost, as when his storage was full.
      await bob.evaluate(() => {
        for (const key of Object.keys(localStorage)) if (key.startsWith('bisca:deal:')) localStorage.removeItem(key);
        Storage.prototype.setItem = () => {};
      });
      await Promise.all([ana.reload(), bob.reload()]);
      await Promise.all([hand(ana), hand(bob)]);
    },

    'a deal that cannot go on is dealt again at once, with nothing to say': async (t) => {
      const { ana, bob } = await game(t);
      const lose = async () => {
        // Without his copy, his keys are lost.
        await bob.evaluate(() => {
          for (const key of Object.keys(localStorage)) if (key.startsWith('bisca:deal:')) localStorage.removeItem(key);
        });
        await bob.reload();
      };
      const shown = [];
      await ana.exposeFunction('seen', (text) => shown.push(text));
      await ana.evaluate(() => new MutationObserver(() => document.querySelector('.paused') && window.seen(document.querySelector('.paused p').textContent)).observe(document.body, { childList: true, subtree: true }));
      await lose();
      // Without his copy, he has no cards until the new deal.
      await Promise.all([hand(ana), hand(bob)]);
      // Bob is only waited for while he reloads.
      assert.deepEqual([...new Set(shown)].filter((text) => text !== 'Waiting for Bob to come back'), []);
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

    'a host who comes back to guests in a new game can leave the old one': async (t) => {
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
      await button(ana, CANCEL).click();
      await people(ana, 'Ana');
      assert.equal(await bob.locator('.paused').count(), 0);
    },

    'the host cancels the game without a guest, who can come back for another': async (t) => {
      const { ana, bob } = await game(t);
      const address = bob.url();
      await bob.goto('about:blank');
      await paused(ana);
      await button(ana, CANCEL).click();
      await people(ana, 'Ana');
      await bob.goto(address);
      await Promise.all([people(ana, 'Ana', 'Bob'), people(bob, 'Ana', 'Bob')]);
      await button(ana, 'Start game').click();
      await Promise.all([hand(ana), hand(bob)]);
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

    'whoever turns on their microphone is heard by the others, and by who comes later': async (t) => {
      const come = network(t);
      const ana = await come('Ana');
      const link = await invite(ana);
      const bob = await come('Bob', link);
      await people(ana, 'Ana', 'Bob');
      const hears = (page) => page.waitForFunction(() => [...document.querySelectorAll('audio')].some((audio) => audio.srcObject?.getAudioTracks().length > 0));
      await ana.getByRole('button', { name: 'Turn on your microphone' }).click();
      await ana.getByRole('button', { name: 'Turn off your microphone' }).waitFor();
      await hears(bob);
      const cris = await come('Cris', link);
      await hears(cris);
    },

    'what someone writes shows at once to the others, is counted until read, and stays when a guest takes over': async (t) => {
      const come = network(t);
      const ana = await come('Ana');
      const link = await invite(ana);
      // Nobody would read it yet. On a phone, the chat fills the screen.
      await ana.setViewportSize({ width: 390, height: 844 });
      await button(ana, 'Chat').click();
      await ana.getByText('Nobody else is here to read you.').waitFor();
      await ana.getByLabel('Message').fill('Hello?');
      assert.ok(await button(ana, 'Send').isDisabled());
      const { x, y, width, height } = await ana.locator('.chat').boundingBox();
      assert.deepEqual([x, y, width, height], [8, 8, 374, 828]);
      const bob = await come('Bob', link);
      await people(ana, 'Ana', 'Bob');
      await write(ana, 'Hello <b>Bob</b>');
      await bob.locator('.chat-preview').getByText('Ana Hello <b>Bob</b>').waitFor();
      await write(ana, 'Ready?');
      await button(bob, 'Chat, unread: 2').waitFor();
      await bob.locator('.chat-preview').waitFor({ state: 'detached' });
      await button(bob, 'Chat, unread: 2').click();
      await bob.getByLabel('Message').fill('Yes');
      await bob.keyboard.press('Enter');
      assert.equal(await bob.getByLabel('Message').inputValue(), '');
      await ana.locator('.chat li').getByText('Bob Yes').waitFor();
      await bob.keyboard.press('Escape');
      await button(bob, 'Chat').waitFor();
      await ana.goto('about:blank');
      await button(bob, 'Open a new table').click();
      await button(bob, 'Start game').waitFor();
      await button(bob, 'Chat').click();
      assert.equal(await bob.locator('.chat li').count(), 3);
    },

    'the chat fills a phone, but for its keyboard, and only a corner of a larger screen': async (t) => {
      const ana = await network(t)('Ana');
      await invite(ana);
      await button(ana, 'Chat').click();
      // The last two, as a phone's browser makes the page shorter for a keyboard.
      for (const [width, height, chatWidth, chatHeight] of [
        [1280, 800, 320, 416],
        [768, 1024, 320, 416],
        [360, 640, 344, 624],
        [740, 360, 724, 344],
        [360, 340, 344, 324],
        [740, 150, 724, 134],
      ]) {
        await ana.setViewportSize({ width, height });
        assert.deepEqual(await ana.locator('.chat').boundingBox(), { x: 8, y: 8, width: chatWidth, height: chatHeight });
      }
    },

    'the chat keeps the focus while open, and what one was writing once closed': async (t) => {
      const ana = await network(t)('Ana');
      await invite(ana);
      await button(ana, 'Chat').click();
      await ana.getByLabel('Message').fill('Half');
      for (let i = 0; i < 8; i++) {
        await ana.keyboard.press('Tab');
        // Past its last button, the focus may go to the browser's own, but not to the page behind.
        assert.ok(await ana.evaluate(() => document.activeElement === document.body || document.activeElement.closest('.chat')));
      }
      await ana.keyboard.press('Escape');
      await ana.locator('.chat').waitFor({ state: 'hidden' });
      assert.ok(await button(ana, 'Chat').evaluate((each) => each === document.activeElement));
      await ana.keyboard.press('Enter');
      assert.equal(await ana.getByLabel('Message').inputValue(), 'Half');
      await ana.mouse.click(1000, 600);
      await ana.locator('.chat').waitFor({ state: 'hidden' });
    },

    'guests can still talk once the host leaves the lobby': async (t) => {
      const come = network(t);
      const ana = await come('Ana');
      const link = await invite(ana);
      const bob = await come('Bob', link);
      const cris = await come('Cris', link);
      await people(bob, 'Ana', 'Bob', 'Cris');
      await people(cris, 'Ana', 'Bob', 'Cris');
      await button(bob, 'Turn on your microphone').click();
      await button(bob, 'Turn off your microphone').waitFor();
      await button(bob, 'Chat').click();
      await bob.getByLabel('Message').fill('Shall I open one?');
      await ana.goto('about:blank');
      await button(cris, 'Open a new table').waitFor();
      await button(bob, 'Send').click();
      await cris.locator('.chat-preview').getByText('Bob Shall I open one?').waitFor();
      await bob.keyboard.press('Escape');
      await button(bob, 'Turn off your microphone').waitFor();
    },

    'a host who quits tells the guests': async (t) => {
      const { ana, bob } = await game(t);
      await ana.locator('.quit-button').click();
      await ana.locator('dialog.quit[open] .secondary').click();
      await bob.getByText('The host ended the game.').waitFor();
      await button(bob, 'Continue').click();
      await button(bob, 'Start game').waitFor();
    },

    'a host looking elsewhere is notified of who comes, once they allow it, but not of a new name': async (t) => {
      const come = network(t);
      const ana = await come('Ana');
      await ana.evaluate(fakeNotifications, false);
      const link = await invite(ana);
      await ana.waitForFunction(() => Notification.permission === 'granted');
      await look(ana, true);
      const bob = await come('Bob', link);
      await people(ana, 'Ana', 'Bob');
      await look(ana, false);
      await button(bob, 'Change name').click();
      await bob.getByLabel('Your name').fill('Rui');
      await button(bob, 'Continue').click();
      await people(ana, 'Ana', 'Rui');
      await come('Cris', link);
      await people(ana, 'Ana', 'Rui', 'Cris');
      assert.deepEqual(await notified(ana), ['Cris joined your table']);
    },

    'guests looking elsewhere are notified when the host starts the game, but not when the host comes back, nor of the next game': async (t) => {
      const come = network(t);
      const ana = await come('Ana');
      const link = await invite(ana);
      const bob = await come('Bob', link, (context) => context.addInitScript(fakeNotifications, true));
      await people(bob, 'Ana', 'Bob');
      assert.equal(await bob.evaluate(() => Notification.permission), 'default');
      await bob.evaluate(() => document.body.click());
      await bob.waitForFunction(() => Notification.permission === 'granted');
      await look(bob, false);
      await button(ana, 'Start game').click();
      await Promise.all([hand(ana), hand(bob)]);
      assert.deepEqual(await notified(bob), ['Game started']);
      await ana.reload();
      await Promise.all([hand(ana), resumed(bob)]);
      await playDeal([ana, bob]);
      await button(ana, 'New game').click();
      await Promise.all([hand(ana), hand(bob)]);
      assert.deepEqual(await notified(bob), ['Game started']);
    },

    'who comes during a game and looks elsewhere is notified when it ends': async (t) => {
      const { come, ana, bob, link } = await game(t);
      const cris = await come('Cris', link, (context) => context.addInitScript(fakeNotifications, false));
      await cris.getByText('A game is being played', { exact: false }).waitFor();
      await cris.waitForFunction(() => Notification.permission === 'granted');
      await look(cris, false);
      await bob.goto('about:blank');
      await paused(ana);
      await button(ana, CANCEL).click();
      await people(cris, 'Ana', 'Cris');
      assert.deepEqual(await notified(cris), ['Game ended']);
    },

    'in the lobby, all see who changes their name, host or guest, and so does the game': async (t) => {
      const come = network(t);
      const ana = await come('Ana');
      const bob = await come('Bob', await invite(ana));
      await people(ana, 'Ana', 'Bob');
      await people(bob, 'Ana', 'Bob');
      for (const [page, name] of [[ana, 'Eva'], [bob, 'Rui']]) {
        await button(page, 'Change name').click();
        await page.getByLabel('Your name').fill(name);
        await button(page, 'Continue').click();
      }
      for (const page of [ana, bob]) await people(page, 'Eva', 'Rui');
      await button(ana, 'Start game').click();
      await ana.locator('.seat p').getByText('Rui').waitFor();
      await bob.locator('.seat p').getByText('Eva').waitFor();
    },

    'when the host leaves the lobby, the guests wait until one opens a table, and join it': async (t) => {
      const come = network(t);
      const ana = await come('Ana');
      const link = await invite(ana);
      const guests = [await come('Bob', link), await come('Cris', link), await come('Dani', link)];
      await people(ana, 'Ana', 'Bob', 'Cris', 'Dani');
      await ana.goto('about:blank');
      await Promise.all(guests.map((page) => button(page, 'Open a new table').waitFor()));
      await button(guests[0], 'Open a new table').click();
      await Promise.all(guests.map((page) => people(page, 'Bob', 'Cris', 'Dani')));
      await button(guests[0], 'Start game').waitFor();
    },

    'two guests who open a table at once end up at the same one': async (t) => {
      const come = network(t);
      const ana = await come('Ana');
      const link = await invite(ana);
      const guests = [await come('Bob', link), await come('Cris', link)];
      await people(ana, 'Ana', 'Bob', 'Cris');
      await ana.goto('about:blank');
      await Promise.all(guests.map((page) => button(page, 'Open a new table').waitFor()));
      // If one is quicker, the other is at their table before they can click.
      await Promise.all(guests.map((page) => Promise.race([button(page, 'Open a new table').click(), people(page, 'Bob', 'Cris')])));
      await Promise.all(guests.map((page) => people(page, 'Bob', 'Cris')));
    },

    'a link leads to the table even if its host is now a guest there': async (t) => {
      const come = network(t);
      const ana = await come('Ana');
      const link = await invite(ana);
      const bob = await come('Bob', link);
      await people(ana, 'Ana', 'Bob');
      await ana.goto('about:blank');
      await button(bob, 'Open a new table').click();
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
