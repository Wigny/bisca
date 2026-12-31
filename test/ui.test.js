// The page in a real browser: that what is on the screen can be clicked, where
// one element may cover another. The rules are tested without it, elsewhere.
// It opens the built site, in dist/, so build it first, as npm test does. It needs Chrome, or the Chromium at CHROMIUM_PATH, and no network.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname } from 'node:path';
import { quickCard } from '../src/game/bot.js';
import { HOST, Session } from '../src/online/session.js';
import { Card, Game, makeDeck, shuffle } from '../src/game/rules.js';
import { thrown } from '../src/ui/throw.js';
import { talk } from './dealing.js';
import { SITE, TYPES, button, launch, serve } from './browser.js';

// i18n.js reads the browser's language when loaded.
globalThis.document ??= { documentElement: {} };
const { dictionaries } = await import('../src/ui/i18n.js');

const SIZES = [
  ['a phone', { width: 360, height: 640 }],
  ['a phone on its side', { width: 844, height: 390 }],
  ['a computer', { width: 1280, height: 800 }],
];

let browser;
before(async () => {
  browser = await launch();
});
after(() => browser?.close());

/**
 * Opens the page, with everything it loads coming from the built site.
 * @param {import('node:test').TestContext} t
 * @param {{ width: number, height: number }} viewport
 * @param {Session} [session] A game to resume, as if this browser had hosted it.
 * @param {'reduce' | 'no-preference'} [reducedMotion] Cards fly only without it.
 */
const open = async (t, viewport, session, reducedMotion = 'reduce') => {
  const context = await browser.newContext({ viewport, locale: 'en-US', reducedMotion, serviceWorkers: 'block' });
  t.after(() => context.close());
  context.setDefaultTimeout(5000);
  await context.route('**/*', (route) => route.abort());
  await context.route(`${SITE}**`, serve);
  // The relays through which friends connect: they never answer.
  await context.routeWebSocket(/.*/, () => {});
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));
  if (session) {
    await context.addInitScript((hosted) => {
      if (localStorage.getItem('bisca:name')) return;
      localStorage.setItem('bisca:name', 'Ana');
      localStorage.setItem('bisca:hosted:/', hosted);
    }, JSON.stringify({ session, at: Date.now() }));
  }
  await page.goto(SITE);
  return page;
};

/** A game of the host against a bot, with only the host's last card left to play. */
const almostOver = () => {
  const session = new Session('Ana');
  session.seats = [{ id: HOST, name: 'Ana' }, null];
  // With the last seat dealing the host leads.
  session.newDeal(1, [0, 0]);
  const { game } = session;
  while (game.hands[0].length > 1 || game.turn !== 0) game.play(game.turn, quickCard(game.viewFor(game.turn)));
  return session;
};

/**
 * A deal of Bisca Mineira, dealt, with bots in all the other seats, for one page to
 * have it all. Nobody can start one like it.
 */
const mineira = async (dealer = 3) => {
  const session = new Session('Ana');
  session.seats = [{ id: HOST, name: 'Ana' }, null, null, null];
  session.newDeal(dealer, [0, 0]);
  await talk(session.deals);
  session.deals[(dealer + 1) % 4].chooseTrump(false);
  await talk(session.deals);
  return session;
};

/** Deals again, for the host to lead and the bot to take the trick whatever they play: it has only trumps, and they none. */
const beatenAtOnce = (session) => {
  const trumps = ['A', '7', 'K'].map((rank) => new Card(rank, '♠'));
  const last = new Card('2', '♠');
  const others = makeDeck().filter((card) => card.suit !== '♠');
  const rest = makeDeck().filter((card) => card.suit === '♠' && ![...trumps, last].some((c) => c.equals(card)));
  const hands = trumps.flatMap((trump, i) => [others[i], trump]);
  session.own = new Game(2, 1, [...hands, ...others.slice(3), ...rest, last]);
  return session;
};

/** The same, with only the host's last card left to play. */
const mineiraAlmostOver = async () => {
  const session = await mineira();
  const { shared, deals } = session;
  while (shared.game.hands[0].length > 1 || shared.game.turn !== 0) {
    if (shared.over) return mineiraAlmostOver(); // A match can be won mid-deal.
    const deal = deals[shared.game.turn];
    deal.play(quickCard(deal.view));
    await talk(deals);
  }
  return session;
};

/** Made only once, as they take a while. */
const once = (make) => {
  let made;
  return () => (made ??= make());
};
const dealtMineira = once(() => mineira());
const lastOfMineira = once(mineiraAlmostOver);

/** @param {import('playwright-core').Page} page Its game has only the viewer's last card left. */
const finish = async (page) => {
  await page.locator('.play-card').click();
  await page.locator('.next').waitFor();
};

test('goes on when there is no room left to save the game', async (t) => {
  const session = new Session('Ana');
  session.seats = [{ id: HOST, name: 'Ana' }, null];
  session.newDeal(1, [0, 0]);
  const page = await open(t, SIZES[0][1], session);
  await page.locator('.play-card').first().waitFor();
  await page.evaluate(() => {
    const save = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('bisca:hosted:')) throw new DOMException(`no room for ${key}`, 'QuotaExceededError');
      save.call(this, key, value);
    };
  });
  await page.locator('.play-card:enabled:not([aria-disabled])').first().click();
  await page.locator('.trick .play').first().waitFor();
  // What was kept before is no longer there, rather than an older game.
  assert.equal(await page.evaluate(() => localStorage.getItem('bisca:hosted:/')), null);
});

test('says why the Ace of trumps may not be played only once it is tried', async (t) => {
  // Ana leads a knocked deal, hearts trumps, with the Ace of trumps and not the 7.
  const has = (game, rank) => game.hands[0].some((card) => card.rank === rank && card.suit === '♥');
  let session;
  do {
    session = new Session('Ana');
    session.seats = [{ id: HOST, name: 'Ana' }, null, null, null];
    session.newDeal(3, [0, 0]);
    session.shared.chooseTrump(true);
    await talk(session.deals);
  } while (!has(session.shared.game, 'A') || has(session.shared.game, '7'));
  const page = await open(t, SIZES[0][1], session);
  const ace = page.locator('.play-card[aria-disabled]');
  await ace.waitFor();
  const reason = page.getByText('The Ace of trumps must wait for the 7');
  assert.equal(await reason.count(), 0);
  // Playwright does not click what is marked as disabled; a person can.
  await ace.click({ force: true });
  await reason.waitFor();
  assert.equal(await page.locator('.play-card').count(), 3, 'not played');
  await page.locator('.play-card:not(:disabled, [aria-disabled])').first().click();
  await reason.waitFor({ state: 'detached' });
});

