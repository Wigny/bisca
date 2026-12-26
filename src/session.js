// @ts-check
/**
 * @file A table and the people at it: who sits where, the games they play, and
 * what each of them may see. Only the host holds one. It knows nothing of the UI
 * or the network: people are ids, and what they do arrives as actions.
 */
import { chooseCard, chooseCut } from './bot.js';
import { Mineira } from './mineira.js';
import { Game, cardFromJSON } from './rules.js';

/** @typedef {import('./rules.js').Seat} Seat */
/** @typedef {import('./rules.js').CardData} CardData */
/** @typedef {import('./rules.js').View} View */
/** @typedef {{ id: string, name: string }} Person */

/**
 * What a person at the table asks for.
 * @typedef {{ type: 'sit', seat: Seat, name: string }
 *   | { type: 'cut', cut: boolean }
 *   | { type: 'play', card: CardData }
 *   | { type: 'exchange' }} Action
 */

/**
 * The table as one person sees it.
 * @typedef {object} State
 * @property {(string | null)[]} names By seat. Null is a free seat or, once started, a bot.
 * @property {Seat | null} seat Where this person sits.
 * @property {boolean} started
 * @property {string[]} missing Names of the people the game is paused for.
 * @property {Seat | null} cutter Who is choosing to cut or knock, before a deal of Bisca Mineira.
 * @property {number} deal Counts the deals, telling one from the next.
 * @property {View | null} view
 */

/**
 * @typedef {object} SavedSession
 * @property {2 | 4} players
 * @property {(Person | null)[]} seats
 * @property {boolean} started
 * @property {Seat} dealer
 * @property {[number, number]} before
 * @property {number} deal
 * @property {any} game
 */

/** The host's id. Everyone else has the id the network gives them. */
export const HOST = 'host';

export const MAX_NAME_LENGTH = 16;

export class Session {
  /** @param {2 | 4} players 2 play plain Bisca, and 4 Bisca Mineira. */
  constructor(players) {
    /** @readonly */ this.players = players;
    /** @type {(Person | null)[]} Null is a free seat or, once started, a bot. */
    this.seats = Array(players).fill(null);
    /** Ids of the people connected now. */
    this.present = new Set([HOST]);
    this.started = false;
    /** @type {Seat} */
    this.dealer = 0;
    /** @type {[number, number]} Game points by team from earlier deals of the match. */
    this.before = [0, 0];
    this.deal = 0;
    /** @type {Game | null} Null until the deck is cut or knocked. */
    this.game = null;
  }

  /**
   * Restores a saved session, with only the host present. People yet to start a
   * game choose their seats again; in a started one, their seats wait for them.
   * @param {SavedSession} data
   * @returns {Session}
   */
  static fromJSON({ players, seats, started, dealer, before, deal, game }) {
    const session = new Session(players);
    const saved = game && (players === 4 ? Mineira : Game).fromJSON(game);
    Object.assign(session, { started, dealer, before, deal, game: saved });
    session.seats = seats.map((person) => (started || person?.id === HOST ? person : null));
    return session;
  }

  /** @returns {SavedSession} */
  toJSON() {
    const { players, seats, started, dealer, before, deal, game } = this;
    return { players, seats, started, dealer, before, deal, game };
  }

  /** @returns {Person[]} The people the game is paused for. */
  get missing() {
    return this.seats.filter((person) => person !== null).filter(({ id }) => !this.present.has(id));
  }

  /** @returns {Seat | null} */
  get cutter() {
    return this.started && !this.game ? this.afterDealer : null;
  }

  get afterDealer() {
    return /** @type {Seat} */ ((this.dealer + 1) % this.players);
  }

  /** Whether the next move is a bot's. */
  get botTurn() {
    return this.game !== null && !this.game.over && this.missing.length === 0 && this.seats[this.game.turn] === null;
  }

  /**
   * @param {string} id
   * @returns {Seat | null}
   */
  seatOf(id) {
    const seat = this.seats.findIndex((person) => person?.id === id);
    return seat === -1 ? null : /** @type {Seat} */ (seat);
  }

