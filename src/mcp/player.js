// @ts-check
/** @file Who plays through the MCP server: at one table at a time, or none. */
import { RANKS, SUITS, cardFromJSON } from '../rules.js';
import { Session } from '../session.js';
import { describe, mustAct, newsOf, statusOf } from './describe.js';
import { networkOptions } from './network.js';
import { Storage } from './storage.js';
import { GuestTable, HostTable, SITE, parseLink } from './table.js';

/** @typedef {import('./table.js').Table} Table */
/** @typedef {import('./storage.js').SavedTable} SavedTable */
/** @typedef {import('../rules.js').Rank} Rank */
/** @typedef {import('../rules.js').Suit} Suit */

/** How long joining waits to find the host. */
const FIND_HOST_MS = 20_000;

/** The longest to hold up the game for the hand that our partner shows us. */
const PARTNER_HAND_MS = 3000;

/** How long a closed table takes to be left, as others see it. */
export const LEAVE_MS = 1300;

/**
 * @param {string} text As cards are shown: rank and suit.
 * @returns {import('../rules.js').Card}
 */
export function parseCard(text) {
  // Some write the suits as emoji, with a mark after them.
  const [, rank, suit] = text.trim().toUpperCase().match(/^(\w)\s*(.)\uFE0F?$/u) ?? [];
  if (!RANKS.has(/** @type {Rank} */ (rank)) || !SUITS.includes(/** @type {Suit} */ (suit))) throw new Error(`not a card: ${text}. Write it as shown, like 7♥`);
  return cardFromJSON({ rank: /** @type {Rank} */ (rank), suit: /** @type {Suit} */ (suit) });
}

/** @param {import('../session.js').SavedSession} saved */
function restored(saved) {
  try {
    return Session.fromJSON(saved);
  } catch (error) {
    // As another version saved it: we start again from the lobby.
    console.error('Could not resume the game:', error);
    return new Session(saved.host);
  }
}

export class Player {
  constructor(storage = new Storage()) {
    /** @readonly */ this.storage = storage;
    /** @type {Table | null} */
    this.table = null;
    this.sitting = false;
    /** The news last told. */
    this.told = newsOf(null);
    /** @type {Set<() => void>} */
    this.waiting = new Set();
  }

  /** Tells what the table is like now. */
  look() {
    this.told = newsOf(this.table);
    return describe(this.table);
  }

  changed() {
    this.save();
    for (const wake of this.waiting) wake();
  }

  save() {
    const { table } = this;
    if (table instanceof HostTable) this.storage.saveTable({ role: 'host', site: table.site, room: table.room, session: table.session.toJSON() });
    else if (table instanceof GuestTable && table.told) {
      const { site, room, host, name, last } = table;
      this.storage.saveTable(table.told.ended ? null : { role: 'guest', site, room, host, name, deals: last.map((deal) => deal.toJSON()) });
    }
  }

  /**
   * @param {() => boolean} ready
   * @param {number} ms
   * @param {AbortSignal} [signal]
   * @returns {Promise<void>} Once ready, or out of time.
   */
  async until(ready, ms, signal) {
    if (ready() || signal?.aborted) return;
    const { promise, resolve } = /** @type {PromiseWithResolvers<void>} */ (Promise.withResolvers());
    const wake = () => ready() && resolve();
    const stop = () => resolve();
    const timer = setTimeout(stop, ms);
    this.waiting.add(wake);
    signal?.addEventListener('abort', stop);
    await promise;
    clearTimeout(timer);
    this.waiting.delete(wake);
    signal?.removeEventListener('abort', stop);
  }

  /**
   * Waits for something to do or to know, unless there already is.
   * @param {number} ms
   * @param {AbortSignal} [signal]
   */
  async wait(ms, signal) {
    await this.until(() => !this.table || mustAct(this.table) || newsOf(this.table) !== this.told, ms, signal);
    // Our turn may come before the last cards that we are shown.
    if (mustAct(this.table)) await this.until(() => !this.table?.state?.awaitsPartnerHand, PARTNER_HAND_MS, signal);
    return this.look();
  }

  /** @param {(options: import('../net.js').Options) => Promise<void>} sit */
  async sit(sit) {
    if (this.sitting) throw new Error('already on the way to a table');
    if (this.table && statusOf(this.table) !== 'ended') throw new Error('already at a table: leave it first, with leave_table');
    this.sitting = true;
    try {
      this.table?.close();
      this.table = null;
      await sit(await networkOptions(this.storage));
    } catch (error) {
      /** @type {Table | null} */ (this.table)?.close();
      this.table = null;
      throw error;
    } finally {
      this.sitting = false;
    }
    return this.look();
  }

  /**
   * @param {string} site
   * @param {string} room
   * @param {Session} session
   * @param {import('../net.js').Options} options
   */
  async host(site, room, session, options) {
    /** @type {HostTable} */
    const table = new HostTable(
      site,
      room,
      session,
      () => this.table === table && this.changed(),
      (host) => {
        if (this.table !== table) return;
        table.close();
        this.follow(site, room, host, session.toJSON().host, options).catch((error) => console.error('Could not join the other table:', error));
      },
    );
    this.table = table;
    await table.connect(options);
  }

