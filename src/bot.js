// @ts-check
// A computer player. It sees only its own View, like any other player, so it
// can never peek at hidden cards. For each card it may play, it imagines many
// ways the cards it has not seen may lie, plays each of them to the end by simple
// rules of thumb, and picks the card that turns out best on average, if clearly
// better than the one the rules of thumb would play.
import { Mineira } from './mineira.js';
import { Game, RANK_ORDER, makeDeck, points, shuffle, trickWinner } from './rules.js';

/** @typedef {import('./rules.js').View} View */
/** @typedef {import('./rules.js').Card} Card */
/** @typedef {import('./rules.js').Suit} Suit */

/** How many ways the unseen cards may lie to try. More play better, but slower. */
const DEALS = 400;

/** Stops trying more after this long, so that a slow phone does not freeze. */
const MAX_MS = 150;

/**
 * @param {View} view The bot's own view; it must be the bot's turn.
 * @param {() => number} [random] Returns a float in [0, 1).
 * @param {number} [maxMs]
 * @param {number} [deals]
 * @returns {Card} The card to play.
 */
export function chooseCard(view, random = Math.random, maxMs = MAX_MS, deals = DEALS) {
  const { playable } = view;
  if (playable.length === 1) return playable[0];
  const deadline = performance.now() + maxMs;
  const usual = playable.indexOf(quickCard(view));
  /** How much better each card did than the usual one, over all deals, and the squares of that. */
  const gains = playable.map(() => 0);
  const squares = playable.map(() => 0);
  for (let i = 0; i < deals && (i === 0 || performance.now() < deadline); i++) {
    const { hands, pile } = dealUnseen(view, random);
    // Every card is tried on the same deals, so that luck favours none.
    const outcomes = playable.map((card) => {
      const game = (view.match ? Mineira : Game).imagine(view, hands, pile);
      game.play(view.seat, card);
      while (!game.over) game.play(game.turn, quickCard(game.viewFor(game.turn)));
      return outcome(game, view.seat);
    });
    outcomes.forEach((result, c) => {
      const gain = result - outcomes[usual];
      gains[c] += gain;
      squares[c] += gain ** 2;
    });
  }
  const best = gains.indexOf(Math.max(...gains));
  // A gain within what chance alone gives (a standard error) is no reason to leave the
  // rules of thumb: it would, now and then, waste a trump on a worthless trick.
  return gains[best] > Math.sqrt(squares[best]) ? playable[best] : playable[usual];
}

/**
 * Deals the cards a player has not seen at random, where they may be.
 * @param {View} view
 * @param {() => number} random
 * @returns {{ hands: Card[][], pile: Card[] }}
 */
function dealUnseen(view, random) {
  const { seat, hand, partnerHand, trumpCard, handCounts } = view;
  const seen = [...hand, ...(partnerHand ?? []), ...view.played.map((p) => p.card), ...(trumpCard ? [trumpCard] : [])];
  const unseen = shuffle(makeDeck().filter((c) => !seen.some((s) => s.equals(c))), random);
  const hands = handCounts.map((count, s) => {
    if (s === seat) return hand;
    if (partnerHand && s === (seat + 2) % 4) return partnerHand;
    return unseen.splice(0, count);
  });
  return { hands, pile: trumpCard ? [...unseen, trumpCard] : unseen };
}

/**
 * How well a game ended for a player: first whether it was won or, in Bisca
 * Mineira, by how many game points; then, for much less, by how many card points.
 * @param {Game} game
 * @param {import('./rules.js').Seat} seat
 * @returns {number}
 */
function outcome(game, seat) {
  const margin = (/** @type {[number, number]} */ by) => by[seat % 2] - by[1 - (seat % 2)];
  const cards = margin(game.scores);
  if (game instanceof Mineira) return margin(game.matchPoints) + cards / 400;
  return Math.sign(cards) + cards / 120;
}

/** A trick must be worth at least this many points (an A or a 7) to spend a trump on it. */
const WORTH_A_TRUMP = 10;

/**
 * How much a card is worth keeping: its points, whether it is a trump, and its
 * rank. The bot throws away the cheapest card it can.
 * @param {Card} card
 * @param {Suit} trump
 * @returns {number}
 */