test('takes no card for one that may not be played while the deal goes out', async (t) => {
  const session = new Session('Ana');
  session.seats = [{ id: HOST, name: 'Ana' }, null, null, null];
  session.newDeal(3, [0, 0]);
  const page = await open(t, SIZES[0][1], session, 'no-preference');
  await button(page, 'Turn up').click();
  await page.locator('.play-card').first().waitFor();
  // Nobody may play before the trump card is turned up, and nothing says why but the deal itself.
  assert.equal(await page.locator('.play-card:not(:disabled, [aria-disabled])').count(), 0);
  await page.locator('.play-card:enabled:not([aria-disabled])').first().waitFor();
});

test('all see the deck knocked on before it is dealt', async (t) => {
  const session = new Session('Ana');
  session.seats = [{ id: HOST, name: 'Ana' }, null, null, null];
  // The last seat deals, so Ana chooses the trump.
  session.newDeal(3, [0, 0]);
  const page = await open(t, SIZES[0][1], session, 'no-preference');
  await button(page, 'Knock ♥ ×2').click();
  await page.locator('.pile.knocking').waitFor();
  await page.locator('.play-card').first().waitFor();
});

test('the hand of an opponent who took a trick lifts only once all have drawn', async (t) => {
  const session = new Session('Ana');
  session.seats = [{ id: HOST, name: 'Ana' }, null];
  session.newDeal(1, [0, 0]);
  const page = await open(t, SIZES[2][1], beatenAtOnce(session), 'no-preference');
  await page.locator('.play-card:enabled').first().click();
  const seen = await page.evaluate(async () => {
    const frame = () => new Promise(requestAnimationFrame);
    const flying = () => [...document.querySelectorAll('.dealt')].some((e) => e.getAnimations().some((a) => !(a instanceof CSSTransition)));
    while (document.querySelectorAll('.trick .play').length < 2) await frame();
    const seen = { flew: false, early: 0 };
    // Until they lead.
    let lifted = false;
    while (!lifted) {
      seen.flew ||= flying();
      lifted = document.querySelector('.seat.top.turn') !== null;
      if (lifted && flying()) seen.early++;
      await frame();
    }
    return seen;
  });
  assert.deepEqual(seen, { flew: true, early: 0 });
});

test('with 4 players, each bot waits to see the card just played, and then its hand is seen lifted before it plays', async (t) => {
  // Ana deals, so the three others play before her.
  const page = await open(t, SIZES[2][1], await mineira(0), 'no-preference');
  const seen = await page.evaluate(async () => {
    // As the page changes, not at the next frame, which comes late in a slow browser.
    const changed = () => new Promise((resolve) => {
      new MutationObserver((_, observer) => {
        observer.disconnect();
        resolve();
      }).observe(document.body, { subtree: true, childList: true, attributes: true });
    });
    const played = () => document.querySelectorAll('.trick .play').length;
    const seen = [];
    while (played() < 1) await changed();
    for (let count = 1; count < 3; count++) {
      const start = performance.now();
      let lifted = null;
      while (played() === count) {
        if (document.querySelector('.seat.turn')) lifted ??= performance.now();
        await changed();
      }
      seen.push(lifted && { waited: lifted - start, shown: performance.now() - lifted });
    }
    return seen;
  });
  for (const turn of seen) assert.ok(turn && turn.waited > 650 && turn.shown > 250, JSON.stringify(seen));
});

test('every hand is whole on any screen, lifted too', async (t) => {
  const page = await open(t, SIZES[0][1], await dealtMineira());
  await page.locator('.play-card').first().waitFor();
  await page.evaluate(() => document.querySelectorAll('.seat').forEach((seat) => seat.classList.add('turn')));
  for (const [width, height] of [[320, 568], [360, 640], [360, 800], [412, 730], [600, 960], [768, 1024], [740, 360], [960, 900], [1024, 768], [1280, 800]]) {
    await page.setViewportSize({ width, height });
    await page.waitForFunction((w) => innerWidth === w, width);
    const cut = await page.locator('.dealt .card').evaluateAll((cards) =>
      cards.map((card) => card.getBoundingClientRect()).filter(({ left, right, top, bottom }) => left < 6 || top < 6 || right > innerWidth - 6 || bottom > innerHeight - 6).length,
    );
    assert.equal(cut, 0, `${width}x${height}`);
  }
});

test("the dealer's chip lies beside the deck, never under it, whatever the names and the screen", async (t) => {
  for (const dealer of [1, 2, 3]) {
    const page = await open(t, SIZES[0][1], await mineira(dealer));
    await page.locator('.play-card').first().waitFor();
    for (const name of ['Bo', 'Maximiliana Wxyz']) {
      await page.locator('.seat p').evaluateAll((names, name) => names.forEach((each) => (each.textContent = name)), name);
      for (const [width, height] of [[320, 568], [360, 640], [360, 800], [412, 730], [768, 1024], [568, 320], [740, 360], [960, 900], [1280, 800]]) {
        await page.setViewportSize({ width, height });
        await page.waitForFunction((w) => innerWidth === w, width);
        const gap = await page.evaluate(() => {
          const chip = document.querySelector('.dealer').getBoundingClientRect();
          const gaps = [...document.querySelectorAll('.stock .card')].map((card) => {
            const { left, right, top, bottom } = card.getBoundingClientRect();
            return Math.max(left - chip.right, chip.left - right, top - chip.bottom, chip.top - bottom);
          });
          return Math.min(...gaps);
        });
        // Its edge, and its shadow, come out of it.
        assert.ok(gap >= 4, `${gap} px, with ${dealer} dealing, ${name}, ${width}x${height}`);
      }
    }
  }
});

