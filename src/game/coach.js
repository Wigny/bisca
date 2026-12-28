// @ts-check
/**
 * @file The coach of the first game: what to tell who has never played, as each
 * thing happens in a game of Bisca for 2. It sees only the learner's own view, and
 * says one thing at a time, so what comes up again later can wait for then.
 */
import { quickCard } from './bot.js';
import { Game, RANK_ORDER, makeDeck, points, shuffle, trickWinner } from './rules.js';

/** @typedef {import('./rules.js').Card} Card */
/** @typedef {import('./rules.js').Seat} Seat */
/** @typedef {import('./rules.js').View} View */
/** @typedef {Record<string, string | number>} Params */

/**
 * @typedef {object} Comment
 * @property {import('../ui/i18n.js').Key} key
 * @property {Params} params
 * @property {boolean} wait Whether the opponent waits for it to be read before they play.
 */

/**
 * What a card would do if played now.
 * @typedef {{ wins: boolean, points: number }} Hint points: what the trick is worth to its winner.
 */

/**
 * Something to teach once, the first time it happens: when() gives what fills in
 * its text or, if it does not apply now, null. Lessons on the same topic teach the
 * same thing, so only one of them is given; without a topic, it is the key.
 * @template Moment
 * @typedef {{ key: import('../ui/i18n.js').Key, topic?: string, when: (moment: Moment) => Params | null }} Lesson
 */

/** @type {Seat} */
export const LEARNER = 0;
/** @type {Seat} The opponent leads first, so that the learner starts by answering. */
const DEALER = 0;

/** How many tricks the coach tells the outcome of, even with nothing new in it: at every one, it would tire. */
const TOLD_TRICKS = 6;

/** Points that are a pity to lose: those of an Ace or a 7. */
const COSTLY = 10;

/** @param {Card} card */
const text = (card) => `${card.rank}${card.suit}`;

/** @param {Card} a @param {Card} b */
const outranks = (a, b) => RANK_ORDER.indexOf(a.rank) < RANK_ORDER.indexOf(b.rank);

/**
 * A shuffled deck, but for the first trick to be one to learn from: the opponent
 * leads a card, not a trump, that the learner can beat with another of its suit. Nor is
 * the 2 of trumps dealt to either, as its exchange would be one thing more to explain.
 * @param {() => number} [random] Returns a float in [0, 1).
 * @returns {Card[]}
 */
export function firstDeck(random = Math.random) {
  for (;;) {
    const deck = shuffle(makeDeck(), random);
    const game = new Game(2, DEALER, deck);
    const led = quickCard(game.viewFor(game.turn));
    const { trumpSuit } = game;
    if (game.canExchange(0) || game.canExchange(1)) continue;
    if (led.suit !== trumpSuit && game.hands[LEARNER].some((c) => c.suit === led.suit && c.beats(led, trumpSuit))) return deck;
  }
}

/**
 * @param {() => number} [random]
 * @returns {Game} The learner's first game.
 */
export const firstGame = (random) => new Game(2, DEALER, firstDeck(random));

/**
 * @param {View} view
 * @param {Card} card One in the viewer's hand.
 * @returns {Hint | null} Null when it depends on what is played after it.
 */
export function hintFor(view, card) {
  if (view.turn !== view.seat || view.trick.length !== view.players - 1) return null;
  const trick = [...view.trick, { seat: view.seat, card }];
  return { wins: trickWinner(trick, view.trumpSuit).seat === view.seat, points: points(trick.map((p) => p.card)) };
}

/**
 * The learner's turn to answer a card.
 * @typedef {object} Answering
 * @property {View} view
 * @property {Card} led
 * @property {Card[]} winners The cards in hand that win the trick.
 * @property {Card} advised
 */

/** @type {Lesson<Answering>[]} The most important first. */
const ANSWERING = [
  {
    key: 'coachFollow',
    when: ({ led, winners }) => {
      const card = winners.find((c) => c.suit === led.suit);
      return card ? { led: text(led), card: text(card) } : null;
    },
  },
  { key: 'coachRanks', when: ({ view, led }) => ([led, ...view.hand].some((c) => c.rank === '7') ? {} : null) },
  {
    key: 'coachTrump',
    topic: 'trump',
    when: ({ view, led, winners }) => {
      const card = winners.find((c) => c.suit === view.trumpSuit);
      return card && led.suit !== view.trumpSuit ? { suit: view.trumpSuit, card: text(card) } : null;
    },
  },
  { key: 'coachLose', when: ({ winners, advised }) => (winners.length === 0 ? { card: text(advised) } : null) },
  {
    key: 'coachSave',
    when: ({ view, led, winners, advised }) => {
      const onlyTrumps = winners.length > 0 && winners.every((c) => c.suit === view.trumpSuit);
      if (!onlyTrumps || led.suit === view.trumpSuit) return null;
      return !winners.includes(advised) && advised.points() < COSTLY ? { card: text(advised) } : null;
    },
  },
];

/**
 * A trick just played.
 * @typedef {object} Played
 * @property {View} view
 * @property {Card} led
 * @property {Card} answer
 * @property {Card} mine The learner's card.
 * @property {Card} theirs
 * @property {boolean} won By the learner, who then leads the next.
 */

/** @type {Lesson<Played>[]} About a trick still on the table, the most important first. */
const PLAYED = [
  {
    key: 'coachTrumped',
    topic: 'trump',
    when: ({ view, mine, theirs, won }) =>
      !won && theirs.suit === view.trumpSuit && mine.suit !== view.trumpSuit
        ? { suit: view.trumpSuit, card: text(theirs), lost: text(mine) }
        : null,
  },
  {
    key: 'coachOtherSuit',
    when: ({ view, led, answer }) =>
      answer.suit !== led.suit && answer.suit !== view.trumpSuit && outranks(answer, led)
        ? { card: text(answer), led: text(led) }
        : null,
  },
];

