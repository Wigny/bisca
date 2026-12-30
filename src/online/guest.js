// @ts-check
/**
 * @file What a guest knows of a table that the host's browser runs, and what they tell
 * the host. The deal itself is between the browsers of all who play: this has its own
 * copy, and passes it on. It knows nothing of the UI, and of the network only that it
 * sends text to an id. The host is the one in the link or, if they were not there, whoever
 * took over the room.
 */
import { botToMove, checkScore, dealsOf, isBot, isFair, moveIn } from './deal.js';
import { Post } from './post.js';
import { HOST, playIn } from './session.js';

/** @typedef {import('./deal.js').SharedDeal} SharedDeal */
/** @typedef {import('./session.js').Action} Action */
/** @typedef {import('./session.js').Table} Table */
/** @typedef {import('./net.js').Connection} Connection */

/**
 * Where a guest keeps their copy of the last deal in the room, and their bot's.
 * @typedef {object} DealStore
 * @property {(deals: readonly SharedDeal[]) => void} save If there is room.
 * @property {(onChange: () => void) => SharedDeal[] | null} load
 * @property {() => void} forget
 */

export class GuestSession {
  /** @type {Connection | null} */
  #connection = null;
  /** @type {Post | null} */
  #post = null;
  /** Whether the host's table came since they last joined: until it does, their lobby may not know of us. */
  #greeted = false;
  /** Whether the game of the host followed has started: then it waits for them, and for no other. */
  #started = false;
  #closed = false;

  /**
   * @param {string} name
   * @param {string} host The id of the host in the link, followed until another takes over the room.
   * @param {DealStore} store
   */
  constructor(name, host, store) {
    this.name = name;
    /** The id of the host followed now. */
    this.host = host;
    /** @readonly */ this.store = store;
    /** @type {Table | null} The last the host told. */
    this.table = null;
    this.hostHere = false;
    /** Whether the network failed to connect, or to reach someone. */
    this.failed = false;
    /** @type {string | null} The id of a deal whose score is wrong. */
    this.refused = null;
    /** @type {Set<string>} Ids of the people we are connected to. */
    this.reached = new Set();
    /** Called whenever anything changes, to show it. */
    this.onChange = () => {};
    /** Called when a game that we waited for in the lobby starts, with us in it. */
    this.onStart = (/** @type {Table} */ table) => {};
    /** Called when a game that we waited for without a seat ends, and all are back in the lobby. */
    this.onEnd = (/** @type {Table} */ table) => {};
  }

  /** @returns {readonly SharedDeal[]} The deal, as each seat here has it: our own first, and then our bot's. Empty without one. */
  get deals() {
    return this.#post?.deals ?? [];
  }

  /** @returns {SharedDeal | undefined} Our bot's copy of the deal, once it has something to do, and may. */
  get botDeal() {
    const { table } = this;
    return this.hostHere && table?.missing.length === 0 && table.apart.length === 0 ? botToMove(this.deals) : undefined;
  }

