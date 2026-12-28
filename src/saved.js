// @ts-check
/**
 * @file The online games that this browser hosts, kept for their addresses to
 * resume them. Each room has an entry of its own, as tabs can host several at once.
 * Guests also keep their copy of the last deal in a room, and their bot's.
 */
import { SharedDeal } from './deal.js';
import { Session } from './session.js';

const PREFIX = 'bisca:hosted:';

/** Before the room where it is. */
const DEAL_PREFIX = 'bisca:deal:';

/** Where the only game kept used to be, as { room, session }. */
const OLD_KEY = 'bisca:hosted';

/** How long to keep a game that nobody comes back to. */
const KEPT_MS = 30 * 24 * 60 * 60 * 1000;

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

/**
 * @param {string} room
 * @param {Session} session
 */
export const saveGame = (room, session) => keep(PREFIX + room, { session });

/**
 * @param {string} room
 * @returns {Session | null}
 */
export function savedGame(room) {
  const saved = kept(PREFIX + room);
  return saved && Session.fromJSON(saved.session);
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
  return saved && saved.deals.map((/** @type {import('./deal.js').SavedDeal} */ deal) => SharedDeal.fromJSON(deal, onChange));
}

/** @param {string} room */
export const forgetDeals = (room) => localStorage.removeItem(DEAL_PREFIX + room);

/** Forgets the games too old to resume. Call it once, before the others. */
export function tidyGames() {
  const old = kept(OLD_KEY);
  if (old) {
    keep(PREFIX + old.room, { session: old.session });
    localStorage.removeItem(OLD_KEY);
  }
  for (const key of Object.keys(localStorage)) {
    if (!key.startsWith(PREFIX) && !key.startsWith(DEAL_PREFIX)) continue;
    if (!(Date.now() - kept(key).at < KEPT_MS)) localStorage.removeItem(key);
  }
}
