// @ts-check
/**
 * @file Carries a SharedDeal between the players: sends what it has for each, again
 * when they come back, and hands it what comes from them. How it is sent is not known here.
 */

/** @typedef {import('./deal.js').SharedDeal} SharedDeal */
/** @typedef {import('./deal.js').Parcel} Parcel */
/** @typedef {import('./rules.js').Seat} Seat */

/**
 * @typedef {object} Delivery
 * @property {'parcels'} type
 * @property {string} deal Its id.
 * @property {boolean} again Whether who sends this may not have what was last sent to them.
 * @property {Parcel[]} parcels
 */

export class Post {
  /** @type {Map<string, string>} What was last sent to each: they have it, unless they leave. */
  #sent = new Map();
  #send;

  /**
   * @param {SharedDeal} deal
   * @param {(to: string, text: string) => void} send
   */
  constructor(deal, send) {
    /** @readonly */ this.deal = deal;
    this.#send = send;
  }

  /** Sends what the others may not have. Save the deal before. */
  tell() {
    for (const seat of this.deal.waiting) {
      const to = this.deal.terms.ids[seat];
      const text = this.#pack(seat, false);
      if (this.#sent.get(to) === text) continue;
      this.#sent.set(to, text);
      this.#send(to, text);
    }
  }

  /** Tells the others that we are here now, for them to send what they could not. Save the deal before. */
  greet() {
    for (const [seat, to] of this.deal.terms.ids.entries()) {
      if (seat !== this.deal.seat) this.#send(to, this.#pack(/** @type {Seat} */ (seat), true));
    }
  }

  /** @param {string} id Someone who came back, and may not have what was last sent. */
  forget(id) {
    this.#sent.delete(id);
  }

  /**
   * Hands over what someone sent, which is not trusted. Then save the deal, and tell().
   * @param {string} from
   * @param {any} delivery
   */
  receive(from, { deal, again, parcels }) {
    const { terms } = this.deal;
    const seat = terms.ids.indexOf(from);
    if (deal !== terms.id || seat === -1 || !Array.isArray(parcels)) return;
    if (again) this.forget(from);
    for (const parcel of parcels) this.deal.receive(/** @type {Seat} */ (seat), parcel);
  }

  /**
   * @param {Seat} seat
   * @param {boolean} again
   */
  #pack(seat, again) {
    /** @type {Delivery} */
    const delivery = { type: 'parcels', deal: this.deal.terms.id, again, parcels: this.deal.parcelsFor(seat) };
    return JSON.stringify(delivery);
  }
}
