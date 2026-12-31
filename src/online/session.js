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
/**
 * @typedef {object} Person
 * @property {string} id
 * @property {string} name
 * @property {boolean} ready For the game or, once a deal is over, for the next.
 */

/**
 * What a person at the table asks for or tells. Guests play in their own copy of the deal,
 * so they do not send the last three. pair: with whom they play,
 * by id, or null for the computer.
 * lobby: ends a game that is over, or cannot go on. leave: the table, for good, which ends the game they play.
 * refuse: a deal, as its score is wrong.
 * @typedef {{ type: 'enter', name: string }
 *   | { type: 'leave' }
 *   | { type: 'pair', with: string | null }
 *   | { type: 'ready', ready: boolean }
 *   | { type: 'lobby' }
 *   | { type: 'reach', ids: string[] }
 *   | { type: 'refuse', deal: string }
 *   | { type: 'trump', knock: boolean }
 *   | { type: 'play', card: CardData }
 *   | { type: 'exchange' }} Action
 */

/**
 * Something that happens by itself if nobody does anything about it. soon: the game, as all
 * are ready. next: the next deal of a match. lobby: back to it, as someone is gone.
 * pause: the end of the game, as it waited long enough for who is missing.
 * @typedef {{ kind: 'soon' | 'next' | 'lobby' | 'pause', key: string }} Clock key: another one starts counting again.
 */

/** How long each clock takes. */
export const CLOCK_MS = { soon: 3_000, next: 10_000, lobby: 10_000, pause: 60_000 };

/**
 * What the host tells everyone in the room of the table. Nothing of the deal is in it but its terms.
 * @typedef {object} Table
 * @property {string} id Of the table, which its link has.
 * @property {Person[]} people Everyone at it, the host first.
 * @property {[string, string] | null} pair The ids of two who play together, against the rest, with 3 or 4 people. Anyone may change it until someone is ready.
 * @property {number} you Which of the people it is for; -1 if they are not at it.
 * @property {(string | null)[]} names By seat, once started. Null is a bot.
 * @property {Seat | null} seat Where this person sits.
 * @property {boolean} started
 * @property {string | null} left Name of who left the last game, which ended it.
 * @property {Clock | null} clock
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
 * @property {string} [id]
 * @property {[string, string] | null} [pair]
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

export const MAX_PEOPLE = 4;

/** What the id of a table looks like. */
export const TABLE_ID = /^table-[0-9a-f]{8}$/;

const newId = () => `table-${crypto.randomUUID().slice(0, 8)}`;

/**
 * @param {unknown} name As it may come from the network.
 * @returns {string}
 */
function named(name) {
  const shown = String(name).trim().slice(0, MAX_NAME_LENGTH);
  if (!shown) throw new Error('name is empty');
  return shown;
}

/**
 * Who sits where, around the table, in the game that suits who is there: Bisca for 2 or, with
 * more, Bisca Mineira, where partners face each other, and the computer plays as the fourth.
 * @template {{ id: string }} P
 * @param {readonly P[]} people The host first.
 * @param {readonly string[] | null} pair Ids of two who play together.
 * @returns {(P | null)[]} By seat. Null is the computer.
 */
export function seatsFor([host, ...others], pair) {
  if (others.length < 2) return [host, others[0] ?? null];
  const paired = (/** @type {P} */ person) => pair?.includes(person.id) === true;
  const mate = others.find((person) => paired(person) === paired(host)) ?? null;
  const [right, left = null] = others.filter((person) => person !== mate);
  // A bot sits after its partner, as isBot() takes it.
  return [host, right, mate, left];
}

