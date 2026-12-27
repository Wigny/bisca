// @ts-check
/** @file How long the computer waits before it plays, for people to follow. */
import { settled } from './ui.jsx';

/** How long a bot "thinks" once the table has settled, so its play can be followed. */
const BOT_THINK_MS = 350;

/** Longer than any animation. Browsers stop them in a hidden tab, where the bots must still play for the guests. */
const MAX_SETTLE_MS = 3500;

/**
 * @param {number} ms
 * @returns {Promise<void>}
 */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** @returns {Promise<void>} Until a bot may play, after the move just shown. */
export const botThinks = () => Promise.race([settled(), wait(MAX_SETTLE_MS)]).then(() => wait(BOT_THINK_MS));
