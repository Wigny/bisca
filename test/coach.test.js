import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quickCard } from '../src/game/bot.js';
import { Coach, LEARNER, firstGame, hintFor, mistake } from '../src/game/coach.js';
import { Game, layDown, points, trickWinner } from '../src/game/rules.js';
import { seeded } from './helpers.js';

globalThis.document ??= { documentElement: {} };
const { dictionaries } = await import('../src/ui/i18n.js');

/**
 * Plays a first game to the end.
 * @returns What the coach said after each move, with the view it was about.
 */
const lesson = (seed, choose) => {
  const random = seeded(seed);
  const game = firstGame(random);
  const coach = new Coach();
  const said = [];
  const look = () => {
    const view = game.viewFor(LEARNER);
    said.push({ view, comment: coach.see(view) });
    return view;
  };
  let view = look();
  while (!game.over) {
    const mine = game.turn === LEARNER;
    const card = mine ? choose(view, random) : quickCard(game.viewFor(game.turn));
    if (mine) coach.chose(view, card);
    const laid = layDown(view, { seat: game.turn, card });
    game.play(game.turn, card);
    if (laid.trick.length === 2) {
      const comment = coach.judge(laid);
      if (comment) said.push({ view: laid, comment });
      else assert.ok(mine || laid.played.length > 12, 'an answer to the learner goes by unexplained');
    }
    view = look();
  }
  return said;
};
const anyCard = (view, random) => view.hand[Math.floor(random() * view.hand.length)];
const LEARNERS = { careless: anyCard, sensible: quickCard };
const GAMES = 300;
const OUTCOMES = ['coachHigher', 'coachLower', 'coachUnrelated', 'coachTheirTrump'];

/** A view with these cards, as "A♥", of a player answering a card or leading. */
const viewOf = (hand, led) => {
  const cards = [...hand, ...(led ? [led] : [])];
  const all = new Game(2).deck;
  const find = (name) => all.find((c) => c.rank + c.suit === name);
  assert.ok(cards.every(find));
  const own = hand.map(find);
  return { ...new Game(2).viewFor(0), turn: 0, trumpSuit: '♥', hand: own, playable: own, trick: led ? [{ seat: 1, card: find(led) }] : [] };
};
const cardOf = (view, name) => view.hand.find((c) => c.rank + c.suit === name);

test('the first trick can always be won with a higher card of the same suit, and deals differ', () => {
  const trumps = new Set();
  for (let seed = 0; seed < GAMES; seed++) {
    const game = firstGame(seeded(seed));
    trumps.add(game.trumpSuit);
    game.play(1, quickCard(game.viewFor(1)));
    const [{ card: led }] = game.trick;
    assert.notEqual(led.suit, game.trumpSuit);
    assert.ok(game.hands[LEARNER].some((c) => c.suit === led.suit && c.beats(led, game.trumpSuit)));
  }
  assert.equal(trumps.size, 4);
});

test('a hint says what then happens', () => {
  for (let seed = 0; seed < 50; seed++) {
    const game = firstGame(seeded(seed));
    while (!game.over) {
      const view = game.viewFor(LEARNER);
      const card = quickCard(game.viewFor(game.turn));
      const hint = game.turn === LEARNER && hintFor(view, card);
      const before = points(game.won[LEARNER]);
      const theirs = points(game.won[1]);
      const answering = game.turn === LEARNER && game.trick.length === 1;
      assert.equal(Boolean(hint), answering);
      game.play(game.turn, card);
      if (hint) assert.equal(hint.wins ? points(game.won[0]) - before : points(game.won[1]) - theirs, hint.points);
    }
  }
});

