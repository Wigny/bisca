// @ts-check
/**
 * @file What people in a room write to each other. Everyone there reads it, as with voice.
 * Nobody keeps it: whoever comes later, or reloads the page, does not have what was written before.
 */
import { MAX_NAME_LENGTH } from './session.js';

/** @typedef {{ name: string, text: string }} Message name: of who wrote it, as they gave it. */

export const MAX_MESSAGE_LENGTH = 200;

/** How many of the latest messages a browser holds, however many others send. */
export const MAX_MESSAGES = 100;

/**
 * @param {unknown} value
 * @param {number} length
 */
const line = (value, length) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, length) : '');

/**
 * Reads what someone sent, which is not trusted.
 * @param {string} sent A Message, in JSON.
 * @returns {Message}
 * @throws {Error} If it is not a message, or says nothing.
 */
export function readMessage(sent) {
  const { name, text } = JSON.parse(sent);
  const message = { name: line(name, MAX_NAME_LENGTH), text: line(text, MAX_MESSAGE_LENGTH) };
  if (!message.name || !message.text) throw new Error('not a message');
  return message;
}
