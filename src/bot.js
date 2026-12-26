// @ts-check
// A computer player. It sees only its own View, like any other player, so it
// can never peek at hidden cards. It picks a card with simple Bisca rules of
// thumb, using the trick on the table and the trump. It does not remember the
// cards played in earlier tricks.
import { RANK_ORDER, points, trickWinner } from './rules.js';

/** @typedef {import('./rules.js').View} View */
/** @typedef {import('./rules.js').Card} Card */
/** @typedef {import('./rules.js').Suit} Suit */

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
 * @param {Card[]} cards
 * @param {(card: Card) => number} by
 * @returns {Card}
 */
const lowest = (cards, by) => cards.reduce((a, b) => (by(b) < by(a) ? b : a));

/**
 * @param {View} view The bot's own view; it must be the bot's turn.
 * @returns {Card} The card to play.
 */
export function chooseCard(view) {
  const trump = view.trumpSuit;
  if (view.match) {
    const heley = heleyCard(view);
    if (heley) return heley;
  }
  const hand = view.match ? safeCards(view) : view.hand;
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
  // Spend the lowest trump that wins, but only on a trick worth it.
  if (winners.length && worth >= WORTH_A_TRUMP) return lowest(winners, (c) => keepValue(c, trump));
  return cheapest();
}

/**
 * In Bisca Capixaba: the Ace of trumps, when an opponent has played the 7 of
 * trumps to this trick, as that scores game points for us (and takes the trick).
 * @param {View} view
 * @returns {Card | undefined}
 */
function heleyCard(view) {
  const ace = view.hand.find(isTrump('A', view));
  const seven = view.trick.find((p) => isTrump('7', view)(p.card));
  if (ace && seven && seven.seat % 2 !== view.seat % 2) return ace;
}

/**
 * In Bisca Capixaba: the cards that score no game points for the other team: not
 * the Ace or 7 of trumps on our partner's, nor our 7 of trumps after an opponent's
 * Ace. Every card, if none is safe.
 * @param {View} view
 * @returns {Card[]}
 */
function safeCards(view) {
  const played = (/** @type {'A' | '7'} */ rank) => view.trick.find((p) => isTrump(rank, view)(p.card));
  const ours = (/** @type {{ seat: number } | undefined} */ play) => play !== undefined && play.seat % 2 === view.seat % 2;
  const ace = played('A');
  const seven = played('7');
  const safe = view.hand.filter((c) => {
    if (isTrump('A', view)(c)) return !ours(seven);
    if (isTrump('7', view)(c)) return ace === undefined;
    return true;
  });
  return safe.length > 0 ? safe : view.hand;
}

/**
 * @param {'A' | '7'} rank
 * @param {View} view
 * @returns {(card: Card) => boolean} Whether a card is that rank of trumps.
 */
const isTrump = (rank, view) => (card) => card.rank === rank && card.suit === view.trumpSuit;

/**
 * In Bisca Capixaba, the player after the dealer chooses to cut the deck or knock
 * for hearts, which raises the stakes. They knock when the dealer's team is
 * ahead, as players normally do: the trailing side gambles.
 * @param {import('./rules.js').Seat} dealer
 * @param {[number, number]} points Game points by team.
 * @returns {boolean} Whether to cut.
 */
export function chooseCut(dealer, points) {
  return points[dealer % 2] <= points[1 - (dealer % 2)];
}
