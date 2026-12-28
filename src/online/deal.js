// @ts-check
/**
 * @file A deal between people, none of whom needs to trust another, nor the host. Each
 * has a SharedDeal, sees only their own cards in it, and checks what the others do.
 * The cards are in a SecretDeck, of the library secret-deck: this only tells, from the
 * rules, who may see each card and when. It knows nothing of the UI or the network.
 *
 * The game is not kept: it follows from the deck and what each has announced, and is
 * played again from the start whenever something comes.
 */
import { OTHER_VERSION, SENT_APART, SecretDeck, TOLD, TOLD_APART } from 'secret-deck';
import { chooseCard, choosesToKnock } from '../game/bot.js';
import { Mineira, isAceOrSeven } from '../game/mineira.js';
import { Game, gamesWon, makeDeck } from '../game/rules.js';

/** @typedef {import('../game/rules.js').Card} Card */
/** @typedef {import('../game/rules.js').CardData} CardData */
/** @typedef {import('../game/rules.js').Seat} Seat */
/** @typedef {import('../game/rules.js').View} View */
/** @typedef {number} Place Of a card in the deck, from the first one dealt. */

/**
 * What a player announces. ace: when the 7 of trumps is played last to a trick, where
 * the Ace is that allows it, to show it.
 * @typedef {{ knock: boolean } | { play: Place, ace?: Place } | { exchange: Place }} Move
 */

/**
 * What a player also announces, though it is no move: whose move their browser did not allow.
 * @typedef {{ foul: Seat }} Remark
 */

/**
 * Why a deal cannot go on. refused: a move is not allowed, for the browser of `by`.
 * sentApart: not all were sent the same deck while
 * shuffling. version: someone has another version of the game. failed: the deck is broken,
 * by who knows what.
 * @typedef {{ kind: 'refused', seat: Seat, by: Seat } | { kind: 'sentApart' } | { kind: 'version' } | { kind: 'failed' }} Problem
 */

/**
 * What all must agree on. It stays as it was first told: with another dealer, or
 * someone else in a seat, we would let them see cards that are not theirs.
 * @typedef {object} Terms
 * @property {string} id Never used for another deal.
 * @property {readonly string[]} ids By seat, who plays there, for the network or, for a bot, its partner, who has its cards.
 * @property {Seat} dealer
 * @property {[number, number]} before Game points by team from earlier deals of the match or, in Bisca for 2, games won by each.
 */

/** @typedef {{ deck: number, data: unknown }} Parcel For another player's receive(). */
/** @typedef {{ terms: Terms, seat: Seat, decks: any[] }} SavedDeal Has our secrets. */

/**
 * Where a deal is: the choice of the trump is awaited; or the trump card; it is an Ace or 7,
 * and another deck is needed; or the cards are dealt.
 * @typedef {'choice' | 'trump' | 'again' | 'dealt'} Stage
 */

const CARDS = makeDeck();

/** @type {Place} The trump card lies under the pile. */
const TRUMP = CARDS.length - 1;

/** Stands for a card that we cannot see, for a Game to move around. */
class FaceDown {
  /** Nobody can tell which card it is. */
  equals() {
    return false;
  }
}

/**
 * @param {readonly string[]} ids By seat, as in Terms.
 * @param {number} seat
 * @returns {boolean} Whether a bot plays there. It sits after the partner who has its cards.
 */
export const isBot = (ids, seat) => seat >= 2 && ids[seat] === ids[seat - 2];

/**
 * @param {readonly string[]} ids By seat, as in Terms.
 * @returns {boolean} Whether nobody has the cards of an opponent, as only partners sit apart.
 */
export const isFair = (ids) => ids.every((id, seat) => id !== ids[(seat + 1) % ids.length]);

/**
 * @param {Terms} terms
 * @param {Seat} seat
 */
const isPossible = ({ ids, dealer, before }, seat) =>
  (ids.length === 2 || ids.length === 4) &&
  before.length === 2 &&
  before.every((points) => Number.isInteger(points) && points >= 0) &&
  [dealer, seat].every((each) => Number.isInteger(each) && each >= 0 && each < ids.length);