for (const [device, size] of SIZES) {
  test(`${device}: from giving a name to playing a card`, async (t) => {
    const page = await open(t, size);
    await page.getByLabel('Your name').fill('Ana');
    await page.getByLabel('Your name').press('Enter');
    await button(page, 'Play against the computer').click();
    await page.locator('.play-card:not(:disabled, [aria-disabled])').first().click();
    await page.locator('.trick .play').first().waitFor();
  });

  test(`${device}: nothing scrolls, even if the browser takes the screen for taller than the page`, async (t) => {
    const page = await open(t, size);
    // As Chrome does in the app installed on Android, by the height of the status bar.
    await page.route('**/*.css', async (route) => {
      const { pathname } = new URL(route.request().url());
      const body = await readFile(new URL(`../dist/${pathname.replace('/bisca/', '')}`, import.meta.url), 'utf8');
      await route.fulfill({ contentType: 'text/css', body: body.replace(/([\d.]+)([dsl]?vh)/g, 'calc($1$2 + 52px)') });
    });
    await page.reload();
    const scrolls = () => page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
    await page.getByLabel('Your name').fill('Ana');
    assert.equal(await scrolls(), 0, 'asking for the name');
    await page.getByLabel('Your name').press('Enter');
    await button(page, 'Play against the computer').waitFor();
    assert.equal(await scrolls(), 0, 'on the first screen');
    await button(page, 'Play with friends').click();
    await button(page, 'Open new table').click();
    await button(page, 'Invite friends').waitFor();
    assert.equal(await scrolls(), 0, 'at an empty table');
    await button(page, 'Leave').click();
    await button(page, 'Back').click();
    await button(page, 'Learn how to play').click();
    await page.locator('.coach button').waitFor();
    assert.equal(await scrolls(), 0, 'in a lesson');
    await page.locator('.quit-button').click();
    await page.locator('dialog.quit[open] .secondary').click();
    await button(page, 'Play against the computer').click();
    await page.locator('.play-card').first().waitFor();
    assert.equal(await scrolls(), 0, 'at the table');
  });

  test(`${device}: the name can be changed on the first screen, or left as it was`, async (t) => {
    const page = await open(t, size);
    await page.getByLabel('Your name').fill('Ana');
    await page.getByLabel('Your name').press('Enter');
    const change = button(page, 'Change name');
    const named = (name) => page.locator('.name').getByText(name, { exact: true }).waitFor();
    await change.click();
    assert.equal(await page.getByLabel('Your name').inputValue(), 'Ana');
    await page.getByLabel('Your name').fill('Bia');
    await page.getByLabel('Your name').press('Escape');
    await named('Ana');
    await change.click();
    await page.getByLabel('Your name').fill('Bia');
    await page.getByLabel('Your name').press('Enter');
    await named('Bia');
    await page.reload();
    await named('Bia');
  });

  test(`${device}: an empty table invites friends, with a link of its own`, async (t) => {
    const page = await open(t, size);
    await page.getByLabel('Your name').fill('Ana');
    await page.getByLabel('Your name').press('Enter');
    await page.evaluate(() => {
      navigator.share = async ({ url }) => void (document.title = url);
    });
    await button(page, 'Play with friends').click();
    assert.equal(page.url(), `${SITE}#tables`);
    await button(page, 'Open new table').click();
    await button(page, 'Invite friends').click();
    const link = await page.title();
    assert.match(link, /#table-[0-9a-f]{8}$/);
    assert.equal(link, page.url());
    // Each leads back to the one before, and a new table is another.
    await page.goBack();
    await button(page, 'Open new table').click();
    await button(page, 'Invite friends').click();
    assert.notEqual(await page.title(), link);
    await page.goBack();
    await page.goBack();
    await button(page, 'Play against the computer').waitFor();
  });

  test(`${device}: a played card takes off from where it lay in the hand`, async (t) => {
    const session = new Session('Ana');
    session.seats = [{ id: HOST, name: 'Ana' }, null];
    session.newDeal(1, [0, 0]);
    const page = await open(t, size, session, 'no-preference');
    await page.locator('.play-card:enabled:not([aria-disabled])').first().waitFor();
    const [from, start] = await page.evaluate(async () => {
      const corners = (element) => {
        const { left, top, right, bottom } = element.getBoundingClientRect();
        return [left, top, right, bottom];
      };
      for (const animation of document.getAnimations()) animation.finish();
      const button = document.querySelector('.play-card');
      const from = corners(button.querySelector('.card'));
      button.click();
      while (!document.querySelector('.trick .play')) await new Promise(requestAnimationFrame);
      const play = document.querySelector('.trick .play');
      for (const animation of play.getAnimations()) {
        animation.pause();
        animation.currentTime = 0;
      }
      return [from, corners(play.querySelector('.card'))];
    });
    for (const [i, side] of from.entries()) assert.ok(Math.abs(side - start[i]) < 2, `${from} is not ${start}`);
  });

  test(`${device}: the deck is shuffled, and ends with its cards in the pile, before the trump is chosen`, async (t) => {
    const session = new Session('Ana');
    session.seats = [{ id: HOST, name: 'Ana' }, null, null, null];
    session.newDeal(3, [0, 0]);
    const page = await open(t, size, session, 'no-preference');
    const seen = await page.evaluate(async () => {
      const frame = () => new Promise(requestAnimationFrame);
      const shuffling = () => document.querySelector('.pile.shuffling');
      while (!shuffling()) await frame();
      const seen = { still: 0, farthest: 0, whole: false, cut: 0, choice: false };
      document.addEventListener('animationcancel', ({ animationName }) => (seen.cut += animationName === 'shuffle' ? 1 : 0));
      while (shuffling()) {
        seen.choice ||= Boolean(document.querySelector('.trump-options'));
        // How far out of the pile its cards are, in card widths.
        const cards = [...document.querySelectorAll('.pile .card')];
        const out = cards.map((card) => Math.abs(new DOMMatrix(getComputedStyle(card).transform).e) / card.offsetWidth);
        const moves = cards.flatMap((card) => card.getAnimations());
        seen.farthest = Math.max(seen.farthest, ...out);
        // For how long none moved, by the clock of the animation: a slow computer may show it late.
        if (seen.farthest === 0) seen.still = Math.max(...moves.map(({ currentTime }) => Number(currentTime)));
        // Each round ends in the pile. The last frame seen may be from before the end.
        if (moves.length > 0) seen.whole = moves.every(({ effect }) => Number.isInteger(effect.getTiming().iterations));
        await frame();
      }
      await frame();
      return seen;
    });
    assert.ok(seen.still < 250, JSON.stringify(seen));
    assert.ok(seen.farthest > 0.6, JSON.stringify(seen));
    assert.ok(seen.whole && seen.cut === 0, JSON.stringify(seen));
    assert.equal(seen.choice, false, 'no choice of the trump while it is shuffled');
    await button(page, 'Turn up').click();
    // They are dealt first, which takes a slow computer long.
    await page.locator('.play-card').first().waitFor({ timeout: 30_000 });
  });

  test(`${device}: the trump card turns up after the deal`, async (t) => {
    const session = new Session('Ana');
    session.seats = [{ id: HOST, name: 'Ana' }, null, null, null];
    session.newDeal(3, [0, 0]);
    const page = await open(t, size, session, 'no-preference');
    await button(page, 'Turn up').click();
    const seen = await page.evaluate(async () => {
      const frame = () => new Promise(requestAnimationFrame);
      const shows = (selector) => [...document.querySelectorAll(selector)].filter((e) => getComputedStyle(e).opacity !== '0').length;
      const flying = () => [...document.querySelectorAll('.dealt')].some((e) => e.getAnimations().some((a) => !(a instanceof CSSTransition) && a.playState === 'running'));
      while (!document.querySelector('.dealt')) await frame();
      // Not shown when the first cards go out.
      let early = document.querySelector('.pile .trump') ? shows('.pile .trump') : 0;
      while (!document.querySelector('.play-card:enabled:not([aria-disabled])')) {
        if (document.querySelector('.pile .trump') && shows('.pile .trump') && (shows('.dealt') < 12 || flying())) early++;
        await frame();
      }
      return { early, trump: shows('.pile .trump'), moving: document.querySelector('.trump').getAnimations().length };
    });
    assert.deepEqual(seen, { early: 0, trump: 1, moving: 0 });
  });

  test(`${device}: no card may be played until all have drawn`, async (t) => {
    const session = new Session('Ana');
    session.seats = [{ id: HOST, name: 'Ana' }, null];
    session.newDeal(1, [0, 0]);
    // Ana leads the Ace of trumps, so she takes the trick, and leads the next.
    const [ace, king] = [new Card('A', '♠'), new Card('K', '♠')];
    const deck = makeDeck().filter((card) => !card.equals(ace) && !card.equals(king));
    session.own = new Game(2, 1, [ace, ...deck, king]);
    const page = await open(t, size, session, 'no-preference');
    await page.locator('.play-card:enabled').first().click();
    const seen = await page.evaluate(async () => {
      const frame = () => new Promise(requestAnimationFrame);
      const playable = () => document.querySelectorAll('.play-card:enabled').length;
      const flying = () => [...document.querySelectorAll('.dealt')].some((e) => e.getAnimations().some((a) => !(a instanceof CSSTransition)));
      while (document.querySelectorAll('.play-card').length !== 2) await frame();
      while (document.querySelectorAll('.play-card').length !== 3) await frame();
      const seen = { flew: false, early: 0 };
      while (!playable()) {
        seen.flew ||= flying();
        await frame();
      }
      if (flying()) seen.early = playable();
      return { ...seen, playable: playable() };
    });
    assert.deepEqual(seen, { flew: true, early: 0, playable: 3 });
  });

  for (const motion of ['no-preference', 'reduce']) {
    test(`${device}: no card may be played, nor the hand lifts, before there was time to see the one just played (motion: ${motion})`, async (t) => {
      const session = new Session('Ana');
      session.seats = [{ id: HOST, name: 'Ana' }, null];
      // Ana deals, so the computer leads.
      session.newDeal(0, [0, 0]);
      const page = await open(t, size, session, motion);
      const { waited, early, lifted } = await page.evaluate(async () => {
        const frame = () => new Promise(requestAnimationFrame);
        while (!document.querySelector('.trick .play')) await frame();
        const start = performance.now();
        const lifted = () => document.querySelector('.seat.bottom.turn') !== null;
        let early = 0;
        while (!document.querySelector('.play-card:enabled')) {
          if (lifted()) early++;
          await frame();
        }
        return { waited: performance.now() - start, early, lifted: lifted() };
      });
      const least = motion === 'reduce' ? 200 : 750;
      assert.ok(waited > least - 100, `only ${waited} ms`);
      assert.deepEqual({ early, lifted }, { early: 0, lifted: true });
    });
  }

  test(`${device}: a collected trick turns over clear of the table, and lands on the pile`, async (t) => {
    const page = await open(t, size, almostOver(), 'no-preference');
    await page.locator('.play-card').click();
    await page.locator('.trick .play.winner').waitFor();
    const heights = await page.evaluate(() => {
      // The heights over the table of an element's corners, in card widths.
      const corners = (element) => {
        let pose = new DOMMatrix();
        for (let node = element; !node.matches('.surface'); node = node.offsetParent) {
          const { transform, transformOrigin, translate } = getComputedStyle(node);
          const [ox, oy] = transformOrigin.split(' ').map(parseFloat);
          const [x, y = 0, z = 0] = translate === 'none' ? [0] : translate.split(' ').map(parseFloat);
          pose = new DOMMatrix().translate(node.offsetLeft + ox + x, node.offsetTop + oy + y, z)
            .multiply(new DOMMatrix(transform)).translate(-ox, -oy).multiply(pose);
        }
        const { offsetWidth: w, offsetHeight: h } = element;
        return [[0, 0], [w, 0], [0, h], [w, h]].map(([x, y]) => pose.transformPoint(new DOMPoint(x, y)).z / w);
      };
      const trick = document.querySelector('.trick');
      // The last card may still be on its way into the trick.
      for (const play of trick.children) for (const flight of play.getAnimations()) {
        if (flight.effect.getComputedTiming().delay === 0) flight.finish();
      }
      const flights = [trick, ...trick.children].flatMap((element) => element.getAnimations()).filter((a) => a.playState === 'running');
      const { delay, duration } = flights[0].effect.getComputedTiming();
      const at = (progress) => {
        for (const flight of flights) {
          flight.pause();
          flight.currentTime = delay + duration * progress;
        }
        return Math.min(...[...trick.querySelectorAll('.play')].flatMap(corners));
      };
      const side = document.querySelector('.play.winner').matches('.bottom') ? 'mine' : 'theirs';
      const cards = document.querySelectorAll(`.won.${side} .card`);
      // The last two are the trick's own, which show once it has landed.
      const pile = cards.length > 2 ? corners(cards[cards.length - 3])[0] : 0;
      return { lowest: Math.min(...Array.from({ length: 60 }, (_, i) => at(i / 60))), landed: at(0.999), pile };
    });
    assert.ok(heights.lowest >= 0, `through the table: ${JSON.stringify(heights)}`);
    assert.ok(heights.landed >= heights.pile, `into the pile: ${JSON.stringify(heights)}`);
  });

  test(`${device}: no card in a hand goes through the table, even as the partner's turn round`, async (t) => {
    const page = await open(t, size, await dealtMineira(), 'no-preference');
    // The deck is shuffled and dealt first, in full.
    await page.locator('.play-card:enabled:not([aria-disabled])').first().waitFor({ timeout: 20000 });
    const lowest = await page.evaluate(async () => {
      const pose = (node) => {
        if (node.matches('.surface')) return new DOMMatrix();
        const { transform, transformOrigin, translate } = getComputedStyle(node);
        const [ox, oy] = transformOrigin.split(' ').map(parseFloat);
        const [x, y = 0, z = 0] = translate === 'none' ? [0] : translate.split(' ').map(parseFloat);
        return pose(node.offsetParent).translate(node.offsetLeft + ox + x, node.offsetTop + oy + y, z)
          .multiply(new DOMMatrix(transform)).translate(-ox, -oy);
      };
      const lowest = () => Math.min(...[...document.querySelectorAll('.dealt')].flatMap((card) => {
        const { offsetWidth: w, offsetHeight: h } = card;
        const placed = pose(card);
        return [[0, 0], [w, 0], [0, h], [w, h]].map(([x, y]) => placed.transformPoint(new DOMPoint(x, y)).z / w);
      }));
      for (const animation of document.getAnimations()) animation.finish();
      const resting = lowest();
      document.querySelector('.play-card:enabled:not([aria-disabled])').click();
      while (!document.querySelector('.trick .play')) await new Promise(requestAnimationFrame);
      const turning = [...document.querySelectorAll('.seat.top .dealt')].flatMap((card) => card.getAnimations())
        .filter((animation) => !(animation instanceof CSSTransition));
      const during = Array.from({ length: 40 }, (_, i) => {
        for (const animation of turning) {
          animation.pause();
          animation.currentTime = (animation.effect.getComputedTiming().duration * i) / 40;
        }
        return lowest();
      });
      return { resting, turning: Math.min(...during), animations: turning.length };
    });
    assert.ok(lowest.animations > 0);
    assert.ok(lowest.resting >= 0 && lowest.turning >= 0, JSON.stringify(lowest));
  });

  test(`${device}: after a game for 2, another, or back to the table`, async (t) => {
    const page = await open(t, size, almostOver());
    const games = page.locator('.scoreboard td');
    await games.first().waitFor();
    assert.deepEqual(await games.allTextContents(), ['0', '0']);
    await finish(page);
    // Not known beforehand, as the deck is shuffled.
    const status = await page.locator('.result h2').textContent();
    assert.equal(await page.locator('.seat.bottom .dealer').count(), 0, 'nothing is left behind the result');
    const won = /^You won/.test(status) ? ['1', '0'] : /^Draw/.test(status) ? ['0', '0'] : ['0', '1'];
    assert.deepEqual(await games.allTextContents(), won);
    await button(page, 'New game').click();
    await page.locator('.play-card').nth(2).waitFor();
    assert.deepEqual(await games.allTextContents(), won);

    const other = await open(t, size, almostOver());
    await finish(other);
    await button(other, 'Back to the table').click();
    await button(other, 'Invite friends').waitFor();
  });

  test(`${device}: after a deal of Bisca Mineira, the next`, async (t) => {
    const page = await open(t, size, await lastOfMineira());
    await finish(page);
    await page.locator('.new-game').click();
    await page.locator('.summary').waitFor({ state: 'detached' });
  });

  test(`${device}: the buttons and the score are clear of the names and the cards`, async (t) => {
    const fresh = new Session('Ana');
    fresh.start();
    for (const session of [await lastOfMineira(), almostOver(), fresh]) {
      const page = await open(t, size, session);
      await page.locator('.scoreboard').waitFor();
      // As people would be called, at a table that takes only one of them to open.
      await page.locator('.seat p').evaluateAll((names) => names.forEach((name) => (name.textContent = 'Maximiliana Wxyz')));
      const covered = await page.evaluate(() => {
        const over = [...document.querySelectorAll('.help-button, .quit-button, .voice-button, .scoreboard')];
        const under = [...document.querySelectorAll('.seat p, .dealt .card, .stack .card, .dealer')];
        const meet = (/** @type {DOMRect} */ a, /** @type {DOMRect} */ b) =>
          a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        return over.flatMap((a) =>
          under.filter((b) => meet(a.getBoundingClientRect(), b.getBoundingClientRect())).map((b) => `${a.className} over ${b.className || b.textContent}`),
        );
      });
      assert.deepEqual(covered, []);
    }
  });

  test(`${device}: with 2 players, the 2 of trumps is exchanged for the trump card, by the viewer or the computer`, async (t) => {
    for (const holder of [0, 1]) {
      const session = new Session('Ana');
      session.seats = [{ id: HOST, name: 'Ana' }, null];
      session.newDeal(1, [0, 0]);
      const [two, king] = [new Card('2', '♠'), new Card('K', '♠')];
      const deck = makeDeck().filter((card) => !card.equals(two) && !card.equals(king));
      deck.splice(holder, 0, two);
      session.own = new Game(2, 1, [...deck, king]);
      const page = await open(t, size, session, 'no-preference');
      if (holder === 0) {
        await page.locator('.exchange').click();
        await page.locator('.play-card', { hasText: 'K' }).and(page.locator('.play-card', { hasText: '♠' })).waitFor();
        await page.locator('.exchange').waitFor({ state: 'detached' });
      } else {
        assert.equal(await page.locator('.exchange').count(), 0);
      }
      await page.locator('.play-card').last().click();
      // The computer goes on to play, after an exchange of its own too.
      await page.locator('.won .card').first().waitFor({ state: 'attached', timeout: 15000 });
      assert.match(await page.locator('.pile .trump').innerText(), /2/);
    }
  });

  test(`${device}: names of any length are whole, and with no card on them`, async (t) => {
    const page = await open(t, size, await dealtMineira());
    await page.locator('.play-card').first().waitFor();
    for (const name of ['Bo', 'Maximiliana Wxyz']) {
      const wrong = await page.evaluate((name) => {
        const plates = [...document.querySelectorAll('.seat p')];
        plates.forEach((plate) => {
          plate.textContent = name;
          document.querySelectorAll('.seat').forEach((seat) => seat.classList.add('turn'));
        });
        const cards = [...document.querySelectorAll('.dealt .card, .center .stack .card')].map((card) => card.getBoundingClientRect());
        return plates.map((plate) => plate.getBoundingClientRect()).filter(({ left, right, top, bottom }) =>
          left < 2 || right > innerWidth - 2 ||
          // Leaning cards are not as large as what bounds them.
          cards.some((card) => card.left < right && card.right > left && card.top < bottom && card.bottom > top + 12)).length;
      }, name);
      assert.equal(wrong, 0, name);
    }
  });

  test(`${device}: the dealer's chip is clear of the cards, whoever deals`, async (t) => {
    for (const dealer of [0, 1, 2, 3]) {
      const page = await open(t, size, await mineira(dealer));
      await page.locator('.dealer').waitFor();
      const covering = await page.evaluate(() => {
        const chip = document.querySelector('.dealer').getBoundingClientRect();
        return [...document.querySelectorAll('.card')].filter((card) => {
          const box = card.getBoundingClientRect();
          return box.left < chip.right && box.right > chip.left && box.top < chip.bottom && box.bottom > chip.top;
        }).map((card) => card.closest('section').className);
      });
      assert.deepEqual(covering, [], `with ${dealer} dealing`);
    }
  });

  test(`${device}: a first game with the coach, whose words fit, up to a game of one's own`, async (t) => {
    const page = await open(t, size);
    await page.getByLabel('Your name').fill('Ana');
    await page.getByLabel('Your name').press('Enter');
    await button(page, 'Learn how to play').click();
    const goOn = page.locator('.coach button');
    // The opponent waits for the first words to be read.
    await goOn.waitFor();
    assert.equal(await page.locator('.trick .play').count(), 0);
    let answers = 0;
    while (true) {
      await page.locator('.coach button, .play-card:enabled:not([aria-disabled]), .next').first().waitFor();
      const hidden = await page.locator('.coach').evaluate((e) => e.scrollHeight - e.clientHeight);
      assert.ok(hidden <= 0, `${hidden} px out of view: ${await page.locator('.coach p').textContent()}`);
      if (await page.locator('.next').count()) break;
      if (await goOn.count()) {
        await goOn.click();
        continue;
      }
      const hints = await page.locator('.hint').count();
      const cards = page.locator('.play-card');
      // Up to the last trick, every card has a hint when there is one to answer.
      const answering = (await page.locator('.trick .play:only-child').count()) > 0;
      assert.equal(hints, answering ? await cards.count() : 0);
      if (answering) answers++;
      // What comes out of a card in the scene is cut.
      const cut = await page.locator('.hint').evaluateAll((all) => all.filter((hint) => {
        const { offsetLeft: x, offsetTop: y, offsetWidth: w, offsetHeight: h, offsetParent: card } = hint;
        const index = card.querySelector('.index');
        return x < index.offsetLeft + index.offsetWidth || y < 0 || x + w > card.offsetWidth || y + h > card.offsetHeight;
      }).length);
      assert.equal(cut, 0);
      const left = await cards.count();
      await cards.first().click();
      // The card leaves the hand, though another may be drawn at once.
      await page.waitForFunction((left) => document.querySelectorAll('.play-card').length !== left || !document.querySelector('.trick .play:only-child'), left);
    }
    assert.ok(answers > 0);
    assert.equal(await page.locator('.hint').count(), 0);
    await button(page, 'New game').click();
    await page.locator('.play-card').nth(2).waitFor();
    assert.equal(await page.locator('.coach').count(), 0);
  });

  test(`${device}: whatever the coach says fits, in every language, clear of the table`, async (t) => {
    const page = await open(t, size);
    await page.getByLabel('Your name').fill('Ana');
    await page.getByLabel('Your name').press('Enter');
    await button(page, 'Learn how to play').click();
    await page.locator('.coach button').waitFor();
    // As wide as any value gets.
    const params = { led: 'Q♠', card: 'Q♠', mine: 'Q♠', theirs: 'Q♠', lost: 'Q♠', better: 'Q♠', suit: '♠', points: 22 };
    const texts = Object.entries(dictionaries).flatMap(([locale, texts]) =>
      Object.entries(texts).filter(([key]) => key.startsWith('coach')).map(([key, text]) => ({
        name: `${locale} ${key}`,
        text: text.replace(/\{(\w+)\}/g, (_, k) => params[k]),
        button: texts.continue,
      })));
    const hidden = await page.evaluate((texts) => {
      const coach = document.querySelector('.coach');
      // The font depends on the device: this makes room for one some 12% wider than the one at hand.
      coach.style.letterSpacing = '0.06em';
      return texts.flatMap(({ name, text, button }) => {
        coach.querySelector('p').textContent = text;
        coach.querySelector('button').textContent = button;
        const over = Math.max(coach.scrollHeight - coach.clientHeight, coach.scrollWidth - coach.clientWidth);
        return over > 0 ? [`${name}: ${over} px`] : [];
      });
    }, texts);
    assert.deepEqual(hidden, []);
    const covered = await page.evaluate(() => {
      const coach = document.querySelector('.coach').getBoundingClientRect();
      return [...document.querySelectorAll('.play-card, .stack .card, .dealt .card')].filter((card) => {
        const { right, bottom } = card.getBoundingClientRect();
        return right > coach.left && bottom > coach.top;
      }).length;
    });
    assert.equal(covered, 0);
  });

  test(`${device}: the opponent's answer stays on the table until its outcome is read`, async (t) => {
    const page = await open(t, size, undefined, 'no-preference');
    await page.getByLabel('Your name').fill('Ana');
    await page.getByLabel('Your name').press('Enter');
    await button(page, 'Learn how to play').click();
    const goOn = page.locator('.coach button');
    await goOn.click();
    // The first trick can be won, and its winner leads.
    await page.locator('.play-card:has(.hint.wins)').first().click();
    await page.locator('.hint').first().waitFor({ state: 'detached' });
    await page.locator('.play-card:enabled:not([aria-disabled])').nth(2).waitFor();
    await page.locator('.play-card:enabled:not([aria-disabled])').first().click();
    await goOn.waitFor();
    const table = () => page.evaluate(() => ({
      trick: document.querySelectorAll('.trick .play').length,
      winners: document.querySelectorAll('.trick .play.winner').length,
      taken: document.querySelectorAll('.won .card').length,
      playable: document.querySelectorAll('.play-card:enabled:not([aria-disabled])').length,
      places: [...document.querySelectorAll('.seat.bottom .dealt')].map((card) => Number(card.style.getPropertyValue('--from-middle'))),
    }));
    const stopped = { trick: 2, winners: 1, taken: 2, playable: 0, places: [-0.5, 0.5] };
    assert.deepEqual(await table(), stopped);
    // Longer than it takes to gather a trick.
    await page.waitForTimeout(2000);
    assert.deepEqual(await table(), stopped);
    await goOn.click();
    await page.waitForFunction(() => !document.querySelector('.trick .play'));
    await page.evaluate(() => Promise.allSettled(document.getAnimations().map((a) => a.finished)));
    const { taken, places } = await table();
    assert.deepEqual({ taken, places }, { taken: 4, places: [-1, 0, 1] });
  });

  test(`${device}: the table stays in place, even to bring a card into view`, async (t) => {
    const page = await open(t, size, almostOver());
    await page.locator('.play-card').waitFor();
    const [before, after] = await page.evaluate(() => {
      const card = document.querySelector('.play-card');
      const top = () => card.getBoundingClientRect().top;
      const before = top();
      card.scrollIntoView({ block: 'start' });
      return [before, top()];
    });
    assert.equal(after, before);
  });

  test(`${device}: quitting a lesson leads back to the first screen`, async (t) => {
    const page = await open(t, size);
    await page.getByLabel('Your name').fill('Ana');
    await page.getByLabel('Your name').press('Enter');
    await button(page, 'Learn how to play').click();
    await page.locator('.quit-button').click();
    await page.locator('dialog.quit[open] .secondary').click();
    await button(page, 'Play against the computer').waitFor();
  });

  test(`${device}: going back from a game alone, or a lesson, asks first`, async (t) => {
    const page = await open(t, size);
    await page.getByLabel('Your name').fill('Ana');
    await page.getByLabel('Your name').press('Enter');
    for (const way of ['Learn how to play', 'Play against the computer']) {
      await button(page, way).click();
      await page.locator('.play-card').first().waitFor();
      await page.goBack();
      await button(page, 'Keep playing').click();
      await page.locator('.play-card').first().waitFor();
      await page.goBack();
      await page.locator('dialog.quit[open] .secondary').click();
      await button(page, way).waitFor();
      assert.equal(page.url(), SITE);
    }
    // Reloading ends it, and the page opens where it always does.
    await button(page, 'Play against the computer').click();
    await page.locator('.play-card').first().waitFor();
    await page.reload();
    await button(page, 'Play against the computer').waitFor();
  });

  test(`${device}: the rules open and close, and so does quitting`, async (t) => {
    const page = await open(t, size, almostOver());
    await page.locator('.help-button').click();
    await page.locator('dialog.help[open] h1').waitFor();
    await page.locator('dialog.help[open] button').first().click();
    await page.locator('dialog.help[open]').waitFor({ state: 'detached' });
    await page.locator('.quit-button').click();
    await button(page, 'Keep playing').click();
    await page.locator('.quit-button').click();
    await page.locator('dialog.quit[open] .secondary').click();
    await button(page, 'Open new table').waitFor();
  });
}

test('however the cards of a trick are thrown, the rank of each can be read', async (t) => {
  const page = await open(t, SIZES[0][1], await lastOfMineira());
  // The same deals every time, for the test to always give the same answer.
  let seed = 1;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const tricks = Array.from({ length: 1000 }, (_, number) =>
    shuffle(makeDeck(), random).slice(0, 4).map((card) => thrown(card, number % 10)));
  const hidden = await page.evaluate((tricks) => {
    // Where the ranks are, in two corners of a card. Their width depends on the
    // fonts of each device, so it is that of a Q in a wide one.
    const { offsetLeft, offsetTop, offsetHeight } = document.querySelector('.card .index');
    const w = document.querySelector('.card').offsetWidth;
    const offsetWidth = w * 0.24;
    const h = document.querySelector('.card').offsetHeight;
    const rank = [];
    for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) {
      rank.push([offsetLeft + (offsetWidth * i) / 4 - w / 2, offsetTop + (offsetHeight / 2) * (j / 4) - h / 2]);
    }
    const trick = document.createElement('div');
    trick.className = 'trick';
    document.querySelector('.center').append(trick);
    const plays = tricks[0].map(() => trick.appendChild(document.createElement('div')));
    const sides = ['bottom', 'right', 'top', 'left'];
    return tricks.flatMap((throws, n) => {
      const poses = throws.map(({ tilt, out, across }, i) => {
        plays[i].className = `play ${sides[(n + i) % 4]}`;
        plays[i].style.cssText = `--tilt: ${tilt}deg; --out: ${out}; --across: ${across}`;
        return new DOMMatrix(getComputedStyle(plays[i]).transform);
      });
      const over = poses.map((pose) => pose.inverse());
      return poses.flatMap((pose, i) => {
        const seen = [1, -1].map((corner) => rank.filter(([x, y]) => {
          const point = pose.transformPoint(new DOMPoint(x * corner, y * corner));
          return !over.slice(i + 1).some((inverse) => {
            const { x, y } = inverse.transformPoint(new DOMPoint(point.x, point.y));
            return Math.abs(x) < w / 2 && Math.abs(y) < h / 2;
          });
        }).length / rank.length);
        return Math.max(...seen) < 0.75 ? [{ trick: n, card: i, seen, throws }] : [];
      });
    });
  }, tricks);
  assert.deepEqual(hidden, []);
});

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