export class Session {
  /**
   * @param {string} name The host's.
   * @param {string} [id] Of the table.
   */
  constructor(name, id = newId()) {
    /** @readonly */ this.id = id;
    /** @type {[string, string] | null} Ids of two who play together, against the other or others. */
    this.pair = null;
    /** @type {string | null} Who left the last game, and so ended it. */
    this.left = null;
    /** @type {Person[]} Everyone at the table, as they arrived. */
    this.people = [];
    /** @type {(Person | null)[]} Null is a bot. Empty until the game starts. */
    this.seats = [];
    /** Ids of the people in the room, whom to tell of the table, for them to come to it. */
    this.connected = new Set();
    /** Ids of the people who came to this table and are still here. */
    this.present = new Set([HOST]);
    /** @type {Map<string, string[]>} By id, whom each guest is connected to, once they told. */
    this.reach = new Map();
    /** @type {string | null} */
    this.refusedBy = null;
    this.enter(HOST, name);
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
  static fromJSON({ host, id, pair = null, seats, dealer, before, deal, tally = null, game, deals = [] }) {
    const session = new Session(host, id);
    // Those who were in the lobby are to come back to it.
    Object.assign(session, { pair: seats.length > 0 ? pair : null, seats, dealer, before, deal, tally });
    const restored = SharedDeal.allFromJSON(deals, () => session.onChange());
    if (restored?.length) session.deals = restored;
    else if (session.isAlone) session.own = Game.fromJSON(game);
    else if (session.started) throw new Error('its deal cannot be read');
    return session;
  }

  /** @returns {SavedSession} */
  toJSON() {
    const { id, pair, seats, dealer, before, deal, tally, own, deals } = this;
    return { host: this.people[0].name, id, pair, seats, dealer, before, deal, tally, game: own, deals };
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

  /** Whether a whole game is over: not only a deal, within a match of Bisca Mineira. */
  get gameOver() {
    const { view, finished } = this.seen;
    return finished && view?.match?.winner !== null;
  }

  /** @returns {Person[]} Whoever has a seat, but for the bots. */
  get players() {
    return this.seats.filter((person) => person !== null);
  }

  /** @returns {Clock | null} What happens by itself, in a while. */
  get clock() {
    if (!this.started) {
      if (this.people.length < 2 || !this.people.every(({ ready }) => ready)) return null;
      // For the game not to take the last of them by surprise.
      return { kind: 'soon', key: `soon ${this.people.map(({ id }) => id)} ${this.pair}` };
    }
    if (this.paused) return { kind: 'pause', key: `pause ${this.deal}` };
    if (this.gameOver && this.players.some(({ id }) => !this.present.has(id))) return { kind: 'lobby', key: `lobby ${this.deal}` };
    if (this.seen.finished && !this.gameOver && this.people.some(({ ready }) => ready)) return { kind: 'next', key: `next ${this.deal}` };
    return null;
  }

  /** @returns {Person[]} The people the game is paused for: nobody once it is over. */
  get missing() {
    if (this.seen.finished) return [];
    return this.players.filter(({ id }) => !this.present.has(id));
  }

  /** @returns {[Person, Person][]} The guests who are here but cannot reach each other, as their browsers must for them to play. */
  get apart() {
    if (this.seen.finished) return [];
    const guests = this.players.filter(({ id }) => id !== HOST && this.present.has(id));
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
      id: this.id,
      people: this.people,
      pair: this.pair,
      you: this.people.findIndex((person) => person.id === id),
      names: this.seats.map((person) => person?.name ?? null),
      seat,
      started: this.started,
      left: this.left,
      clock: this.clock,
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

  /** @param {string} id */
  join(id) {
    this.connected.add(id);
  }

  /**
   * Someone's connection is gone. Once the game has started, their seat waits for them.
   * @param {string} id
   */
  leave(id) {
    this.connected.delete(id);
    this.#drop(id);
  }

  /**
   * In the lobby, the games won against them are forgotten.
   * @param {string} id
   */
  #drop(id) {
    this.present.delete(id);
    this.reach.delete(id);
    this.people = this.people.filter((person) => person.id !== id);
    if (this.started) return;
    this.regroup();
    if (this.tally?.rival === id) this.tally = null;
  }

  /**
   * Adds a person to the table, if there is a place for them. If the game has started, only those who left it can come back.
   * Someone already here only changes their name, for the next game.
   * @param {string} id
   * @param {string} name
   */
  enter(id, name) {
    const shown = this.#distinct(id, named(name));
    const known = this.people.find((each) => each.id === id);
    if (known) known.name = shown;
    else {
      if (this.started && this.seatOf(id) === null) throw new Error('game already started');
      if (this.people.length >= MAX_PEOPLE) throw new Error('table is full');
      this.people.push({ id, name: shown, ready: false });
      if (!this.started) this.regroup();
    }
    this.present.add(id);
  }

  /**
   * @param {string} id
   * @param {string} name
   * @returns {string} The name, numbered if someone else at the table has it, to tell one from the other.
   */
  #distinct(id, name) {
    const taken = this.people.filter((person) => person.id !== id).map((person) => person.name);
    let distinct = name;
    for (let n = 2; taken.includes(distinct); n++) distinct = `${name.slice(0, MAX_NAME_LENGTH - 2)} ${n}`;
    return distinct;
  }

  /**
   * @param {string} id Who chooses.
   * @param {string | null} partner With whom they play, the others being together too. Null is the computer.
   */
  choosePair(id, partner) {
    if (this.started) throw new Error('game already started');
    const others = this.people.map((person) => person.id).filter((each) => each !== id);
    if (others.length < 2) throw new Error('nobody to choose');
    // They agreed to play like this, and any change moves them too.
    if (this.people.some(({ ready }) => ready)) throw new Error('someone is ready');
    if (partner === null ? others.length !== 2 : !others.includes(partner)) throw new Error('no such player');
    this.pair = partner === null ? [others[0], others[1]] : [id, partner];
  }

  /**
   * Has everyone in pairs, whoever came or left, for nobody to have to choose them. Those who
   * played together still do, as far as they are here, and whoever comes takes the place of the computer.
   */
  regroup() {
    const ids = this.people.map(({ id }) => id);
    const { pair } = this;
    const rest = ids.filter((id) => !pair?.includes(id));
    if (ids.length < 3) this.pair = null;
    else if (!pair?.every((id) => ids.includes(id))) {
      const [one, other] = pair && rest.length === 2 ? rest : ids;
      this.pair = [one, other];
    }
    this.unready();
  }

  /** They say again that they are ready whenever with whom they play changes. */
  unready() {
    for (const person of this.people) person.ready = false;
  }

  /** Goes on once everyone is ready. To be called after any change. */
  settle() {
    if (!this.started || !this.seen.finished) return;
    if (this.players.every(({ id }) => this.people.find((person) => person.id === id)?.ready)) this.next();
  }

  /** Does what the clock was counting to. */
  timeUp() {
    const kind = this.clock?.kind;
    if (kind === 'soon') this.start();
    if (kind === 'next') this.next();
    if (kind === 'lobby') this.backToLobby();
    if (kind === 'pause') {
      const names = this.missing.map(({ name }) => name).join(', ');
      this.backToLobby();
      this.left = names || null;
    }
  }

  /** Starts the game that suits who is there. */
  start() {
    if (this.started) throw new Error('game already started');
    this.seats = seatsFor(this.people, this.pair);
    this.left = null;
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

  /** After a game, or one that someone is missing from or spoiled: back to the lobby. */
  backToLobby() {
    if (!this.game?.over && !this.paused && !this.spoiled) throw new Error('game is not over');
    this.end();
  }

  /** Ends the game, whatever became of it. */
  end() {
    if (this.seats.length === 2) this.tally = { rival: this.seats[1]?.id ?? null, games: this.nextBefore };
    if (this.tally && this.tally.rival !== null && !this.present.has(this.tally.rival)) this.tally = null;
    Object.assign(this, { seats: [], own: null, deals: [], refusedBy: null });
    this.regroup();
  }

  /**
   * @param {Seat} dealer
   * @param {[number, number]} before
   */
  newDeal(dealer, before) {
    Object.assign(this, { dealer, before, deal: this.deal + 1, own: null, deals: [], refusedBy: null });
    this.unready();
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
    const person = this.people.find((each) => each.id === id);
    const seat = this.seatOf(id);
    if (person && action.type === 'leave') {
      if (seat !== null) {
        this.end();
        this.left = person.name;
      }
      return this.#drop(id);
    }
    if (person && action.type === 'pair') return this.choosePair(id, action.with);
    if (person && action.type === 'ready' && !this.started) {
      if (this.people.length < 2) throw new Error('nobody to play with');
      return void (person.ready = action.ready === true);
    }
    if (seat === null) throw new Error('not at the table');
    if (action.type === 'ready') {
      // Though not all may have checked its cards yet.
      if (!person || !this.game?.over) throw new Error('game is not over');
      return void (person.ready = action.ready === true);
    }
    if (action.type === 'lobby') return this.backToLobby();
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