/** A move that is not allowed. */
class Foul extends Error {
  /**
   * @param {Seat} seat Whose.
   * @param {unknown} cause
   */
  constructor(seat, cause) {
    super(String(cause));
    this.seat = seat;
  }
}

/** @param {Card} card */
const isFaceDown = (card) => card instanceof FaceDown;

/**
 * @param {Terms} terms
 * @param {string} id
 * @param {() => void} onChange
 * @returns {SharedDeal[]} The deal as each seat that is theirs has it: their own first, and then their bot's.
 */
export const dealsOf = (terms, id, onChange) =>
  terms.ids.flatMap((other, seat) => (other === id ? [new SharedDeal(terms, /** @type {Seat} */ (seat), onChange)] : []));

/**
 * @param {Terms} terms Of a deal that the host starts.
 * @param {SharedDeal | undefined} last Our own copy of the one before, with the same host.
 * @returns {'right' | 'wrong' | 'unknown'} Whether its score is that of a new match, or count of games, or what comes of the last deal, or that
 *   of the last dealt again, while it does not count for us. Unknown without a copy of the last deal with the same people, as after it was lost.
 */
export function checkScore({ ids, dealer, before }, last) {
  if (before.every((points) => points === 0)) return 'right';
  if (!last || last.terms.ids.join() !== ids.join()) return 'unknown';
  // The same again only while it does not count for us: once it does, nobody can void it.
  const possible = [...(last.over ? [last.next] : []), ...(last.agreed ? [] : [last.terms])];
  return possible.some((terms) => terms.dealer === dealer && terms.before.join() === before.join()) ? 'right' : 'wrong';
}

export class SharedDeal {
  /** Whether the game is being brought up to date, and whether to do so once more. */
  #following = false;
  #again = false;
  /** @type {Stage} */
  #stage = 'choice';