/** An online game of the host, just dealt. */
const dealt = () => {
  const session = new Session('Ana');
  session.seats = [{ id: HOST, name: 'Ana' }, null];
  session.newDeal(1, [0, 0]);
  return session;
};

test('a table is open in one tab at a time, and goes on in the next once it closes', async (t) => {
  const page = await open(t, SIZES[2][1], dealt());
  await page.locator('.play-card').first().waitFor();
  const other = await page.context().newPage();
  await other.goto(page.url());
  await other.getByText(dictionaries.en.otherTab).waitFor();
  assert.equal(await other.locator('.play-card').count(), 0);

  const card = page.locator('.play-card:not(:disabled, [aria-disabled])').first();
  const played = await card.innerHTML();
  await card.click();
  await page.locator('.trick .play').first().waitFor();
  await page.close();
  await other.locator('.play-card').first().waitFor();
  const hand = await other.locator('.play-card').evaluateAll((cards) => cards.map((each) => each.innerHTML));
  assert.ok(!hand.includes(played), 'the game goes on from where the other tab left it');
});

test('a table reloads without being taken for another tab', async (t) => {
  const page = await open(t, SIZES[2][1], dealt());
  for (let i = 0; i < 3; i++) {
    await page.locator('.play-card').first().waitFor();
    await page.reload();
  }
  await page.locator('.play-card').first().waitFor();
});

