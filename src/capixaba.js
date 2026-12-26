// @ts-check
// Bisca Capixaba, the 4-player Bisca of Espírito Santo, Brazil, as described at
// https://www.pagat.com/aceten/bisca.html and, where they differ,
// https://jogarbisca.com.br/regras/bisca-capixaba. Two teams play a match to 4 game
// points, scored for each deal and, at once, for "Heley" plays of the Ace and 7
// of trumps; hearts as trumps raise the stakes. Play is as in Bisca, and players
// draw after each trick, winner first. Any card may be played, except that the Ace of
// trumps must wait for the 7, and the last player to a trick cannot play the 7,
// safe from the Ace. Partners show each other their hands at the start
// of the deal and when the pile runs out.
import { Game, HAND_SIZE, cardFromJSON, makeDeck, shuffle } from './rules.js';

/** @typedef {import('./rules.js').Card} Card */
/** @typedef {import('./rules.js').Seat} Seat */
/** @typedef {import('./rules.js').Play} Play */
/** @typedef {import('./rules.js').View} View */
/** @typedef {import('./rules.js').MoveData} MoveData */
/** @typedef {import('./rules.js').CardData} CardData */
/** @typedef {import('./rules.js').Suit} Suit */

/** The game points that win a match. */
export const MATCH_TARGET = 4;

/** @type {Suit} The suit of trumps when the deck is knocked instead of cut. */
const KNOCK_TRUMPS = '♥';

/**
 * Game points for each way of scoring: normally, and when hearts are trumps.
 * @type {Record<AwardKind, [number, number]>}
 */
const AWARD_POINTS = {
  // At the end of a deal: 61 to 89 card points; 90 or more while the other team
  // took under 31 (always so, as there are 120); every card point.
  game: [1, 2],
  capote: [2, 3],
  all: [4, 4],
  // During play, the Ace of trumps played on the 7 in one trick: directly after an
  // opponent's; fourth, on an opponent's 7 led; on a partner's (their opponents
  // score). And the 7 led to the first trick and not beaten.
  heley: [1, 2],
  heleyDeRoda: [2, 3],
  heleyDeParceiros: [2, 3],
  rodarO7: [1, 2],
};

/** @typedef {'game' | 'capote' | 'all' | 'heley' | 'heleyDeRoda' | 'heleyDeParceiros' | 'rodarO7'} AwardKind */
/** @typedef {{ readonly team: 0 | 1, readonly kind: AwardKind, readonly points: number }} Award Game points scored. */

/**
 * @typedef {object} MatchView
 * @property {[number, number]} points Game points by team, this deal's included.
 * @property {Award[]} awards Scored in this deal, in order.
 * @property {0 | 1 | null} winner The team that won the match, once it is over.
 * @property {boolean} knocked Whether hearts were made trumps by knocking.
 * @property {boolean} sevenPlayed Whether the 7 of trumps has been played, so that the Ace may be.
 * @property {Seat | null} exchangedBy Who exchanged the 2 of trumps for the trump card, if anyone has.
 */

/**
 * Everything needed to restore a deal: a saved game, with how trumps were chosen
 * and the match score before it.
 * @typedef {import('./rules.js').SavedGame & { cut: boolean, before: [number, number] }} SavedDeal
 */

/** @param {Card} card */
const isAceOrSeven = (card) => card.rank === 'A' || card.rank === '7';

/** One deal of a match. */
export class Capixaba extends Game {
  /**
   * Shuffles and deals. If the deck was cut, the dealer turns up the trump card
   * from the top of the deck, burying any Ace or 7 back in it at random and turning
   * up the next; it lies under the pile, drawn last. If it was knocked, hearts are
   * trumps and there is no trump card.
   * @param {Seat} dealer
   * @param {boolean} cut Chosen by the player after the dealer: cut, or knock for hearts.
   * @param {[number, number]} before Game points by team from earlier deals.
   * @param {readonly Card[]} [deck] All 40 cards, shuffled.
   * @param {() => number} [random] Returns a float in [0, 1); places the buried cards.
   */
  static deal(dealer, cut, before, deck = shuffle(makeDeck()), random = Math.random) {
    if (!cut) return new Capixaba(dealer, deck, cut, before);
    const turned = deck.findIndex((c) => !isAceOrSeven(c));
    const rest = deck.slice(turned + 1);
    // Left on top, the buried cards would be dealt first, favouring the player who cut.
    for (const card of deck.slice(0, turned)) {
      rest.splice(Math.floor(random() * (rest.length + 1)), 0, card);
    }
    return new Capixaba(dealer, [...rest, deck[turned]], cut, before);
  }

