// @ts-check
/**
 * @file Connects a host's Session to the people in the room: tells each of them the table,
 * passes the deal on, and takes what they send; gives way to another host in the room,
 * when the Session should. It knows nothing of the UI, and of the network only that it
 * sends text to an id. The Session stays apart from it, for its
 * tests to pass the deal by hand.
 */
import { Post } from './post.js';

/** @typedef {import('./session.js').Session} Session */
/** @typedef {import('./session.js').Table} Table */
/** @typedef {import('./net.js').Connection} Connection */

export class Hosting {
  /** @type {Connection | null} */
  #connection = null;
  /** @type {Post | null} Passes the deal on, if it is between people, to the others and to a bot here. */
  #post = null;
  /** @type {Map<string, string>} By id, the table last sent: they have it, unless they leave. */
  #told = new Map();
  #closed = false;
  /** @type {[string, Table] | null} Another host's table that came before we knew our own id. */
  #met = null;

  /** @param {Session} session */
  constructor(session) {
    /** @readonly */ this.session = session;
    /** Called on any change, to save and show it, before the others are told. */
    this.onChange = () => {};
    /** Called with the id of another host in the room to join instead, as a guest. */
    this.onYield = (/** @type {string} */ id) => {};
    /** Called when someone comes to the table, or comes back, but not when they change their name. */
    this.onArrive = (/** @type {string} */ id, /** @type {string} */ name) => {};
    // The deal also changes by itself, as when it is done shuffling.
    session.onChange = () => this.changed();
  }

  /** @param {Connection | null} connection Once there is one. */
  setConnection(connection) {
    this.#connection = connection;
    if (this.#met) this.#meet(...this.#met);
    this.#post?.greet();
    this.changed();
  }

  /** Once we leave: a deal may still be working, and is no longer ours to save or send. */
  close() {
    this.#closed = true;
  }

  /** @param {() => void} change A change to the session, which happens in place. */
  update(change) {
    change();
    this.changed();
  }

  /** To be called after any change: saves it, then tells everyone the table and passes the deal on. */
  changed() {
    if (this.#closed) return;
    const { session } = this;
    if (this.#post?.deals[0] !== session.deals[0]) {
      this.#post = session.deals.length > 0 ? new Post(session.deals, (to, text) => this.#connection?.send(to, text)) : null;
      this.#post?.greet();
    }
    // Saved before anything is sent: what the others have must not be lost here.
    this.onChange();
    for (const id of session.connected) {
      const table = JSON.stringify(session.tableFor(id));
      if (!this.#connection || this.#told.get(id) === table) continue;
      this.#told.set(id, table);
      this.#connection.send(id, table);
    }
    this.#post?.tell();
  }

  /** @param {string} id Who came, or came back, and may not have what was last sent. */
  join(id) {
    this.session.join(id);
    this.#told.delete(id);
    this.#post?.forget(id);
    this.changed();
  }

  /** @param {string} id */
  leave(id) {
    this.session.leave(id);
    this.#told.delete(id);
    this.changed();
  }

  /**
   * Takes what someone sent, which is not trusted.
   * @param {string} id
   * @param {string} text
   * @throws {Error} If it is not allowed; the session is left unchanged.
   */
  receive(id, text) {
    const message = JSON.parse(text);
    // Only hosts send their table.
    if (message.people) return this.#meet(id, message);
    const { session } = this;
    const wasHere = session.present.has(id);
    if (message.type === 'parcels') this.#post?.receive(id, message);
    else session.act(id, message);
    this.changed();
    const person = session.people.find((each) => each.id === id);
    if (!wasHere && person) this.onArrive(id, person.name);
  }

  /**
   * Another host in the same room, as when two took it over at once, or its first host came back.
   * @param {string} id
   * @param {Table} table Theirs.
   */
  #meet(id, table) {
    const own = this.#connection?.id;
    this.#met = own === undefined ? [id, table] : null;
    if (own !== undefined && this.session.yieldsTo(table, id < own)) this.onYield(id);
  }

  /** The host quits for good, and tells the others. */
  quit() {
    this.session.ended = true;
    this.changed();
    this.close();
  }
}
