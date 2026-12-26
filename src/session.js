// @ts-check
/**
 * @file A table and the people at it: who sits where, the games they play, and
 * what each of them may see. Only the host holds one. It knows nothing of the UI
 * or the network: people are ids, and what they do arrives as actions.
 */
import { chooseCard, chooseCut } from './bot.js';
import { Mineira } from './mineira.js';
import { Game, cardFromJSON, trickWinner } from './rules.js';

/** @typedef {import('./rules.js').Seat} Seat */
/** @typedef {import('./rules.js').CardData} CardData */
/** @typedef {import('./rules.js').View} View */
/** @typedef {{ id: string, name: string }} Person */

/**
 * What a person at the table asks for.
 * @typedef {{ type: 'enter', name: string }
 *   | { type: 'cut', cut: boolean }
 *   | { type: 'play', card: CardData }
 *   | { type: 'exchange' }} Action
 */

/**
 * The table as one person sees it.
 * @typedef {object} State
 * @property {string[]} people Names of everyone here, the host first, whether or not they are playing.
 * @property {(string | null)[]} names By seat; before the start, as they would sit. Null is a bot or, in a lobby of 2, an empty seat.
 * @property {Seat | null} seat Where this person sits. Null if there is no room for them.
 * @property {boolean} started
 * @property {boolean} ended Whether the host has quit, for good.
 * @property {boolean} heir Whether the host took over the room of one who was not there.
 * @property {string[]} missing Names of the people the game is paused for.
 * @property {Seat | null} cutter Who is choosing to cut or knock, before a deal of Bisca Mineira.
 * @property {Seat} dealer
 * @property {[number, number]} points Game points by team from earlier deals of the match.
 * @property {number} deal Counts the deals, telling one from the next.
 * @property {View | null} view
 */

/**
 * @typedef {object} SavedSession
 * @property {string} host Their name.
 * @property {(Person | null)[]} seats
 * @property {Seat} dealer
 * @property {[number, number]} before
 * @property {number} deal
 * @property {any} game
 */

/** The host's id. Everyone else has the id the network gives them. */
export const HOST = 'host';

export const MAX_NAME_LENGTH = 16;

export const MAX_PLAYERS = 4;

export class Session {
  /**
   * @param {string} name The host's.
   * @param {boolean} [heir] Whether they take over the room of a host who was not there.
   */
  constructor(name, heir = false) {
    /** @readonly */ this.heir = heir;
    /** @type {Person[]} Everyone here, as they arrived. */
    this.people = [];
    /** @type {(Person | null)[]} Null is a bot. Empty until the game starts. */
    this.seats = [];
    /** @type {string | null | undefined} Who the host chose to play with in Bisca Mineira: an id, or null for the bot. */
    this.partner = undefined;
    /** Ids of the people connected now. */
    this.present = new Set([HOST]);
    this.enter(HOST, name);
    this.ended = false;
    /** @type {Seat} */
    this.dealer = 0;
    /** @type {[number, number]} Game points by team from earlier deals of the match. */
    this.before = [0, 0];
    this.deal = 0;
    /** @type {Game | null} Null until the deck is cut or knocked. */
    this.game = null;
  }

  /**
   * Restores a saved session, with only the host present.
   * @param {SavedSession} data
   * @returns {Session}
   */
  static fromJSON({ host, seats, dealer, before, deal, game }) {
    const session = new Session(host);
    const saved = game && (seats.length === 4 ? Mineira : Game).fromJSON(game);
    return Object.assign(session, { seats, dealer, before, deal, game: saved });
  }

  /** @returns {SavedSession} */
  toJSON() {
    const { seats, dealer, before, deal, game } = this;
    return { host: this.people[0].name, seats, dealer, before, deal, game };
  }

  get started() {
    return this.seats.length > 0;
  }

  /** @returns {Person[]} Those who would play if the game started now: the first to arrive. */
  get players() {
    return this.people.slice(0, MAX_PLAYERS);
  }

  /**
   * Who sits where: two seats for one or two people, and four for more, with the
   * host's partner across from them. That is who they chose, if still here, or
   * else the first friend to arrive.
   * @returns {(Person | null)[]}
   */
  get seating() {
    if (this.started) return this.seats;
    const [host, ...others] = this.players;
    if (others.length < 2) return [host, others[0] ?? null];
    const withBot = this.partner === null && others.length === 2;
    const mate = withBot ? null : (others.find(({ id }) => id === this.partner) ?? others[0]);
    const rivals = others.filter((person) => person !== mate);
    return [host, rivals[0], mate, rivals[1] ?? null];
  }

  /** @returns {Person[]} The people the game is paused for: nobody once it is over. */
  get missing() {
    if (this.game?.over) return [];
    return this.seats.filter((person) => person !== null).filter(({ id }) => !this.present.has(id));
  }