  /**
   * @param {Seat} dealer
   * @param {readonly Card[]} deck All 40 cards in dealing order; when cut, the trump card is last.
   * @param {boolean} cut
   * @param {[number, number]} before
   */
  constructor(dealer, deck, cut, before) {
    super(4, dealer, deck);
    /** @readonly */ this.cut = cut;
    /** @readonly Game points by team from earlier deals. */ this.before = before;
    /** @type {Award[]} Scored in this deal, in order. */
    this.awards = [];
    /** @type {Seat | null} Who exchanged the 2 of trumps for the trump card, if anyone has. */
    this.exchangedBy = null;
    if (!cut) {
      this.trumpCard = null;
      this.trumpSuit = KNOCK_TRUMPS;
    } else if (this.trumpCard && isAceOrSeven(this.trumpCard)) {
      throw new Error('the trump card cannot be an Ace or 7');
    }
  }

  /**
   * @param {SavedDeal} data
   * @returns {Capixaba}
   */
  static fromJSON({ dealer, deck, cut, before, moves }) {
    const deal = new Capixaba(dealer, deck.map(cardFromJSON), cut, before);
    moves.forEach((move) => deal.replay(move));
    return deal;
  }

  /** @returns {SavedDeal} */
  toJSON() {
    return { ...super.toJSON(), cut: this.cut, before: this.before };
  }

  /** @param {MoveData} move */
  replay(move) {
    if ('exchange' in move) this.exchange(move.seat);
    else super.replay(move);
  }

  /** @returns {[number, number]} Game points by team, this deal's included. */
  get matchPoints() {
    const scored = (/** @type {0 | 1} */ team) =>
      this.before[team] + this.awards.filter((a) => a.team === team).reduce((total, a) => total + a.points, 0);
    return [scored(0), scored(1)];
  }

  /**
   * The team that won the match, which can happen mid-deal. Nothing more is
   * scored once it is won, so only one team can reach the target.
   * @returns {0 | 1 | null}
   */
  get matchWinner() {
    const [a, b] = this.matchPoints;
    return a >= MATCH_TARGET ? 0 : b >= MATCH_TARGET ? 1 : null;
  }

  /** The deal is over when every card is played, or as soon as the match is won. */
  get over() {
    return super.over || this.matchWinner !== null;
  }

  /**
   * Whether a player may now exchange the 2 of trumps for the trump card: only
   * when the deck was cut, and before they play to the first trick.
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

  /** Whether the 7 of trumps has been played, to this trick or an earlier one. */
  get sevenPlayed() {
    return this.moves.some((m) => 'card' in m && m.card.rank === '7' && m.card.suit === this.trumpSuit);
  }

  /**
   * The Ace of trumps cannot be played before the 7 of trumps has been. And the last
   * player to a trick cannot play the 7 ("7 no fundo"), where no Ace could follow it,
   * unless they hold the Ace themselves. A player's last card may always be played.
   * There is always a card to play, as at most one of the two is ever barred.
   * @param {Seat} seat
   * @returns {readonly Card[]}
   */
  playable(seat) {
    const hand = this.hands[seat];
    const lastToTrick = seat === this.turn && this.trick.length === this.players - 1;
    const isTrump = (/** @type {Card} */ c, /** @type {string} */ rank) => c.rank === rank && c.suit === this.trumpSuit;
    if (hand.length === 1) return hand;
    if (hand.some((c) => isTrump(c, 'A'))) return this.sevenPlayed ? hand : hand.filter((c) => !isTrump(c, 'A'));
    return lastToTrick ? hand.filter((c) => !isTrump(c, '7')) : hand;
  }