test('another tab can play the computer while one is at the table, and stops waiting for it', async (t) => {
  const page = await open(t, SIZES[2][1], dealt());
  await page.locator('.play-card').first().waitFor();
  const other = await page.context().newPage();
  await other.goto(page.url());
  await other.getByText(dictionaries.en.otherTab).waitFor();
  await button(other, 'Back').click();
  await button(other, 'Play against the computer').click();
  await other.locator('.play-card').first().waitFor();
  await page.reload();
  await page.locator('.play-card').first().waitFor();
});

test('a link of before, to a room that is no more, leads to the first screen', async (t) => {
  const page = await open(t, SIZES[0][1]);
  await page.evaluate(() => localStorage.setItem('bisca:name', 'Ana'));
  await page.goto('about:blank');
  await page.goto(`${SITE}#0b0f3c1e-room.host`);
  await button(page, 'Play against the computer').waitFor();
});

test('asks for a name only once in a browser, also to come through a link', async (t) => {
  const page = await open(t, SIZES[2][1]);
  await page.getByLabel('Your name').fill('Ana');
  await page.getByLabel('Your name').press('Enter');
  await button(page, 'Play against the computer').waitFor();
  // Another tab, as when coming back another day.
  const other = await page.context().newPage();
  await other.goto(SITE);
  await button(other, 'Play against the computer').waitFor();
  await other.locator('.name').getByText('Ana').waitFor();
  const guest = await page.context().newPage();
  await guest.goto(`${SITE}#table-00000000`);
  await guest.getByText('Looking for the table…').waitFor();
  for (const each of [other, guest]) assert.equal(await each.getByLabel('Your name').count(), 0);
});

