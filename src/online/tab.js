// @ts-check
/**
 * @file Keeps the table to one tab of the browser. Tabs share the id that the
 * network gives a person, so two of them there would be the same person twice.
 */

/**
 * Waits for the other tab at the table to leave or close, if there is one, and
 * then keeps it for this one.
 * @param {string} room
 * @param {() => void} onClaimed Called once the table is this tab's.
 * @returns {() => void} Leaves it to other tabs, or stops waiting.
 */
export function claimRoom(room, onClaimed) {
  const waiting = new AbortController();
  let release = () => waiting.abort();
  const held = () => {
    onClaimed();
    return new Promise((done) => {
      release = () => done(undefined);
    });
  };
  // Where locks are not available, play goes on without them.
  if (navigator.locks) navigator.locks.request(`bisca:room:${room}`, { signal: waiting.signal }, held).catch(() => waiting.signal.aborted || onClaimed());
  else onClaimed();
  return () => release();
}
