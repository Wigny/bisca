// @ts-check
/**
 * @file A table and the people at it: who sits where, the games they play, and
 * what each of them may see. Only the host holds one. It knows nothing of the UI
 * or the network: people are ids, and what they do arrives as actions. It has the
 * whole game of one person against the computer. In any other, each has their own copy
 * of the deal, and the host sees no more than anyone else. A bot has its copy in the
 * browser of its partner.
 */
import { chooseCard } from '../game/bot.js';
import { SharedDeal, botToMove, dealsOf, moveIn } from './deal.js';
import { Game, gamesWon } from '../game/rules.js';

/** @typedef {import('../game/rules.js').Seat} Seat */
/** @typedef {import('../game/rules.js').CardData} CardData */
/** @typedef {import('../game/rules.js').View} View */
/** @typedef {import('./deal.js').Terms} Terms */
/** @typedef {{ id: string, name: string }} Person */

/**
 * What a person at the table asks for or tells. Guests play in their own copy of the deal,
 * and only enter, tell which people they are connected to, or refuse a deal as its score is wrong.
 * @typedef {{ type: 'enter', name: string }
 *   | { type: 'reach', ids: string[] }
 *   | { type: 'refuse', deal: string }
 *   | { type: 'trump', knock: boolean }
 *   | { type: 'play', card: CardData }
 *   | { type: 'exchange' }} Action
 */

/**
 * What the host tells a person of the table. Nothing of the deal is in it but its terms.
 * @typedef {object} Table
 * @property {string[]} people Names of everyone here, the host first, whether or not they are playing.
 * @property {number} you Which of the people it is for; -1 until they enter.
 * @property {(string | null)[]} names By seat, once started. Null is a bot.
 * @property {Seat | null} seat Where this person sits.
 * @property {boolean} started
 * @property {boolean} ended Whether the host has quit, for good.
 * @property {boolean} heir Whether the host took over the room of one who was not there.
 * @property {string[]} missing Names of the people the game is paused for.
 * @property {[string, string][]} apart Names of the guests, two by two, who cannot reach each other, for whom it is paused too.
 * @property {string | null} refusedBy Name of a guest who refused the deal, as its score is wrong.
 * @property {number} deal Counts the deals, telling one from the next.
 * @property {Terms | null} terms Of the deal, for a person who plays in it, if it is among people.
 */

/**
 * What a person sees of a deal, in their own copy of it. It is never sent.
 * @typedef {object} Seen
 * @property {View | null} view Null until their cards are dealt.
 * @property {Seat | null} chooser Who is choosing the trump, before a deal of Bisca Mineira.
 * @property {Seat} dealer
 * @property {[number, number]} points Game points by team from earlier deals of the match or, in Bisca for 2, games won by each before this one.
 * @property {import('./deal.js').Problem | null} problem Why the deal cannot go on, if so.
 * @property {boolean} finished Whether it is over, and all checked its cards, and that they were told
 *   the same. Then it counts.
 */

/**
 * The games won in Bisca for 2, kept in the lobby for the same two to go on with.
 * @typedef {{ rival: string | null, games: [number, number] }} Tally rival: the id of who plays with the host; null for the computer.
 */