  /**
   * @param {string} site
   * @param {string} room
   * @param {string} host
   * @param {string} name
   * @param {import('../net.js').Options} options
   * @param {import('../deal.js').SavedDeal[]} [deals]
   */
  async follow(site, room, host, name, options, deals) {
    /** @type {GuestTable} */
    const table = new GuestTable(site, room, host, name, () => this.table === table && this.changed(), deals);
    this.table = table;
    await table.connect(options);
  }

  /** @param {string} name */
  open(name) {
    return this.sit((options) => this.host(SITE, crypto.randomUUID(), new Session(name), options));
  }

  /**
   * @param {string} link
   * @param {string} name
   * @param {AbortSignal} [signal]
   */
  async join(link, name, signal) {
    const { site, room, host } = parseLink(link);
    const saved = this.storage.table();
    const known = saved?.room === room ? saved : null;
    // Our cards are only here, and so is a game that we host.
    if (known?.role === 'host' && !this.table) return this.resume(signal);
    await this.sit((options) => this.follow(site, room, host, name, options, known?.role === 'guest' ? known.deals : []));
    return this.arrive(signal);
  }

  /** @param {AbortSignal} [signal] Waits for the host to have us at the table, if they are there. */
  async arrive(signal) {
    const { table } = this;
    const here = () => {
      if (!(table instanceof GuestTable) || this.table !== table) return true;
      const { told, name, hostHere } = table;
      if (!told || !hostHere) return false;
      // The host first sends the table as it was before they knew of us.
      return told.ended || (told.people.includes(name) && !told.missing.includes(name));
    };
    await this.until(here, FIND_HOST_MS, signal);
    return this.look();
  }

  /** @param {AbortSignal} [signal] */
  async resume(signal) {
    const saved = this.storage.table();
    if (!saved) throw new Error('no table to go back to');
    await this.sit((options) =>
      saved.role === 'host'
        ? this.host(saved.site ?? SITE, saved.room, restored(saved.session), options)
        : this.follow(saved.site ?? SITE, saved.room, saved.host, saved.name, options, saved.deals),
    );
    return this.arrive(signal);
  }

  /** @returns {Table} */
  get seated() {
    if (!this.table) throw new Error('not at a table: open or join one first');
    return this.table;
  }

  /** @returns {HostTable} */
  get hosted() {
    if (!(this.seated instanceof HostTable)) throw new Error('only the host can do this');
    return this.seated;
  }

  /** @param {string} text */
  play(text) {
    const card = parseCard(text);
    const status = statusOf(this.seated);
    if (status !== 'your turn') throw new Error(`not your turn: ${status}`);
    const { hand = [], playable = [] } = this.seated.state?.view ?? {};
    if (!hand.some((c) => c.equals(card))) throw new Error(`${text} is not in your hand`);
    if (!playable.some((c) => c.equals(card))) throw new Error(`${text} may not be played now: see the rules for the Ace and 7 of trumps`);
    this.seated.act({ type: 'play', card });
    return this.look();
  }

  /** @param {boolean} knock */
  chooseTrump(knock) {
    if (statusOf(this.seated) !== 'choosing trump' || !mustAct(this.seated)) throw new Error('not yours to choose now');
    this.seated.act({ type: 'trump', knock });
    return this.look();
  }

  exchange() {
    const status = statusOf(this.seated);
    const playing = status === 'your turn' || status === 'waiting for others';
    if (!playing || !this.seated.state?.view?.canExchange) throw new Error('you cannot exchange the 2 of trumps now');
    this.seated.act({ type: 'exchange' });
    return this.look();
  }

  /** @param {string} [partner] A name; if not given, the computer. */
  start(partner) {
    const { hosted } = this;
    const { session } = hosted;
    const others = session.players.slice(1);
    const mate = others.find(({ name }) => name === partner);
    const names = others.map(({ name }) => name).join(', ');
    if (partner !== undefined && others.length < 2) throw new Error('there are partners only with three or four people');
    if (partner !== undefined && !mate) throw new Error(`${partner} is not one of: ${names}`);
    if (!mate && others.length === 3) throw new Error(`choose a partner: ${names}`);
    hosted.update(() => session.start(mate?.id ?? null));
    return this.look();
  }

  next() {
    const { hosted } = this;
    hosted.update(() => hosted.session.next());
    return this.look();
  }

  backToLobby() {
    const { hosted } = this;
    hosted.update(() => hosted.session.backToLobby());
    return this.look();
  }

  leave() {
    const { seated } = this;
    if (seated instanceof HostTable) seated.end();
    seated.close();
    this.table = null;
    this.storage.saveTable(null);
    for (const wake of this.waiting) wake();
    return this.look();
  }

  /** Goes without ending anything, for resume() to come back. */
  async stop() {
    const { table } = this;
    table?.close();
    this.table = null;
    if (table) await new Promise((resolve) => setTimeout(resolve, LEAVE_MS));
    this.storage.release();
  }
}
