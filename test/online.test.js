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
 * @returns A way for people to go to the tables, by name or, with a link, to one of them, without giving it.
 */
const network = (t, passes) => {
  const connect = relay(passes);
  return async (name, link) => {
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
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    t.after(() => assert.deepEqual(errors, [], name));
    await page.goto(link ?? SITE);
    if (link) return page;
    await page.getByLabel('Your name').fill(name);
    await page.getByLabel('Your name').press('Enter');
    await button(page, 'Play with friends').click();
    return page;
  };
};

/** Waits for the table to have exactly these people. */
const people = (page, ...names) =>
  page.waitForFunction((expected) => {
    const shown = [...document.querySelectorAll('.players .place:not(.computer) .who')].map((who) => who.textContent);
    return shown.sort().join() === expected;
  }, names.sort().join());

const open = (page) => button(page, 'Open new table').click();
const enter = (page, host) => button(page, `Join ${host}'s table`).click();

/** Writes to everyone at the table, opening the chat if it is closed. */
const write = async (page, text) => {
  if (!(await page.locator('.chat').isVisible())) await page.locator('.chat-button').click();
  await page.getByLabel('Message').fill(text);
  await button(page, 'Send').click();
};

/** All of them say that they are ready. */
const ready = (...pages) => Promise.all(pages.map((page) => button(page, "I'm ready").click()));

const TO_LOBBY = 'Back to the table';
const quit = async (page) => {
  await page.locator('.quit-button').click();
  await page.locator('dialog.quit[open] .secondary').click();
};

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

/** People at a table that the first of them opened. With more than two, the first plays with the second. */
const together = async (t, names, passes) => {
  const come = network(t, passes);
  const pages = await Promise.all(names.map((name) => come(name)));
  await open(pages[0]);
  for (const page of pages.slice(1)) await enter(page, names[0]);
  await Promise.all(pages.map((page) => people(page, ...names)));
  // They are already, unless another came first.
  const choose = button(pages[0], `Pair with ${names[1]}`);
  if (names.length > 2 && (await choose.isVisible())) await choose.click();
  return { come, pages };
};

/** A game for 2, of a host and a guest. */
const game = async (t) => {
  const { come, pages } = await together(t, ['Ana', 'Bob']);
  const [ana, bob] = pages;
  await ready(ana, bob);
  await Promise.all([hand(ana), hand(bob)]);
  return { come, ana, bob, host: ana, guest: bob };
};

/** Whoever is to choose the trump has it turned up. */
const turnUp = async (pages) => {
  const chooser = await Promise.any(pages.map((page) => button(page, 'Turn up').waitFor().then(() => page)));
  await button(chooser, 'Turn up').click();
};