  /** @param {Connection} connection Once there is one. */
  setConnection(connection) {
    this.#connection = connection;
    // What came before could not be answered.
    if (this.table) this.#follow(this.table);
    if (this.#greeted) this.#introduce();
    this.#post?.greet();
    this.#changed();
  }

  /** The network could not connect, or reach someone. */
  fail() {
    this.failed = true;
    this.onChange();
  }

  /** Once we leave: a deal may still be working, and is no longer ours to save or send. */
  close() {
    this.#closed = true;
  }

  /** @param {string} id */
  join(id) {
    this.reached.add(id);
    if (id === this.host) this.#greeted = false;
    else this.#tellHost({ type: 'reach', ids: [...this.reached] });
    this.#post?.forget(id);
    this.#changed();
  }

  /** @param {string} id */
  leave(id) {
    this.reached.delete(id);
    if (id === this.host) {
      this.#greeted = false;
      this.hostHere = false;
    } else this.#tellHost({ type: 'reach', ids: [...this.reached] });
    this.#changed();
  }

  /**
   * Takes what someone sent, which is not trusted.
   * @param {string} id
   * @param {string} text
   */
  receive(id, text) {
    const received = JSON.parse(text);
    if (received.type === 'parcels') {
      this.#post?.receive(id, received);
      return this.#changed();
    }
    // Only hosts send their table. A game under way waits for its own host, and one who quit is gone.
    if (!received.people) return;
    if (id !== this.host && (this.hostHere || this.#started || received.ended)) return;
    const arrived = id !== this.host || !this.hostHere || !this.#greeted;
    const starts = this.table !== null && !this.#started && received.started && received.seat !== null;
    const ends = this.table?.started && this.table.seat === null && !received.started && !received.ended;
    Object.assign(this, { host: id, table: received, hostHere: true, failed: false });
    this.#started = received.started;
    if (arrived) {
      this.#greeted = true;
      this.#introduce();
    }
    try {
      this.#follow(received);
    } finally {
      this.#changed();
      if (starts) this.onStart(received);
      if (ends) this.onEnd(received);
    }
  }

  /** @param {string} name Our new one, in the lobby. */
  rename(name) {
    this.name = name;
    this.#tellHost({ type: 'enter', name });
  }

  /** @param {Action} action What this person does in the deal. */
  act(action) {
    if (this.deals.length > 0) playIn(this.deals[0], action);
  }

  /** Makes the bot's move, if it has one. */
  moveBot() {
    const deal = this.botDeal;
    if (deal) moveIn(deal);
  }

  /** Tells the host who we are, whom we reach, and if we refused their deal. */
  #introduce() {
    this.#tellHost({ type: 'enter', name: this.name });
    this.#tellHost({ type: 'reach', ids: [...this.reached] });
    if (this.refused !== null) this.#tellHost({ type: 'refuse', deal: this.refused });
  }

  /** @param {Action} news */
  #tellHost(news) {
    if (this.#greeted) this.#connection?.send(this.host, JSON.stringify(news));
  }

  /**
   * Has our copy of the deal that the host tells of, if they do.
   * @param {Table} table
   */
  #follow({ terms, seat }) {
    const me = this.#connection?.id;
    if (me === undefined) return;
    const current = this.deals;
    const last = current.length > 0 ? current : (this.store.load(() => this.#changed()) ?? []);
    if (!terms || seat === null) {
      this.store.forget();
      if (current.length > 0) this.#begin([]);
      return;
    }
    if (last[0]?.terms.id === terms.id) {
      if (last !== current) this.#begin(last);
      return;
    }
    const ids = terms.ids.map((id) => (id === HOST ? this.host : id));
    if (ids[seat] !== me || isBot(ids, seat)) throw new Error('not our seat');
    if (!isFair(ids)) throw new Error('someone would have the cards of an opponent');
    // Without a copy of the last deal, as after it was lost, there is nothing to check it with.
    if (checkScore({ ...terms, ids }, last[0]) !== 'wrong') return this.#begin(dealsOf({ ...terms, ids }, me, () => this.#changed()));
    this.#begin([]);
    if (this.refused === terms.id) return;
    this.refused = terms.id;
    this.#tellHost({ type: 'refuse', deal: terms.id });
  }

  /** @param {readonly SharedDeal[]} deals To go on with from now on, instead of any others. */
  #begin(deals) {
    this.#post = deals.length > 0 ? new Post(deals, (to, text) => this.#connection?.send(to, text)) : null;
    if (deals.length > 0) this.store.save(deals);
    this.#post?.greet();
  }

  #changed() {
    if (this.#closed) return;
    // Saved before anything is sent: what the others have must not be lost here.
    if (this.deals.length > 0) this.store.save(this.deals);
    this.#post?.tell();
    this.onChange();
  }
}
