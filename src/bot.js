// @ts-check
// A computer player. It sees only its own View, like any other player, so it
// can never peek at hidden cards. It picks a card with simple Bisca rules of
// thumb, using the trick on the table and the trump. It does not remember the
// cards played in earlier tricks.
import { Card, RANKS, trickWinner } from './rules.js';

/** @typedef {import('./rules.js').View} View */
/** @typedef {import('./rules.js').CardData} CardData */
/** @typedef {import('./rules.js').Suit} Suit */

/** A trick must be worth at least this many points (an A or a 7) to spend a trump on it. */
const WORTH_A_TRUMP = 10;

const RANK_ORDER = [...RANKS.keys()];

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
 * @returns {CardData} The card to play.
 */
export function chooseCard(view) {
  const trump = view.trump.suit;
  const hand = view.hand.map((c) => new Card(c.rank, c.suit));
  const cheapest = () => lowest(hand, (c) => keepValue(c, trump));

  if (view.trick.length === 0) return cheapest();

  const plays = view.trick.map((p) => ({ seat: p.seat, card: new Card(p.card.rank, p.card.suit) }));
  const winning = plays.find((p) => p.seat === trickWinner(plays, trump));
  if (!winning) return cheapest();
  const points = plays.reduce((total, p) => total + p.card.points(), 0);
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
  if (winners.length && points >= WORTH_A_TRUMP) return lowest(winners, (c) => keepValue(c, trump));
  return cheapest();
}
