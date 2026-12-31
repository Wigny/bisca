// @ts-check
/**
 * @file This person in the room where all meet: which tables there are, and the one they are at,
 * if any, as its host or a guest, or look for, as they came through its link. A table is of whoever opened it, and closes when they leave.
 * It also counts the time after which something happens by itself. It knows nothing of the UI.
 */
import { isBot } from './deal.js';
import { GuestSession } from './guest.js';
import { Hosting } from './host.js';
import { CLOCK_MS, HOST, Session, TABLE_ID, seenIn } from './session.js';

/** @typedef {import('./session.js').Action} Action */
/** @typedef {import('./session.js').Table} Table */
/** @typedef {import('./session.js').Seen} Seen */
/** @typedef {import('./session.js').Clock} Clock */
/** @typedef {import('./net.js').Connection} Connection */

/**
 * What outlives a reload of the page, for whoever is at a table.
 * @typedef {object} Store
 * @property {() => Session | null} game The table that this browser hosted a moment ago.
 * @property {(session: Session) => void} saveGame
 * @property {() => void} forgetGame
 * @property {() => Place | null} playing The table of someone else where this browser was a moment ago.
 * @property {(place: Place) => void} savePlaying
 * @property {() => void} forgetPlaying
 * @property {import('./guest.js').DealStore} deals
 */

/** @typedef {{ host: string, table: string }} Place The ids of both. */

/**
 * Why this person is not at the table they were at, or wanted. closed: its host left. full: others came first. playing: a game started without them.
 * @typedef {{ kind: 'closed' | 'full' | 'playing', name: string }} Notice name: the host's.
 */

/** How often to keep that the game goes on, which nobody may have changed for a while, and to ask again for a place. */
const KEEP_MS = 5000;

/** How long a table without a game waits for its host, as when they reload the page. */
const HOST_MS = 10_000;

/** How long all see that a deal whose result was shown does not count, before it is dealt again. */
const DEAL_AGAIN_MS = 3000;

/** How many deals may fail in a row, each dealt again at once, before the game stops. */
const MAX_FAILED_DEALS = 3;

/** @type {Seen} */
const NOTHING = { view: null, chooser: null, dealer: 0, points: [0, 0], problem: null, finished: false };

/**
 * @param {any} table As it may come from the network.
 * @returns {table is Table} Whether it can be listed.
 */
const isTable = (table) => {
  const { id, people } = table;
  return TABLE_ID.test(id) && Array.isArray(people) && people.length > 0 && people.every((person) => typeof person?.name === 'string');
};

export class Member {
  /** @type {Connection | null} */
  #connection = null;
  /** @type {{ key: string, timer: ReturnType<typeof setTimeout> } | null} */
  #due = null;
  #closed = false;
  #keeping;
  /** How many deals failed in a row. */
  #failedDeals = 0;

