// @ts-check
// Bisca de 3 rules engine. Pure functions only: no networking, UI or hidden randomness.

/** @typedef {'♥' | '♦' | '♣' | '♠'} Suit */
/** @typedef {'A' | '7' | 'K' | 'J' | 'Q' | '6' | '5' | '4' | '3' | '2'} Rank */

/**
 * A player's place at the table. Play goes to seat + 1; with 4 players,
 * seats 0 and 2 are one team and 1 and 3 the other.
 * @typedef {0 | 1 | 2 | 3} Seat
 */
/** @typedef {{ readonly seat: Seat, readonly card: Card }} Play A card played into a trick. */

/** @type {readonly Suit[]} */
export const SUITS = ['♥', '♦', '♣', '♠'];

/**
 * Rank -> points, highest rank first. A Map keeps this order (an object would not).
 * @type {ReadonlyMap<Rank, number>}
 */
export const RANKS = new Map([
  ['A', 11], ['7', 10], ['K', 4], ['J', 3], ['Q', 2],
  ['6', 0], ['5', 0], ['4', 0], ['3', 0], ['2', 0],
]);

/** @type {readonly Rank[]} */
const RANK_ORDER = [...RANKS.keys()];

/**
 * Frozen, so a card shared between hands, tricks and views can never change.
 * Cards received as JSON lose their methods: rebuild them with `new Card(c.rank, c.suit)`.
 */
export class Card {
  /**
   * @param {Rank} rank
   * @param {Suit} suit
   */
  constructor(rank, suit) {
    /** @readonly */ this.rank = rank;
    /** @readonly */ this.suit = suit;
    Object.freeze(this);
  }

  /** @returns {number} */
  points() {
    return /** @type {number} */ (RANKS.get(this.rank));
  }

  /**
   * Whether this card beats `best`, the strongest card of the trick so far.
   * `best` is always of the suit led or a trump, so an off-suit non-trump never wins.
   * @param {Card} best
   * @param {Suit} trump
   * @returns {boolean}
   */
  beats(best, trump) {
    if (this.suit === best.suit) return RANK_ORDER.indexOf(this.rank) < RANK_ORDER.indexOf(best.rank);
    return this.suit === trump;
  }

  /**
   * @param {Card} other
   * @returns {boolean}
   */
  equals(other) {
    return this.rank === other.rank && this.suit === other.suit;
  }
}

/**
 * @param {readonly Play[]} plays A complete trick, in the order played.
 * @param {Suit} trump
 * @returns {Seat} The winning seat.
 */
export function trickWinner(plays, trump) {
  return plays.reduce((best, play) => (play.card.beats(best.card, trump) ? play : best)).seat;
}

/** @returns {Card[]} The 40 cards, unshuffled. */
export function makeDeck() {
  return SUITS.flatMap((suit) => RANK_ORDER.map((rank) => new Card(rank, suit)));
}

/**
 * Fisher-Yates. Callers pass in the randomness, so the rules stay deterministic.
 * @template T
 * @param {readonly T[]} deck
 * @param {() => number} [random] Returns a float in [0, 1).
 * @returns {T[]} A shuffled copy.
 */
export function shuffle(deck, random = Math.random) {
  const d = [...deck];
  for (let i = d.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [d[i], d[j]] = [d[j], d[i]];
  }
  return d;
}
