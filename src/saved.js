// @ts-check
/**
 * @file The online games that this browser hosts, kept for their addresses to
 * resume them. Each room has an entry of its own, as tabs can host several at once.
 */
import { Session } from './session.js';

const PREFIX = 'bisca:hosted:';

/** Where the only game kept used to be, as { room, session }. */
const OLD_KEY = 'bisca:hosted';

/** How long to keep a game that nobody comes back to. */
const KEPT_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * @param {string} room
 * @param {Session} session
 */
export function saveGame(room, session) {
  localStorage.setItem(PREFIX + room, JSON.stringify({ session, at: Date.now() }));
}

/**
 * @param {string} room
 * @returns {Session | null}
 */
export function savedGame(room) {
  const saved = localStorage.getItem(PREFIX + room);
  return saved === null ? null : Session.fromJSON(JSON.parse(saved).session);
}

/** @param {string} room */
export function forgetGame(room) {
  localStorage.removeItem(PREFIX + room);
}

/** Forgets the games too old to resume. Call it once, before the others. */
export function tidyGames() {
  const old = localStorage.getItem(OLD_KEY);
  if (old) {
    const { room, session } = JSON.parse(old);
    localStorage.setItem(PREFIX + room, JSON.stringify({ session, at: Date.now() }));
    localStorage.removeItem(OLD_KEY);
  }
  for (const key of Object.keys(localStorage)) {
    if (!key.startsWith(PREFIX)) continue;
    const { at } = JSON.parse(localStorage.getItem(key) ?? '{}');
    if (!(Date.now() - at < KEPT_MS)) localStorage.removeItem(key);
  }
}