  /**
   * @param {string} name
   * @param {Store} store
   */
  constructor(name, store) {
    this.name = name;
    /** @readonly */ this.store = store;
    /** @type {Set<string>} Ids of everyone else in the room. */
    this.people = new Set();
    /** @type {Map<string, Table>} By the id of their hosts, the other tables in the room. */
    this.tables = new Map();
    /** Whether the network could not connect us to anyone. */
    this.failed = false;
    /** @type {Notice | null} */
    this.notice = null;
    /** Called whenever anything changes, to show it. */
    this.onChange = () => {};
    const game = store.game();
    const place = store.playing();
    /** @type {Hosting | GuestSession | null} Null while at no table. */
    this.role = game ? new Hosting(game) : place ? new GuestSession(name, place.host, store.deals, true) : null;
    /** @type {string | null} The id of the table this person is at or, without a role, looks for. */
    this.at = game?.id ?? place?.table ?? null;
    if (this.role) this.role.onChange = () => this.#changed();
    this.#keeping = setInterval(() => {
      if (this.role instanceof GuestSession) this.role.insist();
      this.#keep();
    }, KEEP_MS);
  }

  /** @returns {Session | null} The table, if this person hosts it. */
  get session() {
    return this.role instanceof Hosting ? this.role.session : null;
  }

  /** @returns {(Table & Seen) | null} The table as this person sees it. Null at none, or until a guest was told of it. */
  get state() {
    if (this.role instanceof Hosting) return { ...this.role.session.tableFor(HOST), ...this.role.session.seen };
    if (!this.role?.table) return null;
    const { table, deals } = this.role;
    const { ids } = deals[0]?.terms ?? { ids: [] };
    // A bot is shown as one, whatever name the host gives it.
    return { ...table, ...(deals.length > 0 ? seenIn(deals) : NOTHING), names: table.names.map((name, seat) => (isBot(ids, seat) ? null : name)) };
  }

  /** Whether the host is here: without them, the table is as they last told of it. */
  get hostHere() {
    return this.role instanceof Hosting || this.role?.hostHere === true;
  }

  /** @returns {string[]} Ids of the others at the table, whom to talk to. */
  get company() {
    const { role } = this;
    if (role instanceof Hosting) return role.session.people.map(({ id }) => id).filter((id) => id !== HOST);
    // Not of a table where we have no place yet.
    if (!role?.table || role.table.you === -1) return [];
    const ids = role.table.people.map(({ id }) => (id === HOST ? role.host : id));
    return ids.filter((id) => id !== this.#connection?.id);
  }

  /**
   * @param {string} id
   * @returns {string | null} The name of someone else at the table, as all there know them. Null if they are not at it.
   */
  nameOf(id) {
    if (!this.company.includes(id)) return null;
    const { role } = this;
    const known = role instanceof GuestSession && id === role.host ? HOST : id;
    return this.state?.people.find((person) => person.id === known)?.name ?? null;
  }

  /**
   * @returns {'again' | 'stopped' | null} What becomes of a deal that failed, at the table of its host. It is dealt again
   *   at once, as nothing else can be done; not one refused for its score, nor among other versions
   *   of the game, as it would fail again, nor if deals keep failing.
   */
  get failedDeal() {
    const { session } = this;
    if (!session?.spoiled || session.paused || session.refusedBy !== null || session.seen.problem?.kind === 'version') return null;
    return this.#failedDeals < MAX_FAILED_DEALS ? 'again' : 'stopped';
  }

  /** @returns {Clock | null} What happens by itself in a while, for all to see. */
  get clock() {
    if (this.role instanceof Hosting) return this.role.session.clock;
    if (this.role?.hostHere) return this.role.table?.clock ?? null;
    return this.role?.waiting ? { kind: 'pause', key: 'host' } : null;
  }

  /** @returns {boolean} Whether a bot whose cards are here is to move. */
  get botTurn() {
    if (this.role instanceof Hosting) return this.role.session.botTurn;
    return this.role?.botDeal !== undefined;
  }

  moveBot() {
    const { role } = this;
    if (role instanceof Hosting) role.update(() => role.session.moveBot());
    else role?.moveBot();
  }

  /** @param {Action} action What this person does at the table. It is refused, and changes nothing, if it is not allowed. */
  act(action) {
    const { role } = this;
    if (role instanceof Hosting) role.update(() => role.session.act(HOST, action));
    else role?.act(action);
  }

  /** @param {string} name */
  rename(name) {
    this.name = name;
    if (this.role instanceof Hosting) this.act({ type: 'enter', name });
    else this.role?.rename(name);
  }

  /** @returns {string} The id of the table that this person opens. */
  open() {
    const session = new Session(this.name);
    this.#sit(new Hosting(session), session.id);
    return session.id;
  }

  /** @param {string} id Of the table to go to, once it is there. */
  visit(id) {
    if (this.at === id) return;
    if (this.at !== null) this.leaveTable();
    Object.assign(this, { at: id, notice: null });
    this.#find();
    this.#changed();
  }

  /** Sits at the table this person looks for, if it is there. */
  #find() {
    if (this.role) return;
    const found = [...this.tables].find(([, { id }]) => id === this.at);
    if (!found) return;
    const [host, table] = found;
    const role = new GuestSession(this.name, host, this.store.deals);
    this.#sit(role, table.id);
    role.receive(host, JSON.stringify(table));
  }

  /** Leaves the table, for good. It ends the game, if there is one, and closes the table if it is theirs. */
  leaveTable() {
    if (this.role instanceof Hosting) for (const id of this.people) this.#connection?.send(id, JSON.stringify({ type: 'closed' }));
    else this.role?.act({ type: 'leave' });
    this.#stand(null);
  }

  /** @param {Connection} connection Once there is one. */
  setConnection(connection) {
    this.#connection = connection;
    this.role?.setConnection(connection);
    this.#changed();
  }

  /** @param {string} id */
  join(id) {
    this.people.add(id);
    this.failed = false;
    this.role?.join(id);
    this.#changed();
  }

  /** @param {string} id */
  leave(id) {
    this.people.delete(id);
    this.tables.delete(id);
    this.role?.leave(id);
    this.#changed();
  }

  /**
   * @param {string} id
   * @param {string} text What they sent, which is not trusted.
   */
  receive(id, text) {
    try {
      const message = JSON.parse(text);
      const ours = this.role instanceof GuestSession && this.role.host === id;
      if (message.type === 'closed') {
        this.tables.delete(id);
        if (ours) this.#stand('closed');
      } else if (message.type === 'full') {
        if (ours) this.#stand(this.state?.started ? 'playing' : 'full');
      } else if (message.people) {
        if (!isTable(message)) throw new Error('not a table');
        this.tables.set(id, message);
        if (ours) this.role?.receive(id, text);
        else this.#find();
      } else this.role?.receive(id, text);
    } catch (error) {
      console.warn('Refused what came from the network:', error);
    }
    this.#changed();
  }

  /** It connects again, after it could not. */
  retry() {
    this.failed = false;
    this.#changed();
  }

  /** Someone could not be reached. */
  fail() {
    this.failed = this.people.size === 0;
    this.#changed();
  }

  /** The page closes. */
  close() {
    this.#closed = true;
    this.role?.close();
    clearInterval(this.#keeping);
    clearTimeout(this.#due?.timer);
  }

  /**
   * @param {Hosting | GuestSession} role
   * @param {string} at The id of the table.
   */
  #sit(role, at) {
    this.role?.close();
    this.at = at;
    this.notice = null;
    this.role = role;
    role.onChange = () => this.#changed();
    for (const id of this.people) role.join(id);
    if (this.#connection) role.setConnection(this.#connection);
    this.#changed();
  }

  /** @param {Notice['kind'] | null} why Null if they chose to. */
  #stand(why) {
    const name = this.state?.people[0].name;
    this.notice = why && name ? { kind: why, name } : null;
    this.role?.close();
    this.role = this.at = null;
    this.store.deals.forget();
    this.#changed();
  }

  /** @returns {{ key: string, ms: number, act: () => void } | null} What this browser is to do in a while. */
  get #next() {
    const { role } = this;
    if (role instanceof Hosting) {
      const { session } = role;
      if (this.failedDeal === 'again') {
        // Once its result was shown, all see first that it does not count.
        const again = () => {
          this.#failedDeals++;
          role.update(() => session.dealAgain());
        };
        return { key: `again ${session.deal}`, ms: session.seen.view?.result ? DEAL_AGAIN_MS : 0, act: again };
      }
      const { clock } = session;
      return clock && { key: clock.key, ms: CLOCK_MS[clock.kind], act: () => role.update(() => session.timeUp()) };
    }
    if (!role || role.hostHere || !this.#connection) return null;
    return { key: `host ${role.waiting}`, ms: role.waiting ? CLOCK_MS.pause : HOST_MS, act: () => this.#stand('closed') };
  }

  #changed() {
    if (this.#closed) return;
    if (this.session?.seen.finished) this.#failedDeals = 0;
    const next = this.#next;
    if (next?.key !== this.#due?.key) {
      clearTimeout(this.#due?.timer);
      const act = () => {
        this.#due = null;
        next?.act();
        this.#changed();
      };
      this.#due = next && { key: next.key, timer: setTimeout(act, next.ms) };
    }
    this.#keep();
    this.onChange();
  }

  /** Keeps the table for a reload, while this person is at one. */
  #keep() {
    const { role, store } = this;
    if (role instanceof Hosting) store.saveGame(role.session);
    else store.forgetGame();
    if (role instanceof GuestSession && this.at !== null) store.savePlaying({ host: role.host, table: this.at });
    else store.forgetPlaying();
  }
}
