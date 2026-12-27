// @ts-check
/**
 * @file Keeps each room to one tab of the browser. Tabs share the id that the
 * network gives a person, so two of them in a room would be the same person
 * twice: two hosts with diverging games, or a host who is their own guest.
 */

/** Lets go of the room this tab has. */
let release = () => {};

/**
 * Waits for the other tab in the room to leave or close, if there is one, and
 * then keeps the room for this one, until it does.
 * @param {string} room
 * @returns {Promise<void>} Settles once the room is this tab's.
 */
export function claimRoom(room) {
  return new Promise((resolve) => {
    const held = () => {
      resolve();
      return new Promise((done) => {
        release = () => done(undefined);
      });
    };
    // Where locks are not available, play goes on without them.
    if (navigator.locks) navigator.locks.request(`bisca:room:${room}`, held).catch(() => resolve());
    else resolve();
  });
}

export const leaveRoom = () => release();
