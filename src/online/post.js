// @ts-check
/**
 * @file Carries a deal between the players: sends what each SharedDeal in this browser
 * has for the others, again when they come back, and hands over what comes from them.
 * There is more than one here when bots play. How it is sent is not known here.
 */

/** @typedef {import('./deal.js').SharedDeal} SharedDeal */
/** @typedef {import('./deal.js').Parcel} Parcel */
/** @typedef {import('../game/rules.js').Seat} Seat */

/**
 * @typedef {object} Delivery
 * @property {'parcels'} type
 * @property {string} deal Its id.
 * @property {Seat} from
 * @property {Seat} to
 * @property {boolean} again Whether who sends this may not have what was last sent to them.
 * @property {Parcel[]} parcels
 */

export class Post {
  /** @type {Map<string, string>} What was last sent from a seat to another: they have it, unless they leave. */
  #sent = new Map();
  #send;

  /**
   * @param {readonly SharedDeal[]} deals The same deal, as each seat in this browser has it.
   * @param {(to: string, text: string) => void} send
   */
  constructor(deals, send) {
    /** @readonly */ this.deals = deals;
    this.#send = send;
  }

  /** Sends what the others may not have. Save the deals before. */
  tell() {
    /** @type {(() => void)[]} */
    const here = [];
    for (const deal of this.deals) {
      for (const to of deal.waiting) {
        const delivery = this.#pack(deal, to, false);
        const text = JSON.stringify(delivery);
        const way = `${deal.seat}>${to}`;
        if (this.#sent.get(way) === text) continue;
        this.#sent.set(way, text);
        const other = this.#dealAt(to);
        if (other) here.push(() => this.#handOver(other, JSON.parse(text)));
        else this.#send(deal.terms.ids[to], text);
      }
    }
    // These change deals, which are to be saved again before any more is sent.
    for (const handOver of here) handOver();
  }

  /** Tells the others that we are here now, for them to send what they could not. Save the deals before. */
  greet() {
    for (const deal of this.deals) {
      for (const [seat, id] of deal.terms.ids.entries()) {
        const to = /** @type {Seat} */ (seat);
        if (!this.#dealAt(to)) this.#send(id, JSON.stringify(this.#pack(deal, to, true)));
      }
    }
  }

  /** @param {string} id Someone who came back, and may not have what was last sent. */
  forget(id) {
    for (const [seat, other] of this.deals[0].terms.ids.entries()) {
      if (other === id) for (const deal of this.deals) this.#sent.delete(`${deal.seat}>${seat}`);
    }
  }

  /**
   * Hands over what someone sent, which is not trusted. Then save the deals, and tell().
   * @param {string} id
   * @param {any} delivery
   */
  receive(id, delivery) {
    const { terms } = this.deals[0];
    const deal = this.#dealAt(delivery.to);
    if (delivery.deal !== terms.id || !deal || !Number.isInteger(delivery.from) || terms.ids[delivery.from] !== id || !Array.isArray(delivery.parcels)) return;
    if (delivery.again) this.#sent.delete(`${delivery.to}>${delivery.from}`);
    this.#handOver(deal, delivery);
  }

  /** @param {Seat} seat */
  #dealAt(seat) {
    return this.deals.find((deal) => deal.seat === seat);
  }

  /**
   * @param {SharedDeal} deal
   * @param {Delivery} delivery
   */
  #handOver(deal, { from, parcels }) {
    for (const parcel of parcels) deal.receive(from, parcel);
  }

  /**
   * @param {SharedDeal} deal
   * @param {Seat} to
   * @param {boolean} again
   * @returns {Delivery}
   */
  #pack(deal, to, again) {
    return { type: 'parcels', deal: deal.terms.id, from: deal.seat, to, again, parcels: deal.parcelsFor(to) };
  }
}
