// @ts-check
/**
 * @file What a guest knows of a table that the host's browser runs, and what they tell
 * the host. The deal itself is between the browsers of all who play: this has its own
 * copy, and passes it on. It knows nothing of the UI, and of the network only that it
 * sends text to an id.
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
  /** Whether the host's table came since they last joined: until it does, their table may not know of us. */
  #greeted = false;
  /** Whether we are in a game, which then waits for its host. */
  #playing;
  #closed = false;

  /**
   * @param {string} name
   * @param {string} host Their id.
   * @param {DealStore} store
   * @param {boolean} [playing] Whether we were in a game of theirs, as before the page was reloaded.
   */
  constructor(name, host, store, playing = false) {
    this.#playing = playing;
    this.name = name;
    /** @readonly */ this.host = host;
    /** @readonly */ this.store = store;
    /** @type {Table | null} The last the host told. */
    this.table = null;
    this.hostHere = false;
    /** @type {string | null} The id of a deal whose score is wrong. */
    this.refused = null;
    /** @type {Set<string>} Ids of the people we are connected to. */
    this.reached = new Set();
    /** Called whenever anything changes, to show it. */
    this.onChange = () => {};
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

  /** Whether we play in a game whose host is not here, and may come back. */
  get waiting() {
    return this.#playing && !this.hostHere;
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
    if (id === this.host) this.#greeted = this.hostHere = false;
    else this.#tellHost({ type: 'reach', ids: [...this.reached] });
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
    if (id === this.host && received.people) this.#take(received);
  }

  /** @param {Table} table */
  #take(table) {
    // Their browser may have lost us for a moment, without ours knowing.
    const dropped = this.table !== null && this.table.you !== -1 && table.you === -1;
    Object.assign(this, { table, hostHere: true });
    this.#playing = table.started && table.seat !== null;
    if (!this.#greeted || dropped) {
      this.#greeted = true;
      this.#introduce();
    }
    try {
      this.#follow(table);
    } finally {
      this.#changed();
    }
  }

  /** @param {string} name Our new one. */
  rename(name) {
    this.name = name;
    this.#tellHost({ type: 'enter', name });
  }

  /** @param {Action} action What this person does, in the deal or at the table. */
  act(action) {
    if (['ready', 'pair', 'lobby', 'leave'].includes(action.type)) this.#tellHost(action);
    else if (this.deals.length > 0) playIn(this.deals[0], action);
  }

  /** Makes the bot's move, if it has one. */
  moveBot() {
    const deal = this.botDeal;
    if (deal) moveIn(deal);
  }

  /** Asks again for a place at the table, if the host did not answer: what was sent may be lost. */
  insist() {
    if (this.hostHere && this.table?.you === -1) this.#introduce();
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
