// @ts-check
/**
 * @file What people at a table write to each other. Everyone there reads it, as with voice.
 * Nobody keeps it: whoever comes later, or reloads the page, does not have what was written before.
 */

/** @typedef {{ name: string, text: string }} Message name: of who wrote it, as the table has it. */

export const MAX_MESSAGE_LENGTH = 200;

/** How many of the latest messages a browser holds, however many others send. */
export const MAX_MESSAGES = 100;

/**
 * Reads what someone sent, which is not trusted.
 * @param {string} sent
 * @returns {string} It, in one line, and no longer than it could be written.
 * @throws {Error} If it says nothing.
 */
export function readText(sent) {
  const text = sent.replace(/\s+/g, ' ').trim().slice(0, MAX_MESSAGE_LENGTH);
  if (!text) throw new Error('not a message');
  return text;
}
