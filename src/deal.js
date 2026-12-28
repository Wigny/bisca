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
import { SecretDeck, TOLD } from 'secret-deck';
import { Mineira, isAceOrSeven } from './mineira.js';
import { Game, makeDeck } from './rules.js';

/** @typedef {import('./rules.js').Card} Card */
/** @typedef {import('./rules.js').CardData} CardData */
/** @typedef {import('./rules.js').Seat} Seat */
/** @typedef {import('./rules.js').View} View */
/** @typedef {number} Place Of a card in the deck, from the first one dealt. */

/**
 * What a player announces. ace: when the 7 of trumps is played last to a trick, where
 * the Ace is that allows it, to show it.
 * @typedef {{ cut: boolean } | { play: Place, ace?: Place } | { exchange: Place }} Move
 */

/**
 * What all must agree on. It stays as it was first told: with another dealer, or
 * someone else in a seat, we would let them see cards that are not theirs.
 * @typedef {object} Terms
 * @property {string} id Never used for another deal.
 * @property {readonly string[]} ids By seat, who plays there, for the network or, for a bot, its partner, who has its cards.
 * @property {Seat} dealer
 * @property {[number, number]} before Game points by team from earlier deals.
 */

/** @typedef {{ deck: number, data: unknown }} Parcel For another player's receive(). */
/** @typedef {{ terms: Terms, seat: Seat, decks: any[] }} SavedDeal Has our secrets. */

/**
 * Where a deal is: the cut or knock is awaited; or the trump card; it is an Ace or 7,
 * and another deck is needed; or the cards are dealt.
 * @typedef {'cut' | 'trump' | 'again' | 'dealt'} Stage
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
const isPossible = ({ ids, dealer }, seat) =>
  (ids.length === 2 || ids.length === 4) && [dealer, seat].every((each) => Number.isInteger(each) && each >= 0 && each < ids.length);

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

export class SharedDeal {
  /** Whether the game is being brought up to date, and whether to do so once more. */
  #following = false;
  #again = false;
  /** @type {Stage} */
  #stage = 'cut';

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
    /** Why the deal cannot go on, if a player broke the rules. @type {string | null} */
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

  /** Whether the deal cannot go on. Once it is over, others cannot spoil it by saying so. */
  get spoiled() {
    if (this.foul !== null) return true;
    const broken = this.decks.map((deck) => deck.broken).filter((reason) => reason !== null);
    return this.over ? broken.some((reason) => reason !== TOLD) : broken.length > 0;
  }

  /** @returns {Seat | null} Who is choosing to cut or knock, in Bisca Mineira. */
  get cutter() {
    return this.isMineira && this.#cut() === undefined ? this.#afterDealer : null;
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

  /** @param {boolean} cut Whether to cut the deck, or knock. */
  cut(cut) {
    if (this.cutter !== this.seat) throw new Error('not yours to cut');
    this.deck.announce({ cut });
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

  /** In Bisca Mineira, exchanges our 2 of trumps for the trump card. */
  exchange() {
    const { game, seat } = this;
    if (this.spoiled || !(game instanceof Mineira) || !game.canExchange(seat)) throw new Error('cannot exchange');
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
        if (this.foul === null) this.#stage = this.#replay();
        this.#goOn();
      } while (this.#again);
    } catch (error) {
      console.warn('A player broke the rules:', error);
      this.foul = String(error);
    }
    this.#following = false;
  }

  /** @returns {boolean | undefined} Whether the deck was cut, or knocked, in Bisca Mineira. It is announced with the first deck. */
  #cut() {
    return this.decks[0].saidBy(this.#afterDealer).find((move) => typeof move?.cut === 'boolean')?.cut;
  }

  /** Whether a trump card is turned up: not if the deck was knocked. */
  get #hasTrumpCard() {
    return !this.isMineira || this.#cut() === true;
  }

  /**
   * Plays the game again, as far as we can see it. It only works out where the deal is.
   * @returns {Stage}
   */
  #replay() {
    const { dealer, before } = this.terms;
    const { deck, isMineira } = this;
    if (isMineira && this.#cut() === undefined) return 'cut';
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
   * @throws {Error} If it is not allowed.
   */
  #playMoves(game) {
    /** @type {any[][]} What each has yet to do. The order between players follows from the rules. */
    const moves = game.hands.map((_, seat) => this.deck.saidBy(seat).filter((move) => move?.cut === undefined));
    /**
     * @param {number} seat
     * @param {Place} place
     * @returns {boolean} Whether they have the card there, and we can see it.
     */
    const shown = (seat, place) => {
      if (!game.hands[seat].includes(this.cards[place])) throw new Error('they do not have that card');
      return !isFaceDown(this.cards[place]);
    };
    while (!game.over && !game.hands[this.seat].some(isFaceDown)) {
      // Before their first card, a player can exchange at any moment: it makes no difference to the others' plays,
      // which go on while we cannot see the card yet.
      const exchanger = moves.findIndex(([move], seat) => move?.exchange !== undefined && shown(seat, move.exchange));
      if (exchanger !== -1) {
        if (!(game instanceof Mineira)) throw new Error('move not allowed in this game');
        const place = moves[exchanger][0].exchange;
        // A partner, who sees the whole hand, has to find out just as the others do.
        if (this.cards[place].rank !== '2' || this.cards[place].suit !== game.trumpSuit) throw new Error('that is not the 2 of trumps');
        game.exchange(/** @type {Seat} */ (exchanger));
        moves[exchanger].shift();
        continue;
      }
      const { turn } = game;
      const [move] = moves[turn];
      if (!move || move.exchange !== undefined || !shown(turn, move.play) || (move.ace !== undefined && !shown(turn, move.ace))) return;
      game.play(turn, this.cards[move.play]);
      moves[turn].shift();
    }
  }

  /** Does what is ours to do where the deal is. Only here are cards revealed, bar those that we play. */
  #goOn() {
    const { deck } = this;
    if (this.#stage === 'cut' || !deck.ready || deck.broken !== null || this.foul !== null) return;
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
    // For a card put twice in the deck, to learn where it was, to be found out.
    if (game.over) return cards.forEach((_, place) => deck.reveal(place, 'all'));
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
