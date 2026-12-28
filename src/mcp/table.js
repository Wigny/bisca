// @ts-check
/**
 * @file A table without a page: what src/host.jsx and src/guest.jsx do, for a
 * program to play. Both kinds have the same shape, a Table.
 */
import { botToMove, moveIn } from '../bot.js';
import { SharedDeal, checkScore, dealsOf, isBot, isFair } from '../deal.js';
import { connect } from '../net.js';
import { HOST, MAX_NAME_LENGTH, playIn, seenIn } from '../session.js';
import { Deals } from './deals.js';

/** @typedef {import('../deal.js').SavedDeal} SavedDeal */
/** @typedef {import('../net.js').Connection} Connection */
/** @typedef {import('../net.js').Options} Options */
/** @typedef {import('../session.js').Action} Action */
/** @typedef {import('../session.js').Seen} Seen */
/** @typedef {import('../session.js').Session} Session */
/** @typedef {import('../session.js').Table} Told What the host tells of the table. */
/** @typedef {Told & Seen} State */

/**
 * @typedef {object} Table
 * @property {'host' | 'guest'} role
 * @property {string} room
 * @property {State | null} state As we see it. Null for a guest until the host tells of the table.
 * @property {string | null} link For others to join.
 * @property {boolean} hostHere
 * @property {boolean} failed Whether someone could not be reached.
 * @property {string | null} distrust Why we do not play in the deal that the host started, if so.
 * @property {(action: Action) => void} act
 * @property {() => void} close
 */

/** The page that links lead to, unless they came from another, such as a preview of it. */
export const SITE = process.env.BISCA_SITE || 'https://wigny.github.io/bisca/';

/** How long bots take to play, for people to see each card land. */
const BOT_MS = 2000;

/** As in src/host.jsx. */
const DEAL_AGAIN_MS = 3000;
const MAX_FAILED_DEALS = 3;

/** More than can be in a lobby that is worth reading. */
const MAX_PEOPLE = 30;

/**
 * @param {string} site
 * @param {string} room
 * @param {string} host
 */
const linkTo = (site, room, host) => `${site}#${room}.${host}`;

/**
 * @param {string} link
 * @returns {{ site: string, room: string, host: string }}
 */
export function parseLink(link) {
  const [site, invitation = ''] = link.trim().split('#');
  const [room, host] = invitation.split('.');
  if (!room || !host) throw new Error('not an invite link: it should end in #room.host');
  return { site: site || SITE, room, host };
}

/** Does something after a while, unless by then it is no longer to be done. */
class Later {
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  #timer = undefined;

  /**
   * To be called after any change.
   * @param {boolean} due Whether it is to be done. If it already was, it is not put off.
   * @param {number} ms
   * @param {() => void} act
   */
  set(due, ms, act) {
    if (!due) {
      clearTimeout(this.#timer);
      this.#timer = undefined;
    }
    if (!due || this.#timer !== undefined) return;
    this.#timer = setTimeout(() => {
      this.#timer = undefined;
      act();
    }, ms);
  }
}

/** @implements {Table} */
export class HostTable {
  /**
   * @param {string} site The page that people join with.
   * @param {string} room
   * @param {Session} session
   * @param {() => void} onChange Must save the table at once.
   * @param {(host: string) => void} onYield Another table in the room is to be joined instead.
   */
  constructor(site, room, session, onChange, onYield) {
    /** @readonly */ this.role = /** @type {const} */ ('host');
    /** @readonly */ this.site = site;
    /** @readonly */ this.room = room;
    /** @readonly */ this.session = session;
    this.onYield = onYield;
    this.hostHere = true;
    /** @type {string | null} */
    this.distrust = null;
    this.failed = false;
    this.closed = false;
    /** @type {Connection | null} */
    this.connection = null;
    this.bot = new Later();
    this.again = new Later();
    this.failedDeals = 0;
    // The table goes first: it tells the guests of the deal.
    this.deals = new Deals(
      (to, text) => this.connection?.send(to, text),
      () => {
        onChange();
        this.tellGuests();
        this.goOn();
      },
    );
    session.onChange = this.deals.changed;
  }

  /** @param {Options} options */
  async connect(options) {
    const { session, deals } = this;
    deals.begin(session.deals);
    /** @type {{ id: string, table: Told }[]} Met before we know our own id. */
    const met = [];
    const meet = (/** @type {string} */ id, /** @type {Told} */ table) => {
      if (!this.connection) met.push({ id, table });
      else if (!this.closed && session.yieldsTo(table, id < this.connection.id)) this.onYield(id);
    };
    const connection = await connect(
      this.room,
      {
        onJoin: (id) => {
          this.failed = false;
          session.join(id);
          deals.resend(id);
        },
        onLeave: (id) => this.update(() => session.leave(id)),
        onMessage: (id, text) => {
          try {
            const message = JSON.parse(text);
            // Only hosts send their table.
            if (message.people) return meet(id, message);
            if (message.type === 'parcels') return deals.receive(id, message);
            this.update(() => session.act(id, message));
          } catch (error) {
            console.error('Refused an action from a guest:', error);
          }
        },
        onVoice: () => {},
        onFail: () => {
          this.failed = true;
        },
      },
      options,
    );
    this.connection = connection;
    deals.greet();
    for (const { id, table } of met) meet(id, table);
  }

