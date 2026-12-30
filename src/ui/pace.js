// @ts-check
/** @file How long the computer waits before it plays, for people to follow. */
import { useEffect } from 'preact/hooks';
import { SEE_MS, isStill, settled } from './flight.js';

/** @typedef {import('../game/rules.js').View} View */

/** How long a bot "thinks" once it may play, so its play can be followed. */
const BOT_THINK_MS = 350;

/** How long to wait for the table in a hidden tab: browsers stop animations there, where the bots must still play for the guests. */
const HIDDEN_SETTLE_MS = 3500;
/** The same in any other, which may be hidden meanwhile: longer than the shuffle and the deal together. */
const MAX_SETTLE_MS = 8000;

/**
 * @param {number} ms
 * @returns {Promise<void>}
 */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * @param {View | null} [view] As the bot's turn comes.
 * @returns {Promise<void>} Until a bot may play, after the move just shown.
 */
export async function botThinks(view) {
  const patience = performance.now() + (document.hidden ? HIDDEN_SETTLE_MS : MAX_SETTLE_MS);
  // With 4 players, its hand lifts only once there was time to see the card before: it is to be seen lifted.
  const think = view?.players === 4 && view.trick.length > 0 ? SEE_MS + BOT_THINK_MS : BOT_THINK_MS;
  do {
    await Promise.race([settled(), wait(patience - performance.now())]);
    await wait(think);
    // More may have started to move by then, as the deal does after the shuffle.
  } while (!isStill() && performance.now() < patience);
}

/**
 * Has a bot play, a while after its turn comes.
 * @param {boolean} isTurn
 * @param {() => void} move
 * @param {number} version Changes whenever the game does: the bot then waits again for the table to settle.
 * @param {View | null} view
 */
export function useBotTurn(isTurn, move, version, view) {
  useEffect(() => {
    if (!isTurn) return;
    let left = false;
    botThinks(view).then(() => {
      if (!left) move();
    });
    return () => {
      left = true;
    };
  }, [isTurn, version]);
}
