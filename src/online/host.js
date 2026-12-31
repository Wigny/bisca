// @ts-check
/**
 * @file Connects a host's Session to the people in the room: tells each of them the table,
 * passes the deal on, and takes what they send. It knows nothing of the UI, and of the
 * network only that it sends text to an id. The Session stays apart from it, for its
 * tests to pass the deal by hand.
 */
import { Post } from './post.js';

/** @typedef {import('./session.js').Session} Session */
/** @typedef {import('./net.js').Connection} Connection */

export class Hosting {
  /** @type {Connection | null} */
  #connection = null;
  /** @type {Post | null} Passes the deal on, if it is between people, to the others and to a bot here. */
  #post = null;
  /** @type {Map<string, string>} By id, the table last sent: they have it, unless they leave. */
  #told = new Map();
  #closed = false;

  /** @param {Session} session */
  constructor(session) {
    /** @readonly */ this.session = session;
    /** Called on any change, to save and show it, before the others are told. */
    this.onChange = () => {};
    // The deal also changes by itself, as when it is done shuffling.
    session.onChange = () => this.changed();
  }

  /** @param {Connection | null} connection Once there is one. */
  setConnection(connection) {
    this.#connection = connection;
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

  /** To be called after any change: goes on if all are ready, saves it, then tells everyone the table and passes the deal on. */
  changed() {
    if (this.#closed) return;
    const { session } = this;
    session.settle();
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
    if (message.type === 'parcels') this.#post?.receive(id, message);
    else {
      try {
        // Whoever asks for a place does not know the table to have them.
        if (message.type === 'enter') this.#told.delete(id);
        this.session.act(id, message);
      } catch (error) {
        // Someone else was faster, perhaps.
        if (message.type === 'enter') this.#connection?.send(id, JSON.stringify({ type: 'full' }));
        throw error;
      }
    }
    this.changed();
  }
}
