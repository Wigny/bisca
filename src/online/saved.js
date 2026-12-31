// @ts-check
/**
 * @file The table that this browser is at, kept for a moment, for a
 * reload of the page not to lose it: the whole of it for its host, and for a guest
 * where it is, and their copy of the last deal, and their bot's.
 */
import { SharedDeal } from './deal.js';
import { CLOCK_MS, Session } from './session.js';

const PREFIX = 'bisca:hosted:';

/** Before the room where it is. */
const DEAL_PREFIX = 'bisca:deal:';

/** Before the room whose host a guest plays with. */
const HOST_PREFIX = 'bisca:playing:';

/** How long a game waits for whoever left it: as long as the others wait for them. */
const KEPT_MS = CLOCK_MS.pause;

/** How long anything stays in the browser once nobody comes back to it. */
const TIDY_MS = 24 * 60 * 60 * 1000;

/**
 * Keeps it if there is room. If not, the game goes on, and only a reload would lose it.
 * @param {string} key
 * @param {object} data What to keep there, with when it was.
 */
function keep(key, data) {
  try {
    localStorage.setItem(key, JSON.stringify({ ...data, at: Date.now() }));
  } catch (error) {
    // An older copy would be resumed as if it were the game.
    localStorage.removeItem(key);
    console.warn('Could not save:', error);
  }
}

/**
 * @param {string} key
 * @returns {any} Null if nothing is kept there.
 */
const kept = (key) => JSON.parse(localStorage.getItem(key) ?? 'null');

/** @param {string} key */
function keptNow(key) {
  const saved = kept(key);
  return saved && Date.now() - saved.at < KEPT_MS ? saved : null;
}

/**
 * To be called again every now and then during the game, as it is kept for long only after the last time.
 * @param {string} room
 * @param {Session} session
 */
export const saveGame = (room, session) => keep(PREFIX + room, { session });

/**
 * @param {string} room
 * @returns {Session | null}
 */
export function savedGame(room) {
  const saved = keptNow(PREFIX + room);
  try {
    return saved && Session.fromJSON(saved.session);
  } catch (error) {
    // As another version saved it: the host starts again from the lobby.
    console.warn('Could not resume the game:', error);
    forgetGame(room);
    return null;
  }
}

/** @param {string} room */
export function forgetGame(room) {
  localStorage.removeItem(PREFIX + room);
}

/**
 * @param {string} room
 * @param {readonly SharedDeal[]} deals The last one there, as each seat here has it.
 */
export const saveDeals = (room, deals) => keep(DEAL_PREFIX + room, { deals });

/**
 * @param {string} room
 * @param {() => void} onChange
 * @returns {SharedDeal[] | null}
 */
export function savedDeals(room, onChange) {
  const saved = kept(DEAL_PREFIX + room);
  return saved && SharedDeal.allFromJSON(saved.deals, onChange);
}

/** @param {string} room */
export const forgetDeals = (room) => localStorage.removeItem(DEAL_PREFIX + room);

/** Forgets what earlier versions kept, in rooms of their own. Call it once, before the others. */
export function tidyGames() {
  for (const key of Object.keys(localStorage)) {
    if (![PREFIX, DEAL_PREFIX, HOST_PREFIX].some((prefix) => key.startsWith(prefix))) continue;
    if (!(Date.now() - kept(key).at < TIDY_MS)) localStorage.removeItem(key);
  }
}

/**
 * To be called again every now and then during the game, like saveGame().
 * @param {string} room
 * @param {import('./member.js').Place} place The table of someone else where this browser is.
 */
export const savePlaying = (room, place) => keep(HOST_PREFIX + room, place);

/**
 * @param {string} room
 * @returns {import('./member.js').Place | null} Where it was a moment ago.
 */
export function savedPlaying(room) {
  const { host, table } = keptNow(HOST_PREFIX + room) ?? {};
  return host && table ? { host, table } : null;
}

/** @param {string} room */
export const forgetPlaying = (room) => localStorage.removeItem(HOST_PREFIX + room);

/**
 * @param {string} room
 * @returns {string | null} The id of the table where this browser was a moment ago, its own or not.
 */
export const savedTable = (room) => keptNow(PREFIX + room)?.session.id ?? savedPlaying(room)?.table ?? null;