  /** @param {() => void} change A change to the session, which happens in place. */
  update(change) {
    change();
    if (this.session.deals[0] === this.deals.deals[0]) this.deals.changed();
    else this.deals.begin(this.session.deals);
  }

  /** Has bots play and, as nothing else can be done with it, a deal that failed dealt again. */
  goOn() {
    const { session } = this;
    this.bot.set(session.botTurn && !this.closed, BOT_MS, () => this.update(() => session.moveBot()));
    const { finished, view } = session.seen;
    if (finished) this.failedDeals = 0;
    this.again.set(this.dealsAgain, view?.result ? DEAL_AGAIN_MS : 0, () => {
      this.failedDeals++;
      this.update(() => session.dealAgain());
    });
  }

  /** Not one refused for its score, nor among other versions of the game: it would fail again. */
  get dealsAgain() {
    const { session } = this;
    const fails = session.spoiled && !session.paused && session.refusedBy === null && session.seen.problem?.kind !== 'version';
    return fails && this.failedDeals < MAX_FAILED_DEALS && !this.closed;
  }

  tellGuests() {
    const { session, connection } = this;
    for (const id of session.connected) connection?.send(id, JSON.stringify(session.tableFor(id)));
  }

  /** @returns {State} */
  get state() {
    return { ...this.session.tableFor(HOST), ...this.session.seen };
  }

  get link() {
    return this.connection && linkTo(this.site, this.room, this.connection.id);
  }

  /** @param {Action} action */
  act(action) {
    this.update(() => this.session.act(HOST, action));
  }

  /** Ends the game for everyone. Without it, closing only leaves them waiting for us. */
  end() {
    this.session.ended = true;
    this.tellGuests();
  }

  close() {
    this.closed = true;
    this.deals.close();
    this.goOn();
    this.connection?.close();
  }
}

/**
 * Reads the names in what a host tells, for a language model to be shown: none is
 * longer than a name, whatever the host sends.
 * @param {any} told
 * @returns {Told}
 */
function withNames(told) {
  const short = (/** @type {unknown} */ name) => String(name).slice(0, MAX_NAME_LENGTH);
  const list = (/** @type {unknown[]} */ names) => names.slice(0, MAX_PEOPLE).map(short);
  return {
    ...told,
    people: list(told.people),
    names: told.names.slice(0, 4).map((/** @type {unknown} */ name) => (name === null ? null : short(name))),
    missing: list(told.missing),
    apart: told.apart.slice(0, MAX_PEOPLE).map(list),
    refusedBy: told.refusedBy === null ? null : short(told.refusedBy),
  };
}

/**
 * Unlike the page, it never takes over the room of a host who is not there.
 * @implements {Table}
 */
export class GuestTable {
  /**
   * @param {string} site The page in the link.
   * @param {string} room
   * @param {string} host The id of the host in the link.
   * @param {string} name
   * @param {() => void} onChange Must save the table at once.
   * @param {SavedDeal[]} [saved] The last deal that we played in there, for our cards.
   */
  constructor(site, room, host, name, onChange, saved = []) {
    /** @readonly */ this.role = /** @type {const} */ ('guest');
    /** @readonly */ this.site = site;
    /** @readonly */ this.room = room;
    /** The host followed now. */
    this.host = host;
    /** @readonly */ this.name = name;
    this.onChange = onChange;
    this.hostHere = false;
    /** Whether the host has sent their table since they last came: until then, they may not know of us. */
    this.greeted = false;
    this.failed = false;
    this.closed = false;
    /** @type {Told | null} */
    this.told = null;
    /** @type {string | null} */
    this.distrust = null;
    /** @type {string | null} The id of a deal whose score is wrong. */
    this.refused = null;
    /** @type {Set<string>} Ids of the people we are connected to. */
    this.reached = new Set();
    /** @type {Connection | null} */
    this.connection = null;
    this.bot = new Later();
    this.deals = new Deals(
      (to, text) => this.connection?.send(to, text),
      (deals) => {
        if (deals.length > 0) this.last = deals;
        this.onChange();
        this.goOn();
      },
    );
    /** @type {readonly SharedDeal[]} Our copy of the last deal there, even if we are not in it now. */
    this.last = [];
    this.saved = saved;
  }