// They mostly wait for time to pass, so they do so together.
test('online', { concurrency: 4 }, async (t) => {
  const scenarios = {
    'a game goes on after either reloads': async (t) => {
      const { ana, bob } = await game(t);
      for (const page of [ana, bob, ana]) {
        await page.reload();
        await Promise.all([hand(ana), hand(bob)]);
        await Promise.all([resumed(ana), resumed(bob)]);
      }
    },

    'two people play a whole deal, neither having the cards of the other': async (t) => {
      const { ana, bob, host } = await game(t);
      const kept = await host.evaluate(() => JSON.stringify({ ...localStorage }));
      assert.ok(!/rank/.test(kept), 'what the host keeps names no card');
      await playDeal([ana, bob]);
      const [hers, his] = await Promise.all([ana, bob].map(async (page) => (await page.locator('.result h2').textContent()).match(/\d+/g).map(Number).sort()));
      assert.deepEqual(hers, his);
      const games = async (page) => (await page.locator('.scoreboard td').allTextContents()).join();
      const won = await games(ana);
      await button(ana, 'New game').click();
      await bob.getByText('Ready: Ana').waitFor();
      await ana.getByText('Waiting for Bob').waitFor();
      await button(bob, 'New game').click();
      await Promise.all([hand(ana), hand(bob)]);
      // Each sees their own first.
      assert.deepEqual([await games(ana), await games(bob)], [won, won.split(',').reverse().join()]);
    },

    'four people play a deal of Bisca Mineira, though two reload while they shuffle': async (t) => {
      const { pages } = await together(t, ['Ana', 'Bob', 'Cris', 'Dani']);
      await ready(...pages);
      // Their browsers shuffle as soon as the table is laid, with animations or not.
      await pages[0].locator('.undealt').waitFor();
      await Promise.all([pages[0].reload(), pages[1].reload()]);
      await turnUp(pages);
      await Promise.all(pages.map(hand));
      await Promise.all(pages.map(resumed));
      await playDeal(pages);
    },

    'three people play a deal of Bisca Mineira with the computer, whose partner reloads and has its cards': async (t) => {
      const { pages } = await together(t, ['Ana', 'Bob', 'Cris']);
      await ready(...pages);
      await turnUp(pages);
      await Promise.all(pages.map(hand));
      const seats = (page) => page.evaluate(() => Object.entries(localStorage).flatMap(([key, value]) => {
        if (key.startsWith('bisca:deal:')) return JSON.parse(value).deals.map(({ seat }) => seat);
        return key.startsWith('bisca:hosted:') ? JSON.parse(value).session.deals.map(({ seat }) => seat) : [];
      }));
      const all = await Promise.all(pages.map(seats));
      assert.deepEqual(all.flat().sort(), [0, 1, 2, 3]);
      const partner = pages[all.findIndex((some) => some.length === 2)];
      await partner.reload();
      await Promise.all(pages.map(hand));
      await Promise.all(pages.map(resumed));
      await playDeal(pages);
    },

    'all are in pairs, which anyone can change until someone is ready, for all to see': async (t) => {
      const { pages } = await together(t, ['Ana', 'Bob', 'Cris', 'Dani']);
      const [ana, bob, , dani] = pages;
      await ready(bob);
      await ana.locator('.players .ready').waitFor();
      await dani.getByText('The pairs are set while someone is ready.').waitFor();
      assert.equal(await dani.getByRole('button', { name: /^Pair with/ }).count(), 0);
      await button(bob, "I'm not ready").click();
      await button(dani, 'Pair with Ana').click();
      const paired = (page, ...pairs) => page.waitForFunction((expected) => {
        const names = (sides) => sides.map((side) => document.querySelector(`.place.${side} .who`)?.textContent).sort().join();
        const shown = [names(['top', 'bottom']), names(['left', 'right'])];
        return shown.join(' / ') === expected && !document.querySelector('.players .ready');
      }, pairs.join(' / '));
      await Promise.all([paired(ana, 'Ana,Dani', 'Bob,Cris'), paired(bob, 'Bob,Cris', 'Ana,Dani')]);
      await button(bob, 'Leave').click();
      await Promise.all([paired(ana, 'Ana,Dani', 'Computer,Cris'), paired(dani, 'Ana,Dani', 'Computer,Cris')]);
      await button(ana, 'Pair with Computer').click();
      await Promise.all([paired(ana, 'Ana,Computer', 'Cris,Dani'), paired(dani, 'Cris,Dani', 'Ana,Computer')]);
    },

    'a table is listed until it closes, which its people are told, and nobody joins a game': async (t) => {
      const { come, pages } = await together(t, ['Ana', 'Bob']);
      const [ana, bob] = pages;
      const cris = await come('Cris');
      await cris.locator('.tables').getByText('2 of 4 players').waitFor();
      await ready(ana, bob);
      await cris.locator('.tables').getByText('Playing').waitFor();
      assert.equal(await button(cris, "Join Ana's table").count(), 0);
      const link = ana.url();
      const dani = await come('Dani', link);
      await dani.getByLabel('Your name').fill('Dani');
      await dani.getByLabel('Your name').press('Enter');
      await dani.getByText("Ana's table is already playing.").waitFor();
      await quit(bob);
      await enter(cris, 'Ana');
      await people(ana, 'Ana', 'Cris');
      // It is hers, and someone is at it.
      await button(ana, 'Leave').click();
      await button(ana, 'Stay').click();
      await people(cris, 'Ana', 'Cris');
      await button(ana, 'Leave').click();
      await button(ana, 'Close the table').click();
      await cris.getByText('Ana left, so the table is closed.').waitFor();
      await bob.locator('.tables').waitFor({ state: 'detached' });
      // It can start over, with any of them.
      await open(cris);
      await enter(ana, 'Cris');
      await ready(ana, cris);
      await Promise.all([hand(ana), hand(cris)]);
    },

    'the link of a table leads to it, once they give a name, or waits for it to be there': async (t) => {
      const come = network(t);
      const ana = await come('Ana');
      await open(ana);
      const link = ana.url();
      await ana.goto('about:blank');
      const bob = await come('Bob', link);
      await bob.getByLabel('Your name').fill('Bob');
      await bob.getByLabel('Your name').press('Enter');
      await bob.getByText('This table is not open right now.').waitFor();
      await ana.goto(link);
      await Promise.all([ana, bob].map((page) => people(page, 'Ana', 'Bob')));
      assert.equal(await bob.getByLabel('Your name').count(), 0);
      await ready(ana, bob);
      await Promise.all([hand(ana), hand(bob)]);
    },

    'going back from a table leaves it, but asks first during a game': async (t) => {
      const { ana, bob } = await game(t);
      const table = bob.url();
      await bob.goBack();
      await bob.locator('dialog.quit[open]').waitFor();
      assert.equal(bob.url(), table);
      await button(bob, 'Keep playing').click();
      await hand(bob);
      await bob.goBack();
      await bob.locator('dialog.quit[open] .secondary').click();
      await enter(bob, 'Ana');
      await people(ana, 'Ana', 'Bob');
      await bob.goBack();
      await people(ana, 'Ana');
      await button(bob, "Join Ana's table").waitFor();
    },

    'going back to the first screen asks whoever plays, or has friends at their table, and leaves it otherwise': async (t) => {
      const { ana, bob } = await game(t);
      for (const page of [bob, ana]) {
        // It is the one before the tables, as Back held down shows.
        await page.evaluate(() => history.go(-2));
        await page.locator('dialog.quit[open]').waitFor();
        await button(page, 'Keep playing').click();
      }
      await quit(bob);
      await enter(bob, 'Ana');
      await people(ana, 'Ana', 'Bob');
      // The list is no longer before the table.
      await ana.goBack();
      await button(ana, 'Stay').click();
      await people(bob, 'Ana', 'Bob');
      await bob.evaluate(() => (location.hash = ''));
      await button(bob, 'Play against the computer').waitFor();
      await people(ana, 'Ana');
    },

    'who has no internet is told, and sees the tables once it is back': async (t) => {
      const come = network(t);
      const [ana, bob] = await Promise.all([come('Ana'), come('Bob')]);
      await open(ana);
      await button(bob, "Join Ana's table").waitFor();
      await bob.context().setOffline(true);
      await bob.getByText('No internet').waitFor();
      assert.equal(await button(bob, 'Open new table').count(), 0);
      await bob.context().setOffline(false);
      await enter(bob, 'Ana');
      await people(ana, 'Ana', 'Bob');
    },

    'a link that can be neither shared nor copied is shown': async (t) => {
      const ana = await network(t)('Ana');
      await open(ana);
      await ana.evaluate(() => {
        navigator.share = undefined;
        navigator.clipboard.writeText = () => Promise.reject(new Error('not allowed'));
      });
      await button(ana, 'Invite friends').click();
      assert.equal(await ana.getByLabel('Copy this link').inputValue(), ana.url());
    },

    'a fourth person takes the place of the computer, and all say again that they are ready': async (t) => {
      const { come, pages } = await together(t, ['Ana', 'Bob', 'Cris']);
      const dani = await come('Dani');
      await ready(...pages.slice(1));
      await enter(dani, 'Ana');
      const four = [...pages, dani];
      await Promise.all(four.map((page) => people(page, 'Ana', 'Bob', 'Cris', 'Dani')));
      await button(dani, 'Pair with Bob').click();
      await ready(...four);
      await Promise.all(four.map((page) => page.locator('.undealt').waitFor()));
    },

    'asking to quit takes the place of the pause, whichever comes first': async (t) => {
      const { pages } = await together(t, ['Ana', 'Bob']);
      await ready(...pages);
      await Promise.all(pages.map(hand));
      const [ana, bob] = pages;
      const paused = ana.locator('.paused');
      await ana.locator('.quit-button').click();
      await bob.goto('about:blank');
      await paused.waitFor({ state: 'attached' });
      assert.equal(await paused.isVisible(), false);
      await button(ana, 'Keep playing').click();
      await paused.waitFor();
      await ana.locator('.quit-button').click();
      await paused.waitFor({ state: 'hidden' });
      await button(ana, 'Keep playing').click();
      await button(ana, TO_LOBBY).click();
      await people(ana, 'Ana');
    },

    'once all are ready, all see that it is about to start, and can still stop it': async (t) => {
      const { pages } = await together(t, ['Ana', 'Bob']);
      const [ana, bob] = pages;
      await ready(ana);
      await bob.locator('.players .ready').waitFor();
      await ready(bob);
      await Promise.all(pages.map((page) => page.getByText('Starts in').waitFor()));
      await button(ana, "I'm not ready").click();
      await Promise.all(pages.map((page) => page.getByText('Starts in').waitFor({ state: 'detached' })));
      assert.equal(await bob.locator('.play-card').count(), 0);
      await ready(ana);
      await Promise.all(pages.map(hand));
    },

    'two guests who cannot reach each other are told, once they are to play': async (t) => {
      const apart = ['Bob', 'Cris'];
      const { pages } = await together(t, ['Ana', ...apart], (from, to) => from === to || !(apart.includes(from) && apart.includes(to)));
      await ready(...pages);
      await Promise.all(pages.map((page) => page.locator('.paused').getByText('cannot reach each other').waitFor()));
      await button(pages[1], TO_LOBBY).click();
      await people(pages[0], 'Ana', 'Bob', 'Cris');
    },

    'a guest whose browser is full goes on': async (t) => {
      const { pages } = await together(t, ['Ana', 'Bob']);
      for (const page of pages) {
        await page.evaluate(() => {
          const save = Storage.prototype.setItem;
          Storage.prototype.setItem = function (key, value) {
            if (key.startsWith('bisca:deal:')) throw new DOMException('full', 'QuotaExceededError');
            save.call(this, key, value);
          };
        });
      }
      await ready(...pages);
      await playDeal(pages);
    },

    'guests refuse a deal for which the host makes up a score': async (t) => {
      const { pages } = await together(t, ['Ana', 'Bob', 'Cris']);
      await ready(...pages);
      await Promise.all(pages.map((page) => page.locator('.undealt').waitFor()));
      const [host] = pages;
      // As a host who starts another deal, with 3 points for their team.
      await makeUpScore(host, [3, 0]);
      await host.reload();
      await Promise.all(pages.map((page) => page.getByText('This deal cannot start').waitFor()));
      await button(host, TO_LOBBY).click();
      await people(host, 'Ana', 'Bob', 'Cris');
    },

    'a guest without a copy of the last deal takes its score, having nothing to check it with': async (t) => {
      const { host, guest } = await game(t);
      // A next deal, with 3 points for the host.
      await makeUpScore(host, [3, 0]);
      // The guest's copy is lost, as when their storage was full.
      await guest.evaluate(() => {
        for (const key of Object.keys(localStorage)) if (key.startsWith('bisca:deal:')) localStorage.removeItem(key);
        Storage.prototype.setItem = () => {};
      });
      await Promise.all([host.reload(), guest.reload()]);
      await Promise.all([hand(host), hand(guest)]);
    },

    'a deal that cannot go on is dealt again at once, with nothing to say': async (t) => {
      const { host, guest } = await game(t);
      const shown = [];
      await host.exposeFunction('seen', (text) => shown.push(text));
      await host.evaluate(() => new MutationObserver(() => document.querySelector('.paused') && window.seen(document.querySelector('.paused p').textContent)).observe(document.body, { childList: true, subtree: true }));
      // Without their copy, their keys are lost.
      await guest.evaluate(() => {
        for (const key of Object.keys(localStorage)) if (key.startsWith('bisca:deal:')) localStorage.removeItem(key);
      });
      await guest.reload();
      // Without it, they have no cards until the new deal.
      await Promise.all([hand(host), hand(guest)]);
      // They are only waited for while they reload.
      assert.deepEqual(shown.filter((text) => !/^Waiting for \w+ to come back$/.test(text)), []);
    },

    'if someone does not come back within a minute, the game ends': async (t) => {
      const { ana, bob } = await game(t);
      await bob.goto('about:blank');
      await paused(ana);
      await ana.locator('.paused').getByText('The game ends in').waitFor();
      await ana.getByText('Bob left, so the game ended.').waitFor({ timeout: 90_000 });
      await people(ana, 'Ana');
      await bob.goto(`${SITE}#tables`);
      await enter(bob, 'Ana');
      await people(ana, 'Ana', 'Bob');
    },

    'if the host does not come back within a minute, the table closes': async (t) => {
      const { ana, bob } = await game(t);
      await ana.goto('about:blank');
      await paused(bob);
      await bob.getByText('Ana left, so the table is closed.').waitFor({ timeout: 90_000 });
      await ana.goto(`${SITE}#tables`);
      await open(ana);
      await enter(bob, 'Ana');
      await people(ana, 'Ana', 'Bob');
    },

    'who closes the page during a game has it back from the first screen': async (t) => {
      const { ana, bob } = await game(t);
      for (const page of [ana, bob]) {
        await page.goto('about:blank');
        await page.goto(SITE);
        await Promise.all([hand(ana), hand(bob)]);
      }
      await Promise.all([resumed(ana), resumed(bob)]);
    },

    'who reloads at the table is back there, host or guest': async (t) => {
      const { pages } = await together(t, ['Ana', 'Bob']);
      for (const page of pages) {
        await page.reload();
        await Promise.all(pages.map((each) => people(each, 'Ana', 'Bob')));
      }
      await ready(...pages);
      await Promise.all(pages.map(hand));
    },

    'whoever quits ends the game for all, who are told, and stay at the table unless it was theirs': async (t) => {
      const { pages } = await together(t, ['Ana', 'Bob', 'Cris', 'Dani']);
      const [ana, bob, cris, dani] = pages;
      await ready(...pages);
      await Promise.all(pages.map((each) => each.locator('.undealt').waitFor()));
      await quit(bob);
      await button(bob, 'Open new table').waitFor();
      for (const page of [ana, cris, dani]) {
        await people(page, 'Ana', 'Cris', 'Dani');
        await page.getByText('Bob left, so the game ended.').waitFor();
      }
      await button(cris, 'Pair with Ana').click();
      await ready(ana, cris, dani);
      await Promise.all([ana, cris, dani].map((each) => each.locator('.undealt').waitFor()));
      await quit(ana);
      for (const page of [cris, dani]) await page.getByText('Ana left, so the table is closed.').waitFor();
    },

    'a guest who reloads at once is not shown as gone': async (t) => {
      const { host, guest } = await game(t);
      let shown = false;
      await host.exposeFunction('paused', () => (shown = true));
      await host.evaluate(() => new MutationObserver(() => document.querySelector('.paused') && window.paused()).observe(document.body, { childList: true, subtree: true }));
      await guest.reload();
      await hand(guest);
      await host.waitForTimeout(500);
      assert.equal(shown, false);
    },

    'whoever turns on their microphone is heard at their table alone, by who comes later too': async (t) => {
      const come = network(t);
      const [ana, bob, cris] = await Promise.all(['Ana', 'Bob', 'Cris'].map((name) => come(name)));
      await open(ana);
      await enter(bob, 'Ana');
      const hears = (page, voices = 1) => page.waitForFunction((n) => [...document.querySelectorAll('audio')].filter((audio) => audio.srcObject?.getAudioTracks().some((track) => track.readyState === 'live' && !track.muted)).length === n, voices);
      await button(ana, 'Turn on your microphone').click();
      await button(ana, 'Turn off your microphone').waitFor();
      await hears(bob);
      await write(ana, 'Only for Bob');
      await bob.locator('.chat-preview').waitFor();
      await ana.keyboard.press('Escape');
      // Cris is connected to them all the same.
      await cris.waitForTimeout(500);
      await hears(cris, 0);
      await enter(cris, 'Ana');
      await hears(cris);
      await button(cris, 'Chat').click();
      assert.equal(await cris.locator('.chat li').count(), 0);
      await button(bob, 'Leave').click();
      await hears(bob, 0);
      await open(bob);
      await button(bob, 'Chat').click();
      assert.equal(await bob.locator('.chat li').count(), 0, 'what was said there stays there');
    },

    'what someone writes shows at once to the others, and is counted until read': async (t) => {
      const come = network(t);
      const ana = await come('Ana');
      await open(ana);
      // Nobody would read it yet. On a phone, the chat fills the screen.
      await ana.setViewportSize({ width: 390, height: 844 });
      await button(ana, 'Chat').click();
      await ana.getByText('Nobody else is here to read you.').waitFor();
      await ana.getByLabel('Message').fill('Hello?');
      assert.ok(await button(ana, 'Send').isDisabled());
      const { x, y, width, height } = await ana.locator('.chat').boundingBox();
      assert.deepEqual([x, y, width, height], [8, 8, 374, 828]);
      const bob = await come('Bob');
      await enter(bob, 'Ana');
      await people(bob, 'Ana', 'Bob');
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
    },

    'the chat fills a phone, but for its keyboard, only a corner of a larger one, and a side of the largest': async (t) => {
      const ana = await network(t)('Ana');
      await open(ana);
      await button(ana, 'Chat').click();
      // The last two, as a phone's browser makes the page shorter for a keyboard.
      for (const [width, height, chatWidth, chatHeight] of [
        [768, 1024, 320, 416],
        [360, 640, 344, 624],
        [740, 360, 724, 344],
        [360, 340, 344, 324],
        [740, 150, 724, 134],
      ]) {
        await ana.setViewportSize({ width, height });
        assert.deepEqual(await ana.locator('.chat').boundingBox(), { x: 8, y: 8, width: chatWidth, height: chatHeight });
      }
      await ana.setViewportSize({ width: 1280, height: 800 });
      await ana.locator('.chat.beside').waitFor();
      assert.deepEqual(await ana.locator('.chat').boundingBox(), { x: 960, y: 0, width: 320, height: 800 });
    },

    'the chat keeps the focus while open, and what one was writing once closed': async (t) => {
      const ana = await network(t)('Ana');
      await open(ana);
      // Where it is over the page.
      await ana.setViewportSize({ width: 800, height: 900 });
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
      await ana.mouse.click(700, 800);
      await ana.locator('.chat').waitFor({ state: 'hidden' });
    },

    'on a large screen, the chat is beside the table, which is played at meanwhile': async (t) => {
      const come = network(t);
      const [ana, bob] = await Promise.all(['Ana', 'Bob'].map((name) => come(name)));
      await open(ana);
      await enter(bob, 'Ana');
      await ana.setViewportSize({ width: 1280, height: 800 });
      await button(ana, 'Chat').click();
      await ready(ana, bob);
      await hand(ana);
      const table = () => ana.locator('.table').boundingBox();
      assert.equal((await table()).width, 1280 - 320);
      // The game is played with the chat still there.
      await playDeal([ana, bob]);
      assert.ok(await ana.locator('.chat').isVisible());
      await write(bob, 'Nice');
      await ana.locator('.chat li').getByText('Nice').waitFor();
      await ana.getByLabel('Message').focus();
      await ana.keyboard.press('Escape');
      await ana.locator('.chat').waitFor({ state: 'hidden' });
      assert.equal((await table()).width, 1280);
    },

    'nobody comes to a table, nor opens one, before giving a name, which nothing is offered for': async (t) => {
      const come = network(t);
      const ana = await come('Ana');
      await open(ana);
      const bob = await come('Bob', ana.url());
      const field = bob.getByLabel('Your name');
      assert.equal(await field.getAttribute('autocomplete'), 'off');
      assert.ok(await field.evaluate((each) => each === document.activeElement));
      assert.ok(await button(bob, 'Continue').isDisabled());
      await bob.keyboard.type('   ');
      assert.ok(await button(bob, 'Continue').isDisabled());
      await people(ana, 'Ana');
      await button(bob, 'Back').click();
      await button(bob, 'Play with friends').click();
      assert.equal(await button(bob, 'Open new table').count(), 0);
      await field.fill('Bob');
      await button(bob, 'Continue').click();
      await enter(bob, 'Ana');
      await people(ana, 'Ana', 'Bob');
    },

    'the tables and their people fit every screen': async (t) => {
      const names = ['Maximiliana Wxyz', 'Bartholomew Wxyz', 'Cris', 'Dani', 'Eva'];
      const come = network(t);
      const pages = await Promise.all(names.map((name) => come(name)));
      const [host, guest, cris, dani, eva] = pages;
      await open(host);
      await open(dani);
      await enter(guest, names[0]);
      await enter(cris, names[0]);
      await eva.locator('.tables li').nth(1).waitFor();
      const link = host.url();
      const last = await come('Guest', link);
      await last.getByLabel('Your name').fill('Guest');
      await last.getByLabel('Your name').press('Enter');
      await people(last, ...names.slice(0, 3), 'Guest');
      const fit = async (page) => {
        for (const [width, height] of [[320, 568], [568, 320], [844, 390], [360, 640], [1280, 800]]) {
          await page.setViewportSize({ width, height });
          const outside = await page.evaluate(() => [...document.querySelectorAll('.setup *')].filter((each) => {
            const { left, right, top, bottom } = each.getBoundingClientRect();
            return left < 0 || right > innerWidth || top < 0 || bottom > innerHeight;
          }).map((each) => each.outerHTML.slice(0, 80)));
          assert.deepEqual(outside, [], `${width} x ${height}`);
          const unreadable = await page.evaluate(() => {
            const all = [...document.querySelectorAll('.place > *, .middle > *')].map((each) => ({ each, box: each.getBoundingClientRect() }));
            const covered = ({ each, box }) => all.some(({ each: other, box: b }) =>
              other.parentElement !== each.parentElement && box.left < b.right && b.left < box.right && box.top < b.bottom && b.top < box.bottom);
            const cut = ({ each }) => [...each.querySelectorAll('.who, small')].some((words) =>
              words.scrollWidth > words.clientWidth || words.scrollHeight > words.clientHeight + 1);
            return all.filter((one) => covered(one) || cut(one)).map(({ each }) => each.textContent);
          });
          assert.deepEqual(unreadable, [], `cut, or over another, at ${width} x ${height}`);
        }
      };
      for (const page of [last, eva]) await fit(page);
      await button(host, 'Pair with Cris').click();
      await last.locator('.place.top').getByText(names[1]).waitFor();
      for (const page of [host, last]) await fit(page);
    },
  };
  await Promise.all(Object.entries(scenarios).map(([name, scenario]) => t.test(name, scenario)));
});

// Once the others are over: in Playwright's Firefox, whoever drags takes the clicks of every page.
test('the edge of the chat beside the table moves', async (t) => {
  const ana = await network(t)('Ana');
  await open(ana);
  await ana.setViewportSize({ width: 1280, height: 800 });
  await button(ana, 'Chat').click();
  const shares = async (/** @type {number} */ width) => {
    await ana.waitForFunction((w) => document.querySelector('.chat').getBoundingClientRect().width === w, width);
    assert.equal((await ana.locator('#app').boundingBox()).width, 1280 - width);
  };
  await shares(320);
  const { x, y, height } = await ana.locator('.chat-edge').boundingBox();
  await ana.mouse.move(x + 4, y + height / 2);
  await ana.mouse.down();
  await ana.mouse.move(880, 300, { steps: 4 });
  await ana.mouse.up();
  await shares(400);
  // No further than leaves room for the table.
  await ana.locator('.chat-edge').focus();
  for (let i = 0; i < 10; i++) await ana.keyboard.press('ArrowLeft');
  await shares(512);
  await ana.keyboard.press('ArrowRight');
  await shares(496);
});