/** @type {Lesson<Played>[]} About what comes after a trick, the most important first. */
const GATHERED = [
  { key: 'coachDraw', when: ({ view }) => (view.pileSize > 0 ? {} : null) },
  { key: 'coachEmpty', when: ({ view }) => (view.pileSize === 0 ? {} : null) },
  {
    key: 'coachLead',
    when: ({ view, won }) => {
      if (!won) return null;
      const card = quickCard(view);
      return card.points() < COSTLY ? { card: text(card) } : null;
    },
  },
  { key: 'coachRanks', when: ({ led, answer }) => (led.points() + answer.points() > 0 ? {} : null) },
];

/**
 * What went wrong when the learner lost a trick with a card worth many points, or
 * could have won many, if there was a better one.
 * @param {View} before What they saw as they chose.
 * @param {Card} card
 * @returns {Omit<Comment, 'wait'> | null}
 */
export function mistake(before, card) {
  const better = quickCard(before);
  if (before.trick.length === 0) {
    if (card.points() < COSTLY || better.points() >= COSTLY) return null;
    return { key: 'coachLedHigh', params: { card: text(card), points: card.points(), better: text(better) } };
  }
  const hint = /** @type {Hint} */ (hintFor(before, better));
  if (hint.wins && hint.points >= COSTLY) {
    return { key: 'coachMissed', params: { better: text(better), points: hint.points } };
  }
  if (card.points() - better.points() < COSTLY - 1) return null;
  return { key: 'coachGave', params: { card: text(card), points: card.points(), better: text(better) } };
}

/**
 * How the opponent's answer to the learner's card turned out, and why.
 * @param {Played} played
 * @returns {Omit<Comment, 'wait'>}
 */
function outcome({ mine, theirs, won }) {
  const sameSuit = mine.suit === theirs.suit;
  const key = won ? (sameSuit ? 'coachLower' : 'coachUnrelated') : sameSuit ? 'coachHigher' : 'coachTheirTrump';
  return { key, params: { mine: text(mine), theirs: text(theirs), points: points([mine, theirs]) } };
}

/** Whether the latest trick is one of the first. @param {View} view */
const tellsOutcome = (view) => view.played.length <= TOLD_TRICKS * view.players;

/** Follows one game, and remembers what it has taught. */
export class Coach {
  constructor() {
    /** @type {Set<string>} Topics. */
    this.taught = new Set();
    /** @type {{ view: View, card: Card } | null} The learner's latest play, and what they saw as they chose it. */
    this.choice = null;
  }

  /**
   * @param {View} view What the learner sees as they play a card.
   * @param {Card} card
   */
  chose(view, card) {
    this.choice = { view, card };
  }

  /**
   * What to say about a full trick, before it is gathered: a costly play, something
   * new or, in the first tricks, how the opponent's answer turned out.
   * @param {View} view The learner's, with the trick still on the table.
   * @returns {Comment | null} Null if there is no need to stop at it.
   */
  judge(view) {
    const played = playedIn(view, view.trick);
    const wrong = !played.won && this.choice && mistake(this.choice.view, this.choice.card);
    if (wrong) return { ...wrong, wait: true };
    const lesson = this.teach(PLAYED, played, true);
    if (lesson) return lesson;
    // Of the learner's own answers, the hint on the card has told them.
    const led = view.trick[0].seat === view.seat;
    return tellsOutcome(view) && led ? { ...outcome(played), wait: true } : null;
  }

  /**
   * What to say about the table, to be asked once after each move.
   * @param {View} view The learner's.
   * @returns {Comment}
   */
  see(view) {
    const { trick, lastTrick, result, turn } = view;
    if (result) return { key: 'coachDone', params: {}, wait: false };
    const myTurn = turn === view.seat;
    /** @type {Comment} */
    const quiet = { key: myTurn ? 'turnYou' : 'turnOpponent', params: {}, wait: false };
    if (trick.length > 0) return (myTurn && this.teach(ANSWERING, answering(view), false)) || quiet;
    if (!lastTrick) return { key: 'coachWelcome', params: {}, wait: true };

    const played = playedIn(view, lastTrick);
    const lesson = this.teach(GATHERED, played, !myTurn);
    if (lesson) return lesson;
    if (!tellsOutcome(view)) return quiet;
    return { key: played.won ? 'coachWon' : 'coachLost', params: { points: points([played.led, played.answer]) }, wait: false };
  }

  /**
   * @template Moment
   * @param {readonly Lesson<Moment>[]} lessons
   * @param {Moment} moment
   * @param {boolean} wait
   * @returns {Comment | null} The first lesson that applies and is new.
   */
  teach(lessons, moment, wait) {
    for (const { key, topic = key, when } of lessons) {
      const params = this.taught.has(topic) ? null : when(moment);
      if (!params) continue;
      this.taught.add(topic);
      return { key, params, wait };
    }
    return null;
  }
}

/**
 * @param {View} view
 * @returns {Answering}
 */
function answering(view) {
  const winners = view.hand.filter((card) => hintFor(view, card)?.wins);
  return { view, led: view.trick[0].card, winners, advised: quickCard(view) };
}

/**
 * @param {View} view
 * @param {readonly import('./rules.js').Play[]} trick
 * @returns {Played}
 */
function playedIn(view, trick) {
  const [led, answer] = trick;
  const [mine, theirs] = led.seat === view.seat ? [led, answer] : [answer, led];
  const won = trickWinner(trick, view.trumpSuit).seat === view.seat;
  return { view, led: led.card, answer: answer.card, mine: mine.card, theirs: theirs.card, won };
}