for (const [name, choose] of Object.entries(LEARNERS)) {
  test(`a ${name} learner is told each thing once, in full`, () => {
    for (let seed = 0; seed < GAMES; seed++) {
      const said = lesson(seed, choose);
      const keys = said.map(({ comment }) => comment.key);
      const repeats = ['turnYou', 'turnOpponent', 'coachWon', 'coachLost', 'coachGave', 'coachMissed', 'coachLedHigh', ...OUTCOMES];
      const lessons = keys.filter((key) => !repeats.includes(key));
      assert.equal(new Set(lessons).size, lessons.length, `seed ${seed}: ${lessons}`);
      assert.deepEqual([keys[0], keys[1], keys.at(-1)], ['coachWelcome', 'coachFollow', 'coachDone']);
      // Past the first tricks, only something new or a costly play stops the game.
      assert.ok(said.every(({ view, comment }) => view.played.length <= 12 || !OUTCOMES.includes(comment.key)));
      for (const { view, comment } of said) {
        const wanted = [...dictionaries.en[comment.key].matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
        assert.deepEqual(Object.keys(comment.params).sort(), wanted, comment.key);
        // The game waits only for the opponent's turn, or a full trick to be gathered.
        if (comment.wait) assert.ok(view.turn === 1 || view.trick.length === 2);
      }
    }
  });
}

test('what every player must know comes up in nearly every game', (t) => {
  for (const [name, choose] of Object.entries(LEARNERS)) {
    const count = new Map();
    for (let seed = 0; seed < GAMES; seed++) {
      const keys = new Set(lesson(seed, choose).map(({ comment }) => comment.key));
      // Both say that any card may be played, and to give away little.
      if (keys.has('coachLose') || keys.has('coachSave')) keys.add('letting a trick go');
      for (const key of keys) count.set(key, (count.get(key) ?? 0) + 1);
    }
    const share = (key) => (count.get(key) ?? 0) / GAMES;
    t.diagnostic(`${name}: ${[...count.keys()].map((key) => `${key} ${share(key).toFixed(2)}`).join(', ')}`);
    for (const key of ['coachDraw', 'coachRanks', 'coachLead', 'letting a trick go', 'coachEmpty']) {
      assert.ok(share(key) > 0.9, `${name}: ${key} in ${share(key)}`);
    }
  }
});

test('says who won with the opponent\'s answer, and why', () => {
  const seen = new Set();
  for (let seed = 0; seed < GAMES; seed++) {
    for (const { view, comment } of lesson(seed, anyCard)) {
      if (!OUTCOMES.includes(comment.key)) continue;
      seen.add(comment.key);
      const [{ seat, card: mine }, { card: theirs }] = view.trick;
      assert.equal(seat, LEARNER);
      const won = trickWinner(view.trick, view.trumpSuit).seat === LEARNER;
      assert.equal(won, ['coachLower', 'coachUnrelated'].includes(comment.key));
      assert.equal(mine.suit === theirs.suit, ['coachLower', 'coachHigher'].includes(comment.key));
      if (comment.key === 'coachTheirTrump') assert.equal(theirs.suit, view.trumpSuit);
      assert.equal(comment.params.points, points([mine, theirs]));
    }
  }
  assert.equal(seen.size, OUTCOMES.length);
});

test('trumps are explained in every game, and only once', () => {
  for (const choose of Object.values(LEARNERS)) {
    for (let seed = 0; seed < GAMES; seed++) {
      const keys = lesson(seed, choose).map(({ comment }) => comment.key);
      assert.notEqual(keys.includes('coachTrump'), keys.includes('coachTrumped'), `seed ${seed}`);
    }
  }
});

test('tells a costly play from one that could not be helped', () => {
  const key = (hand, led, card) => {
    const view = viewOf(hand, led);
    return mistake(view, cardOf(view, card))?.key;
  };
  assert.equal(key(['A♠', '4♣', 'K♦'], undefined, 'A♠'), 'coachLedHigh');
  assert.equal(key(['A♠', '7♣', 'A♦'], undefined, 'A♠'), undefined);
  assert.equal(key(['3♥', '4♣', 'K♦'], 'A♠', '4♣'), 'coachMissed');
  assert.equal(key(['A♦', '4♣', 'K♦'], '5♠', 'A♦'), 'coachGave');
  assert.equal(key(['A♦', '4♣', 'K♦'], '5♠', 'K♦'), undefined);
  assert.equal(key(['A♦', '7♣'], '5♠', '7♣'), undefined);
});