  /**
   * @param {Terms} terms
   * @param {Seat} seat Ours.
   * @param {() => void} onChange Called when there is something new to show, save or send.
   * @param {any[]} [decks] Saved ones, to go on with.
   */
  constructor(terms, seat, onChange, decks = []) {
    if (!isPossible(terms, seat)) throw new Error('not a possible deal');
    /** @readonly */ this.terms = terms;
    /** @readonly */ this.seat = seat;
    /** @readonly */ this.onChange = onChange;
    /** Whose move we did not allow, if any. @type {Seat | null} */
    this.foul = null;
    /** @type {Game | null} As far as we can see it. Null until trumps are known. */
    this.game = null;
    /** @type {Card[]} By place, those of the game. */
    this.cards = [];
    /** @type {SecretDeck[]} The last one is played with: the others had an Ace or 7 for trump card. */
    this.decks = decks.map((deck) => SecretDeck.fromJSON(deck, () => this.#changed()));
    if (decks.length === 0) this.#newDeck();
    this.#follow();
  }

  /**
   * @param {SavedDeal} saved
   * @param {() => void} onChange
   */
  static fromJSON({ terms, seat, decks }, onChange) {
    return new SharedDeal(terms, seat, onChange, decks);
  }

  /**
   * @param {SavedDeal[]} saved
   * @param {() => void} onChange
   * @returns {SharedDeal[] | null} Null if another version of the game saved them: their keys are of no use.
   */
  static allFromJSON(saved, onChange) {
    try {
      return saved.map((deal) => SharedDeal.fromJSON(deal, onChange));
    } catch (error) {
      if (error instanceof Error && error.message === OTHER_VERSION) return null;
      throw error;
    }
  }

  /** @returns {SavedDeal} */
  toJSON() {
    return { terms: this.terms, seat: this.seat, decks: this.decks.map((deck) => deck.toJSON()) };
  }

  /** How many play. */
  get players() {
    return this.terms.ids.length;
  }

  /** Whether it is of Bisca Mineira, rather than Bisca. */
  get isMineira() {
    return this.players === 4;
  }

  get deck() {
    return this.decks[this.decks.length - 1];
  }

  /** Whether all cards were played, or the match won. */
  get over() {
    return this.game?.over ?? false;
  }

  /** Whether the deal is over, and all checked its cards and that they were told the same. Nobody can spoil it any more. */
  get agreed() {
    return this.over && this.foul === null && this.deck.verified;
  }

  /**
   * Whether the deal is over, but someone told us other plays than the rest did, at the end. A
   * bad loser who lies to the host alone could; the host then goes on with their own result,
   * which those it counts for take.
   */
  get toldApart() {
    return this.over && this.foul === null && this.decks.every((deck) => deck.broken === null || deck.broken === TOLD_APART) && this.deck.broken === TOLD_APART;
  }

  /** @returns {Problem | null} */
  get problem() {
    if (this.foul !== null) return { kind: 'refused', seat: this.foul, by: this.seat };
    const broken = this.decks.map((deck) => deck.broken).filter((reason) => reason !== null);
    if (broken.includes(OTHER_VERSION)) return { kind: 'version' };
    if (broken.includes(SENT_APART)) return { kind: 'sentApart' };
    if (broken.some((reason) => reason !== TOLD)) return { kind: 'failed' };
    if (this.agreed) return null;
    for (const by of this.#others) {
      const seat = this.#remark(by, 'foul');
      if (seat !== undefined) return this.terms.ids[seat] === undefined ? { kind: 'failed' } : { kind: 'refused', seat, by };
    }
    return broken.length > 0 ? { kind: 'failed' } : null;
  }

  /** Whether the deal cannot go on. */
  get spoiled() {
    return this.problem !== null;
  }

  /** @returns {Pick<Terms, 'dealer' | 'before'>} Of the deal after this one, once it is over. In Bisca Mineira, it goes on with the match, until it is won; in Bisca for 2, with the count of games won. */
  get next() {
    const { game } = this;
    const dealer = this.#afterDealer;
    if (game instanceof Mineira) return { dealer, before: game.matchWinner === null ? game.matchPoints : [0, 0] };
    return { dealer, before: gamesWon(this.terms.before, game?.winner ?? null) };
  }

  /** @returns {Seat | null} Who is choosing the trump, in Bisca Mineira. */
  get chooser() {
    return this.isMineira && this.#knocked() === undefined ? this.#afterDealer : null;
  }

  /** @returns {View | null} What we see, or null before we have a hand. While waiting for a card we drew, as if nobody had drawn yet. */
  get view() {
    if (!this.game) return null;
    const { game, seat } = this;
    const view = game.viewFor(seat);
    const partnerHand = view.partnerHand?.some(isFaceDown) ? null : view.partnerHand;
    if (!view.hand.some(isFaceDown)) return { ...view, partnerHand };
    if (view.lastTrick === null) return null;
    return {
      ...view,
      hand: view.hand.filter((card) => !isFaceDown(card)),
      playable: [],
      partnerHand: null,
      handCounts: view.handCounts.map((count) => count - 1),
      trumpCard: game.trumpCard,
      pileSize: view.pileSize + view.players,
    };
  }

  /** Until there is nothing left to work out by ourselves. */
  async idle() {
    for (let deck; deck !== this.deck;) {
      deck = this.deck;
      await deck.idle();
    }
  }

  /** @returns {Seat[]} Who may not have all that is for them. */
  get waiting() {
    return /** @type {Seat[]} */ ([...this.terms.ids.keys()].filter((seat) => this.decks.some((deck) => deck.waiting.includes(seat))));
  }

  /**
   * @param {Seat} to
   * @returns {Parcel[]} All that is for them, even if nothing is new. Save the deal before sending it, and do send it.
   */
  parcelsFor(to) {
    return this.decks.map((deck, index) => ({ deck: index, data: deck.outgoing(to) }));
  }

  /**
   * @param {Seat} from Who sent it, as the network tells.
   * @param {any} parcel
   */
  receive(from, parcel) {
    // They may already be at a deck that we do not know to be needed: they will send it again.
    if (Number.isInteger(parcel?.deck)) this.decks[parcel.deck]?.receive(from, parcel.data);
  }

  /** @param {boolean} knock Whether to knock for hearts, or have a trump card turned up. */
  chooseTrump(knock) {
    if (this.chooser !== this.seat) throw new Error('not yours to choose');
    this.deck.announce({ knock });
  }

  /**
   * Plays one of our cards.
   * @param {CardData} data
   * @throws {Error} If it is not allowed; the deal is left unchanged.
   */
  play(data) {
    const { game, seat } = this;
    if (this.spoiled || !game || game.over || !this.view) throw new Error('no game now');
    if (game.turn !== seat) throw new Error('not your turn');
    const card = this.view.playable.find((c) => c.equals(data));
    if (!card) throw new Error('card not allowed now');
    const ace = game instanceof Mineira ? game.neededFor(seat, card) : undefined;
    this.#show(card);
    if (ace) this.#show(ace);
    this.deck.announce({ play: this.cards.indexOf(card), ...(ace && { ace: this.cards.indexOf(ace) }) });
  }

  /** Exchanges our 2 of trumps for the trump card. */
  exchange() {
    const { game, seat } = this;
    if (this.spoiled || !game?.canExchange(seat)) throw new Error('cannot exchange');
    const two = /** @type {Card} */ (game.hands[seat].find((c) => c.rank === '2' && c.suit === game.trumpSuit));
    this.#show(two);
    this.deck.announce({ exchange: this.cards.indexOf(two) });
  }

  /** @param {Card} card One of ours, for all to see. */
  #show(card) {
    this.deck.reveal(this.cards.indexOf(card), 'all');
  }

  /** @returns {Seat} */
  get #afterDealer() {
    return /** @type {Seat} */ ((this.terms.dealer + 1) % this.players);
  }