  /**
   * Partners show each other their hands at the start of the deal and again when
   * the pile runs out. A player sees their partner's until they play a card
   * themselves, as only until then do they hold a full hand.
   * @param {Seat} seat
   * @returns {Card[] | null}
   */
  partnerHand(seat) {
    const showing = this.lastTrick === null || this.pile.length === 0;
    if (this.over || !showing || this.hands[seat].length < HAND_SIZE) return null;
    return [...this.hands[(seat + 2) % 4]];
  }

  /**
   * @param {Seat} seat
   * @returns {View}
   */
  viewFor(seat) {
    const winner = this.matchWinner;
    return {
      ...super.viewFor(seat),
      partnerHand: this.partnerHand(seat),
      canExchange: this.canExchange(seat),
      match: {
        points: this.matchPoints,
        awards: [...this.awards],
        winner,
        knocked: !this.cut,
        sevenPlayed: this.sevenPlayed,
        exchangedBy: this.exchangedBy,
      },
    };
  }

  /**
   * Plays a card, then scores any Heley it makes and, at the end of the deal, the deal.
   * @param {Seat} seat
   * @param {CardData} card
   */
  play(seat, card) {
    if (this.over) throw new Error('game is over');
    const firstTrick = this.lastTrick === null;
    // Every trick but this one is already captured.
    const lastTrick = this.won[0].length + this.won[1].length + this.players === 40;
    super.play(seat, card);
    // The trick the card went to: still in progress, or just completed.
    const plays = this.trick.length > 0 ? this.trick : /** @type {Play[]} */ (this.lastTrick);
    this.scoreHeley(plays, lastTrick);
    // A Heley can win the match, and then nothing more is scored.
    if (firstTrick && this.trick.length === 0 && this.matchWinner === null) this.scoreRodarO7(plays);
    if (super.over && this.matchWinner === null) this.scoreDeal();
  }

  /**
   * When the Ace of trumps is played to a trick that already holds the 7. Between
   * partners it does not count in the last trick, where they have no other card.
   * @param {readonly Play[]} plays The trick, ending with the card just played.
   * @param {boolean} lastTrick Whether it is the last of the deal.
   */
  scoreHeley(plays, lastTrick) {
    const ace = plays.length - 1;
    const isTrump = (/** @type {Play} */ p, /** @type {string} */ rank) => p.card.rank === rank && p.card.suit === this.trumpSuit;
    const seven = plays.findIndex((p) => isTrump(p, '7'));
    if (seven === -1 || !isTrump(plays[ace], 'A')) return;
    const aceTeam = /** @type {0 | 1} */ (plays[ace].seat % 2);
    if (plays[seven].seat % 2 === aceTeam) {
      if (!lastTrick) this.award(/** @type {0 | 1} */ (1 - aceTeam), 'heleyDeParceiros');
    } else {
      this.award(aceTeam, ace - seven === 1 ? 'heley' : 'heleyDeRoda');
    }
  }

  /**
   * The 7 of trumps led to the first trick and not beaten by the Ace.
   * @param {readonly Play[]} plays The first trick, completed.
   */
  scoreRodarO7(plays) {
    const [lead] = plays;
    const isTrump = (/** @type {string} */ rank) => (/** @type {Play} */ p) => p.card.rank === rank && p.card.suit === this.trumpSuit;
    if (isTrump('7')(lead) && !plays.some(isTrump('A'))) this.award(/** @type {0 | 1} */ (lead.seat % 2), 'rodarO7');
  }

  /** At the end of a deal, the team with 61 or more card points scores; at 60 each, nobody does. */
  scoreDeal() {
    const scores = this.scores;
    const team = scores[0] > 60 ? 0 : scores[1] > 60 ? 1 : null;
    if (team === null) return;
    const other = scores[1 - team];
    this.award(team, other === 0 ? 'all' : other < 31 ? 'capote' : 'game');
  }

  /**
   * @param {0 | 1} team
   * @param {AwardKind} kind
   */
  award(team, kind) {
    const [normal, hearts] = AWARD_POINTS[kind];
    this.awards.push({ team, kind, points: this.trumpSuit === '♥' ? hearts : normal });
  }
}