test('resumes a game of a moment ago, but not an older one', async (t) => {
  for (const [seconds, resumes] of [[30, true], [90, false]]) {
    const page = await open(t, SIZES[2][1]);
    await page.evaluate(([session, at]) => {
      localStorage.setItem('bisca:name', 'Ana');
      localStorage.setItem('bisca:hosted:/', JSON.stringify({ session, at }));
      localStorage.setItem('bisca:hosted:of-before', JSON.stringify({ session, at: 0 }));
    }, [JSON.parse(JSON.stringify(dealt())), Date.now() - seconds * 1000]);
    await page.goto('about:blank');
    await page.goto(`${SITE}`);
    if (resumes) await page.locator('.play-card').first().waitFor();
    else await button(page, 'Play against the computer').waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem('bisca:hosted:of-before')), null);
  }
});

test('once opened, the page opens without internet, for a game against the computer', async (t) => {
  // A real server, under a path as in GitHub Pages, which can go away.
  const server = createServer(async (request, response) => {
    const path = new URL(request.url, SITE).pathname.replace('/bisca/', '') || 'index.html';
    try {
      const body = await readFile(new URL(`../dist/${path}`, import.meta.url));
      response.writeHead(200, { 'Content-Type': TYPES[extname(path)] }).end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(null)));
  t.after(() => server.close());
  const site = `http://127.0.0.1:${server.address().port}/bisca/`;
  const context = await browser.newContext({ locale: 'en-US', reducedMotion: 'reduce' });
  t.after(() => context.close());
  context.setDefaultTimeout(5000);
  const page = await context.newPage();
  await page.goto(site);
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));

  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await assert.rejects(fetch(site));
  await page.goto('about:blank');
  await page.goto(site);
  await page.getByLabel('Your name').fill('Ana');
  await page.getByLabel('Your name').press('Enter');
  await button(page, 'Play against the computer').click();
  await page.locator('.play-card:not(:disabled, [aria-disabled])').first().click();
  await page.locator('.trick .play').first().waitFor();
  assert.ok(await page.evaluate(() => [...document.images].every((image) => image.complete && image.naturalWidth > 0)));
});