function keepValue(card, trump) {
  return card.points() * 10 + (card.suit === trump ? 25 : 0) + (RANK_ORDER.length - RANK_ORDER.indexOf(card.rank));
}

/**
 * @param {readonly Card[]} cards
 * @param {(card: Card) => number} by
 * @returns {Card}
 */
const lowest = (cards, by) => cards.reduce((a, b) => (by(b) < by(a) ? b : a));

/**
 * Picks a card at once by simple Bisca rules of thumb, using the trick on the
 * table and the trump, but no memory of earlier tricks.
 * @param {View} view The player's own view; it must be their turn.
 * @returns {Card} The card to play.
 */
export function quickCard(view) {
  const trump = view.trumpSuit;
  if (view.match) {
    const relo = reloCard(view);
    if (relo) return relo;
    const seven = safeSevenLead(view);
    if (seven) return seven;
  }
  const hand = view.playable;
  const cheapest = () => lowest(hand, (c) => keepValue(c, trump));

  if (view.trick.length === 0) return cheapest();

  const winning = trickWinner(view.trick, trump);
  const worth = points(view.trick.map((p) => p.card));
  const last = view.trick.length === view.players - 1;

  // Partner is winning: if nobody can take the trick after us, add points to it.
  const partnerWinning = view.players === 4 && winning.seat !== view.seat && winning.seat % 2 === view.seat % 2;
  if (partnerWinning) {
    const loaders = hand.filter((c) => c.suit !== trump);
    return last && loaders.length ? lowest(loaders, (c) => -c.points()) : cheapest();
  }

  const winners = hand.filter((c) => c.beats(winning.card, trump));
  // Winning with the same suit costs no trump and keeps our card's points: take the most.
  const sameSuit = winners.filter((c) => c.suit !== trump);
  if (sameSuit.length) return lowest(sameSuit, (c) => -c.points());
  // Our partner plays last and holds the Ace of trumps, free to play: give them points to take with it.
  if (view.trick.length === 1 && view.match?.sevenPlayed && view.partnerHand?.some(isTrump('A', view))) {
    const loaders = hand.filter((c) => c.suit !== trump);
    const load = loaders.length ? lowest(loaders, (c) => -c.points()) : null;
    if (load && worth + load.points() >= WORTH_A_TRUMP) return load;
  }
  // Spend the lowest trump that wins, but only on a trick worth it.
  if (winners.length && worth >= WORTH_A_TRUMP) return lowest(winners, (c) => keepValue(c, trump));
  return cheapest();
}

/**
 * In Bisca Mineira: the Ace of trumps, when an opponent has played the 7 of
 * trumps to this trick, as that scores a game point for us (and takes the trick).
 * @param {View} view
 * @returns {Card | undefined}
 */
function reloCard(view) {
  const ace = view.playable.find(isTrump('A', view));
  const seven = view.trick.find((p) => isTrump('7', view)(p.card));
  if (ace && seven && seven.seat % 2 !== view.seat % 2) return ace;
}

/**
 * In Bisca Mineira: the 7 of trumps, to lead to the first trick, which scores a
 * game point if the Ace does not beat it: when we hold the Ace, or our partner
 * has shown us that they do, no opponent can.
 * @param {View} view
 * @returns {Card | undefined}
 */
function safeSevenLead(view) {
  if (view.trick.length > 0 || view.lastTrick !== null) return;
  const ours = [...view.hand, ...(view.partnerHand ?? [])];
  if (ours.some(isTrump('A', view))) return view.playable.find(isTrump('7', view));
}

/**
 * @param {'A' | '7'} rank
 * @param {View} view
 * @returns {(card: Card) => boolean} Whether a card is that rank of trumps.
 */
const isTrump = (rank, view) => (card) => card.rank === rank && card.suit === view.trumpSuit;

/**
 * In Bisca Mineira, the player after the dealer chooses to cut the deck or knock
 * for hearts, which makes the deal worth more. They knock when the dealer's team is
 * ahead, as players normally do: the trailing side gambles.
 * @param {import('./rules.js').Seat} dealer
 * @param {[number, number]} points Game points by team.
 * @returns {boolean} Whether to cut.
 */
export function chooseCut(dealer, points) {
  return points[dealer % 2] <= points[1 - (dealer % 2)];
}
