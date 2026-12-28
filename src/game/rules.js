// @ts-check
// Bisca de 3 rules engine. No networking or UI. The only randomness is the
// default shuffle in new Game(); given a deck, everything is deterministic.

/** @typedef {'♥' | '♦' | '♣' | '♠'} Suit */
/** @typedef {'A' | '7' | 'K' | 'J' | 'Q' | '6' | '5' | '4' | '3' | '2'} Rank */

/**
 * A player's place at the table. Play goes to seat + 1; with 4 players,
 * seats 0 and 2 are one team and 1 and 3 the other.
 * @typedef {0 | 1 | 2 | 3} Seat
 */
/** @typedef {{ readonly seat: Seat, readonly card: Card }} Play A card played into a trick. */

/**
 * What one player may see. Never includes other hands or the pile order. Its cards
 * are Cards: whatever sends a view as JSON must rebuild them on arrival.
 * @typedef {object} View
 * @property {number} version The number of moves so far; a newer view replaces an older one.
 * @property {2 | 4} players
 * @property {Seat} seat Whose view this is.
 * @property {Seat} dealer
 * @property {Card[]} hand
 * @property {readonly Card[]} playable The cards in hand that may be played: all of them, but for the Ace and 7 of trumps in Bisca Mineira.
 * @property {Card[] | null} partnerHand The partner's cards, while partners show each other their hands (Bisca Mineira).
 * @property {number[]} handCounts Cards in each seat's hand.
 * @property {Play[]} trick The trick in progress.
 * @property {Play[] | null} lastTrick The last completed trick, if any.
 * @property {Play[]} played Every card played so far, in order, this trick's included.
 * @property {Suit} trumpSuit
 * @property {Card | null} trumpCard The face-up trump card while it lies under the pile.
 * @property {number} pileSize Including the trump card while it is still in the pile.
 * @property {[number, number]} wonCounts Cards captured by each team, which lie face down: their size is public, their points are not.
 * @property {Seat} turn
 * @property {{ scores: [number, number], winner: 0 | 1 | 'draw' } | null} result Set when the game is over.
 * @property {boolean} canExchange Whether this player may now exchange the 2 of trumps for the trump card.
 * @property {Seat | null} exchangedBy Who did, if anyone has.
 * @property {import('./mineira.js').MatchView | null} match The match score, in Bisca Mineira.
 */

/** @typedef {Pick<Card, 'rank' | 'suit'>} CardData A card as it arrives in JSON, without methods. */

/**
 * A move: a card played, or the 2 of trumps exchanged for the trump card.
 * @typedef {Play | { readonly seat: Seat, readonly exchange: true }} Move
 */
/** @typedef {{ seat: Seat, card: CardData } | { seat: Seat, exchange: true }} MoveData A move as it arrives in JSON. */

/**
 * Everything needed to restore a game.
 * @typedef {object} SavedGame
 * @property {2 | 4} players
 * @property {Seat} dealer
 * @property {CardData[]} deck
 * @property {MoveData[]} moves
 */

export const HAND_SIZE = 3;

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

/** @type {readonly Rank[]} Ranks, highest first. */
export const RANK_ORDER = [...RANKS.keys()];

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
   * @param {CardData} other Only rank and suit are compared, so plain JSON cards work too.
   * @returns {boolean}
   */
  equals(other) {
    return this.rank === other.rank && this.suit === other.suit;
  }
}

/**
 * @param {readonly Play[]} plays A complete trick, in the order played.
 * @param {Suit} trump
 * @returns {Play} The winning play.
 */
export function trickWinner(plays, trump) {
  return plays.reduce((best, play) => (play.card.beats(best.card, trump) ? play : best));
}

/**
 * The view once a card is laid on the table. If it completes the trick, that is
 * still there, for its winner to gather: nobody has drawn, and nobody may play.
 * @param {View} view
 * @param {Play} play By whoever has the turn.
 * @returns {View}
 */
export function layDown(view, play) {
  const { seat, card } = play;
  const trick = [...view.trick, play];
  const turn = trick.length < view.players ? (seat + 1) % view.players : trickWinner(trick, view.trumpSuit).seat;
  return {
    ...view,
    version: view.version + 1,
    hand: view.hand.filter((c) => !c.equals(card)),
    playable: [],
    handCounts: view.handCounts.map((count, s) => (s === seat ? count - 1 : count)),
    trick,
    played: [...view.played, play],
    turn: /** @type {Seat} */ (turn),
  };
}

/**
 * @param {readonly Card[]} cards
 * @returns {number} Their points together.
 */
export function points(cards) {
  return cards.reduce((total, c) => total + c.points(), 0);
}

/**
 * @param {CardData} data
 * @returns {Card}
 */