  /** @returns {Seat[]} */
  get #others() {
    return /** @type {Seat[]} */ ([...this.terms.ids.keys()].filter((seat) => seat !== this.seat));
  }

  /**
   * @param {Seat} seat
   * @param {'foul'} kind
   * @returns {any} The first one that they announced, if any. Do not trust it.
   */
  #remark(seat, kind) {
    return this.decks.flatMap((deck) => deck.saidBy(seat)).find((said) => said?.[kind] !== undefined)?.[kind];
  }

  /**
   * Tells the others, unless it is already done.
   * @param {Remark} remark
   */
  #tell(remark) {
    if (this.#remark(this.seat, 'foul') === undefined) this.deck.announce(remark);
  }

  #newDeck() {
    this.decks.push(new SecretDeck(`${this.terms.id}/${this.decks.length}`, CARDS.length, this.players, this.seat, () => this.#changed()));
  }

  #changed() {
    // Revealing a card, below, is also a change.
    this.#again = true;
    if (this.#following) return;
    this.#follow();
    this.onChange();
  }

  /** Brings the game up to date, and lets the others see what they may. */
  #follow() {
    this.#following = true;
    try {
      do {
        this.#again = false;
        if (this.foul === null) this.#bringUpToDate();
        this.#goOn();
      } while (this.#again);
    } finally {
      this.#following = false;
    }
  }

  #bringUpToDate() {
    try {
      this.#stage = this.#replay();
    } catch (error) {
      if (!(error instanceof Foul)) throw error;
      console.warn('A move is not allowed:', error);
      this.foul = error.seat;
    }
  }

  /** @returns {boolean | undefined} Whether the deck was knocked on, in Bisca Mineira, once it is chosen. It is announced with the first deck. */
  #knocked() {
    return this.decks[0].saidBy(this.#afterDealer).find((move) => typeof move?.knock === 'boolean')?.knock;
  }

  /** Whether a trump card is turned up: not if the deck was knocked. */
  get #hasTrumpCard() {
    return !this.isMineira || this.#knocked() === false;
  }

  /**
   * Plays the game again, as far as we can see it. It only works out where the deal is.
   * @returns {Stage}
   */
  #replay() {
    const { dealer, before } = this.terms;
    const { deck, isMineira } = this;
    if (isMineira && this.#knocked() === undefined) return 'choice';
    if (this.#hasTrumpCard) {
      const trump = deck.cardAt(TRUMP);
      if (trump === null) return 'trump';
      if (isMineira && isAceOrSeven(CARDS[trump])) return 'again';
    }
    this.cards = CARDS.map((_, place) => CARDS[deck.cardAt(place) ?? -1] ?? new FaceDown());
    this.game = isMineira ? new Mineira(dealer, this.cards, !this.#hasTrumpCard, before) : new Game(2, dealer, this.cards);
    this.#playMoves(this.game);
    return 'dealt';
  }

  /**
   * Does in a new game what each has announced, up to the first card that we cannot see yet.
   * @param {Game} game
   * @throws {Foul} If it is not allowed.
   */
  #playMoves(game) {
    /** @type {any[][]} What each has yet to do. The order between players follows from the rules. */
    const moves = game.hands.map((_, seat) => this.deck.saidBy(seat).filter((said) => !['knock', 'foul'].some((kind) => said?.[kind] !== undefined)));
    /**
     * @param {number} seat
     * @param {Place} place
     * @returns {boolean} Whether they have the card there, and we can see it.
     */
    const shown = (seat, place) => {
      if (!game.hands[seat].includes(this.cards[place])) throw new Error('they do not have that card');
      return !isFaceDown(this.cards[place]);
    };
    /**
     * @param {number} seat
     * @returns {boolean} Whether they do the next thing they announced, or it cannot be yet.
     */
    const goOn = (seat) => {
      const [move] = moves[seat];
      try {
        if (move?.exchange !== undefined) {
          if (!shown(seat, move.exchange)) return false;
          // A partner, who sees the whole hand, has to find out just as the others do.
          const card = this.cards[move.exchange];
          if (card.rank !== '2' || card.suit !== game.trumpSuit) throw new Error('that is not the 2 of trumps');
          game.exchange(/** @type {Seat} */ (seat));
        } else {
          if (!move || seat !== game.turn || !shown(seat, move.play) || (move.ace !== undefined && !shown(seat, move.ace))) return false;
          game.play(seat, this.cards[move.play]);
        }
      } catch (error) {
        throw new Foul(/** @type {Seat} */ (seat), error);
      }
      moves[seat].shift();
      return true;
    };
    while (!game.over && !game.hands[this.seat].some(isFaceDown)) {
      // Before their first card, a player can exchange at any moment: it makes no difference to the others' plays,
      // which go on while we cannot see the card yet.
      const exchanged = moves.findIndex(([move], seat) => move?.exchange !== undefined && goOn(seat)) !== -1;
      if (!exchanged && !goOn(game.turn)) return;
    }
  }

  /** Does what is ours to do where the deal is. Only here are cards revealed, bar those that we play. */
  #goOn() {
    const { deck } = this;
    if (deck.broken !== null) return;
    if (this.foul !== null) return this.#tell({ foul: this.foul });
    if (this.#stage === 'choice' || !deck.ready) return;
    if (this.#hasTrumpCard) deck.reveal(TRUMP, 'all');
    if (this.#stage === 'again') {
      this.#newDeck();
      this.#again = true;
    }
    if (this.#stage === 'dealt') this.#revealHands();
  }

  /** Lets each player see the cards they have by now and, in Bisca Mineira, our partner ours, when partners show them. */
  #revealHands() {
    const { deck, seat, cards } = this;
    const game = /** @type {Game} */ (this.game);
    // For a card put twice in the deck, or chosen, or a move told otherwise to some, to be found out.
    if (game.over) return deck.finish();
    game.hands.forEach((hand, player) => {
      const isShown = player === seat && game instanceof Mineira && game.showsHand(seat);
      for (const card of hand) {
        const place = cards.indexOf(card);
        if (player !== seat) deck.reveal(place, player);
        else if (isShown && !isFaceDown(card)) deck.reveal(place, (seat + 2) % 4);
      }
    });
  }
}

/**
 * @param {readonly SharedDeal[]} deals Those of a person and then of their bot, if they have one.
 * @returns {SharedDeal | undefined} The bot's, once it has something to do, and can.
 */
export const botToMove = (deals) =>
  deals.slice(1).find(({ seat, view, chooser, spoiled, over }) => !spoiled && !over && (chooser === seat || (view?.turn === seat && view.playable.length > 0)));

/**
 * Makes a bot's move, from what it alone can see: chooses the trump, exchanges the 2 of
 * trumps when it may, as the trump card is always worth more, or plays.
 * @param {SharedDeal} deal Its own.
 */
export function moveIn(deal) {
  const { chooser, view, terms } = deal;
  if (chooser !== null) return deal.chooseTrump(choosesToKnock(terms.dealer, terms.before));
  if (view?.canExchange) return deal.exchange();
  if (view) deal.play(chooseCard(view));
}
