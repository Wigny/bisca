// @ts-check
/**
 * @file Keeps what is sent to each person in order. A network may take longer with what is
 * large, as it asks them first whether to send it, and what is sent after would overtake it.
 */

/**
 * @param {(to: string, text: string) => Promise<unknown>} send Settles once it is sent, or lost.
 * @returns {{ send: (to: string, text: string) => void, forget: (to: string) => void }}
 *   forget: no longer waits for what was being sent to them, as when they leave.
 */
export function inOrder(send) {
  /** @type {Map<string, Promise<unknown>>} The last thing sent to each. */
  const last = new Map();
  return {
    send: (to, text) => {
      const before = last.get(to) ?? Promise.resolve();
      last.set(
        to,
        before.then(() => send(to, text)).catch(() => {}),
      );
    },
    forget: (to) => void last.delete(to),
  };
}