/**
 * @typedef {object} SavedSession
 * @property {string} host Their name.
 * @property {(Person | null)[]} seats
 * @property {Seat} dealer
 * @property {[number, number]} before
 * @property {number} deal
 * @property {Tally | null} [tally]
 * @property {any} game Of the host alone against the computer.
 * @property {import('./deal.js').SavedDeal[]} [deals]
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
    /** Ids of the people in the room, whom to send the table. Some may be at another table, or host it. */
    this.connected = new Set();
    /** Ids of the people who came to this table and are still here. */
    this.present = new Set([HOST]);
    /** @type {Map<string, string[]>} By id, whom each guest is connected to, once they told. */
    this.reach = new Map();
    /** @type {string | null} */
    this.refusedBy = null;
    this.enter(HOST, name);
    this.ended = false;
    /** @type {Seat} */
    this.dealer = 0;
    /** @type {[number, number]} Game points by team from earlier deals of the match or, in Bisca for 2, games won by each. */
    this.before = [0, 0];
    this.deal = 0;
    /** @type {Tally | null} As of the last time they went back to the lobby. */
    this.tally = null;
    /** @type {Game | null} Of the host alone against the computer. */
    this.own = null;
    /** @type {SharedDeal[]} In any other game, the copies of the deal that are here: the host's and, if a bot is their partner, its own. */
    this.deals = [];
    /** Called when the shared deal changes by itself, as when it is done shuffling. */
    this.onChange = () => {};
  }

  /**
   * Restores a saved session, with only the host present.
   * @param {SavedSession} data
   * @returns {Session}
   * @throws {Error} If it is a game between people whose deal cannot be read, as another version saved it.
   */
  static fromJSON({ host, seats, dealer, before, deal, tally = null, game, deals = [] }) {
    const session = new Session(host);
    Object.assign(session, { seats, dealer, before, deal, tally });
    const restored = SharedDeal.allFromJSON(deals, () => session.onChange());
    if (restored?.length) session.deals = restored;
    else if (session.isAlone) session.own = Game.fromJSON(game);
    else if (session.started) throw new Error('its deal cannot be read');
    return session;
  }

  /** @returns {SavedSession} */
  toJSON() {
    const { seats, dealer, before, deal, tally, own, deals } = this;
    return { host: this.people[0].name, seats, dealer, before, deal, tally, game: own, deals };
  }

  /** @returns {Game | null} As far as the host can see it. Null until the trump is chosen, and the deck shuffled. */
  get game() {
    return this.shared ? this.shared.game : this.own;
  }

  /** @returns {SharedDeal | null} The host's copy of the deal, if the game is not of one person alone. */
  get shared() {
    return this.deals[0] ?? null;
  }

  /** Whether the host plays Bisca against the computer. */
  get isAlone() {
    return this.seats.length === 2 && this.seats[1] === null;
  }

  get started() {
    return this.seats.length > 0;
  }

  /** @returns {Person[]} Those who would play if the game started now: the first to arrive. */
  get players() {
    return this.people.slice(0, MAX_PLAYERS);
  }

  /** @returns {Person[]} The people the game is paused for: nobody once it is over. */
  get missing() {
    if (this.seen.finished) return [];
    return this.seats.filter((person) => person !== null).filter(({ id }) => !this.present.has(id));
  }

  /** @returns {[Person, Person][]} The guests who are here but cannot reach each other, as their browsers must for them to play. */
  get apart() {
    if (this.seen.finished) return [];
    const guests = this.seats.filter((person) => person !== null).filter(({ id }) => id !== HOST && this.present.has(id));
    const lacks = (/** @type {Person} */ a, /** @type {Person} */ b) => this.reach.get(a.id)?.includes(b.id) === false;
    return guests.flatMap((a, i) => guests.slice(i + 1).flatMap((b) => (lacks(a, b) || lacks(b, a) ? [/** @type {[Person, Person]} */ ([a, b])] : [])));
  }

  /** Whether the game waits for people to come back, or to reach each other. */
  get paused() {
    return this.missing.length > 0 || this.apart.length > 0;
  }

  /** Whether the deal cannot go on. */
  get spoiled() {
    return this.refusedBy !== null || this.seen.problem !== null;
  }

  /** @returns {Seat | null} */
  get chooser() {
    return this.shared?.chooser ?? null;
  }

  get afterDealer() {
    return /** @type {Seat} */ ((this.dealer + 1) % this.seats.length);
  }

  /** Whether the next move is of a bot that plays here. */
  get botTurn() {
    if (this.paused || this.game?.over) return false;
    return this.own ? this.own.turn !== 0 : botToMove(this.deals) !== undefined;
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
   * @returns {Table}
   */
  tableFor(id) {
    const seat = this.seatOf(id);
    return {
      people: this.people.map(({ name }) => name),
      you: this.people.findIndex((person) => person.id === id),
      names: this.seats.map((person) => person?.name ?? null),
      seat,
      started: this.started,
      ended: this.ended,
      heir: this.heir,
      missing: this.missing.map(({ name }) => name),
      apart: this.apart.map(([a, b]) => [a.name, b.name]),
      refusedBy: this.refusedBy,
      deal: this.deal,
      terms: this.shared && seat !== null ? this.shared.terms : null,
    };
  }

  /** @returns {Seen} What the host sees. */
  get seen() {
    if (this.shared) return seenIn(this.deals, true);
    const { own, dealer, before } = this;
    return { view: own?.viewFor(0) ?? null, chooser: null, dealer, points: before, problem: null, finished: own?.over ?? false };
  }

  /**
   * Whether this host should become a guest of another in the same room, as when
   * two people took it over at once, or its first host came back. Both hosts ask,
   * and only one gives way: never one with company or a game, and an heir rather
   * than the first host.
   * @param {Table} other The other host's table.
   * @param {boolean} otherFirst Settles it between equals: whether the other's id sorts first.
   */
  yieldsTo(other, otherFirst) {
    if (this.started || this.people.length > 1 || other.ended) return false;
    if (other.started || other.people.length > 1) return true;
    return this.heir === other.heir ? otherFirst : this.heir;
  }

  /** @param {string} id */
  join(id) {
    this.connected.add(id);
  }

  /**
   * Once the game has started, the person's seat waits for them. In the lobby, the games won against them are forgotten.
   * @param {string} id
   */
  leave(id) {
    this.connected.delete(id);
    this.present.delete(id);
    this.reach.delete(id);
    this.people = this.people.filter((person) => person.id !== id);
    if (!this.started && this.tally?.rival === id) this.tally = null;
  }

  /**
   * Adds a person to those here. If the game has started, they have back the seat
   * they left, or can play the next one, from the lobby.
   * Someone already here only changes their name, for the next game.
   * @param {string} id
   * @param {string} name
   */
  enter(id, name) {
    const shown = String(name).trim().slice(0, MAX_NAME_LENGTH);
    if (!shown) throw new Error('name is empty');
    this.present.add(id);
    const person = { id, name: shown };
    const at = this.people.findIndex((each) => each.id === id);
    if (at === -1) this.people.push(person);
    else this.people[at] = person;
  }

  /**
   * Starts the game that suits how many people there are: one plays Bisca against a
   * bot, two Bisca for 2, and three or four Bisca Mineira. A bot takes the seat left free, if any.
   * @param {string | null} [partner] In Bisca Mineira, who plays with the host; null for the bot.
   */
  start(partner = null) {
    if (this.started) throw new Error('game already started');
    const [host, ...others] = this.players;
    if (others.length < 2) {
      this.seats = [host, others[0] ?? null];
    } else {
      const mate = others.find(({ id }) => id === partner) ?? null;
      if (!mate && (partner !== null || others.length === 3)) throw new Error('partner not at the table');
      const rivals = others.filter((person) => person !== mate);
      this.seats = [host, rivals[0], mate, rivals[1] ?? null];
    }
    const goesOn = this.seats.length === 2 && this.tally?.rival === (this.seats[1]?.id ?? null);
    this.newDeal(0, goesOn && this.tally ? this.tally.games : [0, 0]);
  }

  /** @returns {[number, number]} The score the next deal starts with: that of this one if it does not count. */
  get nextBefore() {
    if (!this.seen.finished) return this.before;
    return this.shared ? this.shared.next.before : gamesWon(this.before, this.own?.winner ?? null);
  }

  /**
   * After a game: another, with the deal passed to the next seat, and the games
   * won counted. In Bisca Mineira, the next deal of the match or, once it is won, a new match.
   */
  next() {
    if (!this.seen.finished) throw new Error('game is not over');
    this.newDeal(this.afterDealer, this.nextBefore);
  }

  /** Deals again, for the same score, after a deal that could not go on. */
  dealAgain() {
    if (!this.spoiled || this.paused) throw new Error('nothing to deal again');
    this.newDeal(this.dealer, this.before);
  }

  /** After a game, or one that someone left or spoiled: back to the lobby, where whoever is here can play the next. */
  backToLobby() {
    if (!this.game?.over && !this.paused && !this.spoiled) throw new Error('game is not over');
    if (this.seats.length === 2) this.tally = { rival: this.seats[1]?.id ?? null, games: this.nextBefore };
    if (this.tally && this.tally.rival !== null && !this.present.has(this.tally.rival)) this.tally = null;
    Object.assign(this, { seats: [], own: null, deals: [], refusedBy: null });
  }

  /**
   * @param {Seat} dealer
   * @param {[number, number]} before
   */
  newDeal(dealer, before) {
    Object.assign(this, { dealer, before, deal: this.deal + 1, own: null, deals: [], refusedBy: null });
    if (this.isAlone) {
      this.own = new Game(2, dealer);
      return;
    }
    // A bot's cards are with its partner, for no opponent to have them.
    const ids = this.seats.map((person, seat) => (person ?? this.seats[(seat + 2) % 4])?.id ?? HOST);
    this.deals = dealsOf({ id: crypto.randomUUID(), ids, dealer, before }, HOST, () => this.onChange());
  }

  /** Makes the bot's move. */
  moveBot() {
    if (!this.botTurn) throw new Error("not a bot's turn");
    const { own } = this;
    if (own) {
      // As the trump card is always worth more than the 2.
      if (own.canExchange(own.turn)) return own.exchange(own.turn);
      return own.play(own.turn, chooseCard(own.viewFor(own.turn)));
    }
    moveIn(/** @type {SharedDeal} */ (botToMove(this.deals)));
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
    if (action.type === 'reach') return void this.reach.set(id, action.ids.map(String));
    const seat = this.seatOf(id);
    if (seat === null) throw new Error('not at the table');
    if (action.type === 'refuse') {
      if (this.shared?.terms.id !== action.deal) throw new Error('not this deal');
      this.refusedBy = /** @type {Person} */ (this.seats[seat]).name;
      return;
    }
    if (this.paused) throw new Error('game is paused');
    if (this.shared) {
      if (id !== HOST) throw new Error('unknown action');
      return playIn(this.shared, action);
    }
    if (this.own && action.type === 'exchange') return this.own.exchange(seat);
    if (!this.own || action.type !== 'play') throw new Error('unknown action');
    this.own.play(seat, action.card);
  }
}

/**
 * What a person sees in their copy of a deal between people.
 * @param {readonly SharedDeal[]} deals Their own and then, if they have one, their bot's, which may know more of what went wrong.
 * @param {boolean} [host] Whose result counts when only they were told other plays.
 * @returns {Seen}
 */
export const seenIn = (deals, host = false) => {
  const { view, chooser, terms } = deals[0];
  const counts = (/** @type {SharedDeal} */ deal) => deal.agreed || (host && deal.toldApart);
  const problem = deals.map((deal) => (counts(deal) ? null : deal.problem)).find((each) => each !== null) ?? null;
  return { view, chooser, dealer: terms.dealer, points: terms.before, problem, finished: deals.every(counts) };
};

/**
 * Does what a person asks in their copy of a deal between people.
 * @param {SharedDeal} deal
 * @param {Action} action
 * @throws {Error} If it is not allowed; the deal is left unchanged.
 */
export function playIn(deal, action) {
  if (action.type === 'trump') return deal.chooseTrump(action.knock === true);
  if (action.type === 'play') return deal.play(action.card);
  if (action.type === 'exchange') return deal.exchange();
  throw new Error('unknown action');
}
