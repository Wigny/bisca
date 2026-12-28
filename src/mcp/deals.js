// @ts-check
/** @file Does what src/deals.js does, without a page: keeps a deal, and passes it on to the others. */
import { Post } from '../post.js';

/** @typedef {import('../deal.js').SharedDeal} SharedDeal */

export class Deals {
  /** @type {Post | null} */
  #post = null;
  #closed = false;
  #send;
  #keep;

  /**
   * @param {(to: string, text: string) => void} send
   * @param {(deals: readonly SharedDeal[]) => void} keep Saves them. It is always called before
   *   anything is sent, and must be done by then: what the others have must not be lost here.
   */
  constructor(send, keep) {
    this.#send = send;
    this.#keep = keep;
  }

  /** @returns {readonly SharedDeal[]} The same deal, as each seat here has it: our own first, and then our bot's. Empty without one. */
  get deals() {
    return this.#post?.deals ?? [];
  }

  /** @param {readonly SharedDeal[]} deals To go on with from now on, instead of any others. */
  begin(deals) {
    this.#post = deals.length > 0 ? new Post(deals, this.#send) : null;
    this.greet();
  }

  /** Tells the others that we are here, once connected or with another deal. */
  greet() {
    if (this.#closed) return;
    this.#keep(this.deals);
    this.#post?.greet();
    this.changed();
  }

  /** To be called after any change. */
  changed = () => {
    // Once we leave, a deal may still be working, and is no longer ours to save.
    if (this.#closed) return;
    this.#keep(this.deals);
    this.#post?.tell();
  };

  /**
   * @param {string} from
   * @param {any} delivery
   */
  receive(from, delivery) {
    this.#post?.receive(from, delivery);
    this.changed();
  }

  /** @param {string} id Someone who came back, and may not have what was last sent. */
  resend(id) {
    this.#post?.forget(id);
    this.changed();
  }

  close() {
    this.#closed = true;
  }
}