  /**
   * @param {string} id
   * @returns {State}
   */
  stateFor(id) {
    const seat = this.seatOf(id);
    return {
      names: this.seats.map((person) => person && person.name),
      seat,
      started: this.started,
      missing: this.missing.map(({ name }) => name),
      cutter: this.cutter,
      deal: this.deal,
      view: this.game && seat !== null ? this.game.viewFor(seat) : null,
    };
  }

  /** @param {string} id */
  join(id) {
    this.present.add(id);
  }

  /**
   * Before the game starts, leaving frees the seat; after, the seat waits.
   * @param {string} id
   */
  leave(id) {
    this.present.delete(id);
    const seat = this.seatOf(id);
    if (!this.started && seat !== null) this.seats[seat] = null;
  }

  /**
   * @param {string} id
   * @param {Seat} seat
   * @param {string} name
   */
  sit(id, seat, name) {
    if (this.started) throw new Error('game already started');
    const taken = this.seats[seat];
    if (taken === undefined || (taken && taken.id !== id)) throw new Error('seat not free');
    const shown = String(name).trim().slice(0, MAX_NAME_LENGTH);
    if (!shown) throw new Error('name is empty');
    const from = this.seatOf(id);
    if (from !== null) this.seats[from] = null;
    this.seats[seat] = { id, name: shown };
  }

  /** Starts playing, with bots in the free seats. */
  start() {
    if (this.started) throw new Error('game already started');
    if (this.seatOf(HOST) === null) throw new Error('the host has no seat');
    this.started = true;
    this.newDeal(0, [0, 0]);
  }

  /**
   * After a game: another, with the deal passed to the next seat. In Bisca
   * Mineira, the next deal of the match or, once it is won, a new match.
   */
  next() {
    if (!this.game?.over) throw new Error('game is not over');
    const { game } = this;
    this.newDeal(this.afterDealer, game instanceof Mineira && game.matchWinner === null ? game.matchPoints : [0, 0]);
  }

  /**
   * In Bisca Mineira, the player after the dealer first chooses to cut the deck or
   * knock; a bot does so at once.
   * @param {Seat} dealer
   * @param {[number, number]} before
   */
  newDeal(dealer, before) {
    Object.assign(this, { dealer, before, deal: this.deal + 1, game: null });
    if (this.players === 2) this.game = new Game(2, dealer);
    else if (this.seats[this.afterDealer] === null) this.cut(chooseCut(dealer, before));
  }

  /** @param {boolean} cut Whether to cut, or knock. */
  cut(cut) {
    this.game = Mineira.deal(this.dealer, cut, this.before);
  }

  /** Makes the bot's move: an exchange of the 2 of trumps when it may, as the trump card is always worth more, or a play. */
  moveBot() {
    if (!this.botTurn) throw new Error("not a bot's turn");
    const game = /** @type {Game} */ (this.game);
    const view = game.viewFor(game.turn);
    if (view.canExchange && game instanceof Mineira) game.exchange(game.turn);
    else game.play(game.turn, chooseCard(view));
  }

  /**
   * Does what a person asks. The action may come from the network, so nothing
   * about it is trusted.
   * @param {string} id
   * @param {Action} action
   * @throws {Error} If it is not allowed; the session is left unchanged.
   */
  act(id, action) {
    if (action.type === 'sit') return this.sit(id, action.seat, action.name);
    const seat = this.seatOf(id);
    if (seat === null) throw new Error('not at the table');
    if (this.missing.length > 0) throw new Error('game is paused');
    if (action.type === 'cut') {
      if (seat !== this.cutter) throw new Error('not yours to cut');
      return this.cut(action.cut === true);
    }
    if (!this.game) throw new Error('no game yet');
    if (action.type === 'play') return this.game.play(seat, action.card);
    if (action.type === 'exchange' && this.game instanceof Mineira) return this.game.exchange(seat);
    throw new Error('unknown action');
  }
}

/**
 * Reads a State sent as JSON, whose cards arrive without their methods.
 * @param {string} text
 * @returns {State}
 */
export function parseState(text) {
  return JSON.parse(text, (_, value) => (value?.rank && value.suit ? cardFromJSON(value) : value));
}