export const cardFromJSON = (data) => new Card(data.rank, data.suit);

/** @returns {Card[]} The 40 cards, unshuffled. */
export function makeDeck() {
  return SUITS.flatMap((suit) => RANK_ORDER.map((rank) => new Card(rank, suit)));
}

/**
 * The games each has won in Bisca for 2, once another is over. A draw counts for nobody.
 * @param {readonly [number, number]} before
 * @param {0 | 1 | 'draw' | null} winner Null while playing.
 * @returns {[number, number]}
 */
export const gamesWon = ([a, b], winner) => [a + (winner === 0 ? 1 : 0), b + (winner === 1 ? 1 : 0)];

/**
 * The full game against the computer or, between people, what one of them can see of
 * it, with the other cards face down (src/online/deal.js).
 * A game is defined by its players, deck, first seat and moves: everything else
 * follows from replaying the moves, which is how a saved game is restored.
 */
export class Game {
  /**
   * Deals a new game. Cards go out one at a time round the table, starting with
   * the player after the dealer, who also leads the first trick.
   * @param {2 | 4} players
   * @param {Seat} [dealer] Pass the deal to the next seat each game.
   * @param {readonly Card[]} [deck] All 40 cards in dealing order. Pass one to restore a game or to test.
   */
  constructor(players, dealer = 0, deck = shuffle(makeDeck())) {
    if (players !== 2 && players !== 4) throw new Error('players must be 2 or 4');
    if (deck.length !== 40) throw new Error('deck must have 40 cards');
    /** @readonly */ this.players = players;
    /** @readonly */ this.deck = deck;
    /** @readonly */ this.dealer = dealer;
    /** @type {Move[]} Every accepted move, in order. Its length is the game's version. */
    this.moves = [];
    // The player after the dealer is served first and leads.
    const first = /** @type {Seat} */ ((dealer + 1) % players);
    /**
     * Indexed by seat. Seat s gets every `players`-th card, starting from its place after `first`.
     * @type {Card[][]}
     */
    this.hands = Array.from({ length: players }, (_, seat) =>
      Array.from({ length: HAND_SIZE }, (_, round) => deck[(seat - first + players) % players + round * players]),
    );
    /** pile[0] is drawn next; the trump card, if any, is last while the pile lasts. */
    this.pile = deck.slice(HAND_SIZE * players);
    /** @type {Card | null} The face-up card under the pile that sets the trump suit, if there is one. */
    this.trumpCard = this.pile[this.pile.length - 1];
    /** @type {Suit} */
    this.trumpSuit = this.trumpCard.suit;
    /** @type {Play[]} The trick in progress. */
    this.trick = [];
    /** @type {Play[] | null} The last completed trick, if any. */
    this.lastTrick = null;
    /** @type {Seat} Whose turn it is. */
    this.turn = first;
    /** @type {Seat | null} Who exchanged the 2 of trumps for the trump card, if anyone has. */
    this.exchangedBy = null;
    /** @type {[Card[], Card[]]} Cards captured, by team (seat % 2). */
    this.won = [[], []];
  }

  /**
   * Rebuilds a saved game by dealing its deck and replaying its moves,
   * so a corrupt save fails the same checks as a live move.
   * @param {SavedGame} data
   * @returns {Game}
   */
  static fromJSON({ players, dealer, deck, moves }) {
    const game = new Game(players, dealer, deck.map(cardFromJSON));
    moves.forEach((move) => game.replay(move));
    return game;
  }

  /**
   * Makes a saved move again.
   * @param {MoveData} move
   */
  replay(move) {
    if ('card' in move) this.play(move.seat, move.card);
    else this.exchange(move.seat);
  }

  /**
   * Called by JSON.stringify: only what defines the game, as everything else follows from it.
   * @returns {SavedGame}
   */
  toJSON() {
    return { players: this.players, dealer: this.dealer, deck: [...this.deck], moves: this.moves };
  }

  /**
   * A game as it may stand, given what one player sees of it, to play on from
   * there. It cannot be saved: its deck is not known.
   * @param {View} view
   * @param {readonly (readonly Card[])[]} hands By seat.
   * @param {readonly Card[]} pile
   * @returns {Game}
   */
  static imagine(view, hands, pile) {
    /** @type {[Card[], Card[]]} */
    const won = [[], []];
    const { players, played, trumpSuit } = view;
    for (let i = 0; i + players <= played.length; i += players) {
      const trick = played.slice(i, i + players);
      won[trickWinner(trick, trumpSuit).seat % 2].push(...trick.map((p) => p.card));
    }
    const { dealer, trumpCard, lastTrick, turn, exchangedBy } = view;
    return Object.assign(Object.create(this.prototype), {
      players,
      dealer,
      deck: [],
      moves: [...played],
      hands: hands.map((hand) => [...hand]),
      pile: [...pile],
      trumpCard,
      trumpSuit,
      trick: [...view.trick],
      lastTrick,
      turn,
      exchangedBy,
      won,
    });
  }