  /** @returns {Seat | null} */
  get cutter() {
    return this.started && !this.game ? this.afterDealer : null;
  }

  get afterDealer() {
    return /** @type {Seat} */ ((this.dealer + 1) % this.seats.length);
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
    const seat = this.seating.findIndex((person) => person?.id === id);
    return seat === -1 ? null : /** @type {Seat} */ (seat);
  }

  /**
   * @param {string} id
   * @returns {State}
   */
  stateFor(id) {
    const seat = this.seatOf(id);
    return {
      people: this.people.map(({ name }) => name),
      names: this.seating.map((person) => person && person.name),
      seat,
      started: this.started,
      ended: this.ended,
      heir: this.heir,
      missing: this.missing.map(({ name }) => name),
      cutter: this.cutter,
      dealer: this.dealer,
      points: this.before,
      deal: this.deal,
      view: this.game && seat !== null ? this.game.viewFor(seat) : null,
    };
  }

  /**
   * Whether this host should become a guest of another in the same room, as when
   * two people took it over at once, or its first host came back. Both hosts ask,
   * and only one gives way: never one with company or a game, and an heir rather
   * than the first host.
   * @param {State} other The other host's table.
   * @param {boolean} otherFirst Settles it between equals: whether the other's id sorts first.
   */
  yieldsTo(other, otherFirst) {
    if (this.started || this.people.length > 1 || other.ended) return false;
    if (other.started || other.people.length > 1) return true;
    return this.heir === other.heir ? otherFirst : this.heir;
  }

  /** @param {string} id */
  join(id) {
    this.present.add(id);
  }

  /**
   * Once the game has started, the person's seat waits for them.
   * @param {string} id
   */
  leave(id) {
    this.present.delete(id);
    this.people = this.people.filter((person) => person.id !== id);
  }

  /**
   * Adds a person to those here. If the game has started, they can play the next
   * one, from the lobby.
   * @param {string} id
   * @param {string} name
   */
  enter(id, name) {
    if (this.people.some((person) => person.id === id)) return;
    const shown = String(name).trim().slice(0, MAX_NAME_LENGTH);
    if (!shown) throw new Error('name is empty');
    this.people.push({ id, name: shown });
  }

  /**
   * Starts the game that suits how many people there are: one or two play Bisca
   * for 2, three or four Bisca Mineira. A bot takes the seat left free, if any.
   */
  start() {
    if (this.started) throw new Error('game already started');
    this.seats = this.seating;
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

  /** After a game: back to the lobby, where whoever is here can play the next. */
  backToLobby() {
    if (!this.game?.over) throw new Error('game is not over');
    Object.assign(this, { seats: [], game: null });
  }

  /**
   * In Bisca Mineira, the player after the dealer first chooses to cut the deck or
   * knock; a bot does so at once.
   * @param {Seat} dealer
   * @param {[number, number]} before
   */
  newDeal(dealer, before) {
    Object.assign(this, { dealer, before, deal: this.deal + 1, game: null });
    if (this.seats.length === 2) this.game = new Game(2, dealer);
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
    if (action.type === 'enter') return this.enter(id, action.name);
    const seat = this.seatOf(id);
    if (seat === null || !this.started) throw new Error('not at the table');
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
 * The state once this person's card is played, as far as they can tell: without
 * the cards then drawn, or any points scored. A guest sees it while their play
 * travels to the host, and can play no other until then.
 * @param {State} state
 * @param {CardData} card
 * @returns {State | null} Null if the card cannot be played now.
 */
export function playAhead(state, card) {
  const { view, missing } = state;
  if (!view || view.result || missing.length > 0 || view.turn !== view.seat) return null;
  const played = view.playable.find((c) => c.equals(card));
  if (!played) return null;

  const { seat, players } = view;
  const hand = view.hand.filter((c) => !c.equals(played));
  const handCounts = view.handCounts.map((count, s) => (s === seat ? count - 1 : count));
  const trick = [...view.trick, { seat, card: played }];
  const ahead = { ...view, version: view.version + 1, hand, playable: [], partnerHand: null, canExchange: false, handCounts, played: [...view.played, { seat, card: played }] };
  if (trick.length < players) {
    return { ...state, view: { ...ahead, trick, turn: /** @type {Seat} */ ((seat + 1) % players) } };
  }
  const { seat: turn } = trickWinner(trick, view.trumpSuit);
  const [a, b] = view.wonCounts;
  /** @type {[number, number]} */
  const wonCounts = turn % 2 === 0 ? [a + players, b] : [a, b + players];
  return { ...state, view: { ...ahead, trick: [], lastTrick: trick, wonCounts, turn } };
}

/**
 * Reads a State sent as JSON, whose cards arrive without their methods.
 * @param {string} text
 * @returns {State}
 */
export function parseState(text) {
  return JSON.parse(text, (_, value) => (value?.rank && value.suit ? cardFromJSON(value) : value));
}