  /** @param {Options} options */
  async connect(options) {
    this.last = SharedDeal.allFromJSON(this.saved, this.deals.changed) ?? [];
    this.connection = await connect(
      this.room,
      {
        onJoin: (id) => {
          this.reached.add(id);
          this.deals.resend(id);
          // They may be here as a guest of another host: only their table tells.
          if (id === this.host) this.greeted = false;
          this.tellReach();
        },
        onLeave: (id) => {
          this.reached.delete(id);
          if (id === this.host) this.hostHere = false;
          this.tellReach();
          this.onChange();
          this.goOn();
        },
        onMessage: (id, text) => {
          try {
            const message = JSON.parse(text);
            if (message.type === 'parcels') this.deals.receive(id, message);
            // Only hosts send their table.
            else if (message.people) this.receive(id, withNames(message));
          } catch (error) {
            console.error('Could not read what was sent:', error);
          }
        },
        onVoice: () => {},
        onFail: () => {
          this.failed = true;
          this.onChange();
        },
      },
      options,
    );
    // What came before we knew our own id.
    if (this.hostHere && this.told) {
      this.enter();
      this.follow(this.told);
    }
  }

  /**
   * @param {string} id
   * @param {Told} told
   */
  receive(id, told) {
    const other = id !== this.host;
    // A game under way waits for its own host.
    if (other && (this.hostHere || this.told?.started || told.ended)) return;
    const arrived = other || !this.hostHere || !this.greeted;
    Object.assign(this, { host: id, hostHere: true, greeted: true, failed: false, told });
    if (this.connection) {
      if (arrived) this.enter();
      this.follow(told);
    }
    this.onChange();
    this.goOn();
  }

  /**
   * Has our copy of the deal that the host tells of, if they do.
   * @param {Told} told
   */
  follow({ terms, seat }) {
    const { deals, last } = this;
    this.distrust = null;
    if (!terms || seat === null) {
      this.last = [];
      if (deals.deals.length > 0) deals.begin([]);
      return;
    }
    if (deals.deals[0]?.terms.id === terms.id) return;
    if (last[0]?.terms.id === terms.id) return deals.begin(last);
    const me = /** @type {Connection} */ (this.connection).id;
    try {
      const ids = terms.ids.map((id) => (id === HOST ? this.host : id));
      if (ids[seat] !== me || isBot(ids, seat)) throw new Error('the host has someone else in our seat');
      if (!isFair(ids)) throw new Error('someone would have the cards of an opponent');
      // Without a copy of the last deal, as after it was lost, there is nothing to check it with.
      if (checkScore({ ...terms, ids }, last[0]) !== 'wrong') return deals.begin(dealsOf({ ...terms, ids }, me, deals.changed));
      this.refused = terms.id;
      this.distrust = 'its score does not follow from the last deal';
      this.tellHost({ type: 'refuse', deal: terms.id });
    } catch (error) {
      this.distrust = /** @type {Error} */ (error).message;
    }
    deals.begin([]);
  }

  enter() {
    this.tellHost({ type: 'enter', name: this.name });
    this.tellReach();
    if (this.refused !== null) this.tellHost({ type: 'refuse', deal: this.refused });
  }

  /** The host pauses the game while two who play cannot reach each other. */
  tellReach() {
    if (this.greeted) this.tellHost({ type: 'reach', ids: [...this.reached] });
  }

  /** @param {Action} news */
  tellHost(news) {
    this.connection?.send(this.host, JSON.stringify(news));
  }

  /** @returns {State | null} */
  get state() {
    const { told } = this;
    if (!told) return null;
    const { deals } = this.deals;
    // Not one that is over for the host, who already started another.
    if (deals.length > 0 && deals[0].terms.id === told.terms?.id) {
      // A bot is shown as one, whatever name the host gives it.
      const names = told.names.map((name, seat) => (isBot(deals[0].terms.ids, seat) ? null : name));
      return { ...told, names, ...seenIn(deals) };
    }
    return { ...told, view: null, awaitsPartnerHand: false, chooser: null, dealer: 0, points: [0, 0], problem: null, finished: false };
  }

  /** Has our bot play, if we have one: it is our partner. */
  goOn() {
    const { told, hostHere } = this;
    const { deals } = this.deals;
    const goesOn = !this.closed && hostHere && told?.missing.length === 0 && told.apart.length === 0;
    this.bot.set(goesOn && botToMove(deals) !== undefined, BOT_MS, () => {
      const bot = botToMove(this.deals.deals);
      if (bot) moveIn(bot);
    });
  }

  get link() {
    return linkTo(this.site, this.room, this.host);
  }

  /** @param {Action} action */
  act(action) {
    const [deal] = this.deals.deals;
    if (!deal) throw new Error('no deal yet');
    playIn(deal, action);
  }

  close() {
    this.closed = true;
    this.deals.close();
    this.goOn();
    this.connection?.close();
  }
}