  /** @returns {Play[]} Every card played so far, in order. */
  get played() {
    return this.moves.filter((move) => 'card' in move);
  }

  /** Whether every card has been played. */
  get over() {
    return this.hands.every((hand) => hand.length === 0);
  }

  /** @returns {[number, number]} Points captured, by team. */
  get scores() {
    return [points(this.won[0]), points(this.won[1])];
  }

  /** @returns {0 | 1 | 'draw' | null} The winning team, 'draw' at 60-60, or null while playing. */
  get winner() {
    if (!this.over) return null;
    const [a, b] = this.scores;
    return a > b ? 0 : b > a ? 1 : 'draw';
  }

  /**
   * @param {Seat} seat
   * @returns {View}
   */
  viewFor(seat) {
    const winner = this.winner;
    return {
      version: this.moves.length,
      players: this.players,
      seat,
      dealer: this.dealer,
      hand: [...this.hands[seat]],
      playable: [...this.playable(seat)],
      partnerHand: null,
      handCounts: this.hands.map((hand) => hand.length),
      trick: [...this.trick],
      lastTrick: this.lastTrick,
      played: this.played,
      trumpSuit: this.trumpSuit,
      trumpCard: this.pile.length > 0 ? this.trumpCard : null,
      pileSize: this.pile.length,
      wonCounts: [this.won[0].length, this.won[1].length],
      turn: this.turn,
      result: winner === null ? null : { scores: this.scores, winner },
      canExchange: this.canExchange(seat),
      exchangedBy: this.exchangedBy,
      match: null,
    };
  }

  /**
   * The cards in a player's hand that may be played on their turn. In Bisca, any.
   * @param {Seat} seat
   * @returns {readonly Card[]}
   */
  playable(seat) {
    return this.hands[seat];
  }

  /**
   * Whether a player may now exchange the 2 of trumps for the trump card: only
   * when a trump card was turned up, and before they play to the first trick.
   * @param {Seat} seat
   */
  canExchange(seat) {
    const trump = this.trumpCard;
    return (
      trump !== null &&
      !this.over &&
      this.lastTrick === null &&
      !this.trick.some((p) => p.seat === seat) &&
      this.hands[seat].some((c) => c.rank === '2' && c.suit === trump.suit)
    );
  }

  /**
   * The 2 of trumps takes the trump card's place under the pile, and the trump card
   * goes to the player's hand.
   * @param {Seat} seat
   */
  exchange(seat) {
    if (!this.canExchange(seat)) throw new Error('cannot exchange');
    const hand = this.hands[seat];
    const two = hand.findIndex((c) => c.rank === '2' && c.suit === this.trumpSuit);
    const trump = /** @type {Card} */ (this.trumpCard);
    this.pile[this.pile.length - 1] = hand[two];
    this.trumpCard = hand[two];
    hand[two] = trump;
    this.exchangedBy = seat;
    this.moves.push({ seat, exchange: true });
  }

  /**
   * Plays a card. When the trick completes, its winner takes the cards, everyone
   * draws one card starting with the winner while the pile lasts, and the winner leads.
   * @param {Seat} seat
   * @param {CardData} card Matched by rank and suit, so a plain JSON card works; the hand's own Card is kept.
   * @throws {Error} If the move is illegal; the game is left unchanged.
   */
  play(seat, card) {
    if (this.over) throw new Error('game is over');
    if (seat !== this.turn) throw new Error('not your turn');
    const hand = this.hands[seat];
    const index = hand.findIndex((c) => c.equals(card));
    if (index === -1) throw new Error('card not in hand');
    if (!this.playable(seat).includes(hand[index])) throw new Error('card not allowed now');

    const [played] = hand.splice(index, 1);
    this.moves.push({ seat, card: played });
    this.trick.push({ seat, card: played });
    this.turn = /** @type {Seat} */ ((seat + 1) % this.players);
    if (this.trick.length < this.players) return;

    const winner = trickWinner(this.trick, this.trumpSuit).seat;
    this.won[winner % 2].push(...this.trick.map((p) => p.card));
    this.lastTrick = this.trick;
    this.trick = [];
    this.turn = winner;
    // While the pile lasts, everyone draws, winner first. It always holds whole rounds:
    // 40 cards less the hands is a multiple of the players.
    this.pile.splice(0, this.players).forEach((card, i) => {
      this.hands[(winner + i) % this.players].push(card);
    });
  }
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
