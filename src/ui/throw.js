// @ts-check
// How a played card lands on the table: never quite the same way twice.

/** @typedef {import('../game/rules.js').CardData} CardData */

/** The tilt of most throws, either way, and of a careless one, in degrees. */
const TILT = 7;
const CARELESS_TILT = 11;
/** One throw in this many is careless. */
const CARELESS = 8;
/** How far off its place a card lands, in card widths. More would cover the corners of others. */
const SHIFT = 0.04;

/**
 * How a card lies where it was thrown. It is worked out from the card and the
 * trick, not drawn at random, so that it stays put when shown again, and everyone
 * at the table sees the same.
 * @param {CardData} card
 * @param {number} trick Its number in the deal.
 * @returns {{ tilt: number, out: number, across: number }} The tilt in degrees; and how
 *   far off, in card widths, toward whoever threw it and to their right.
 */
export function thrown(card, trick) {
  const next = numbers(`${card.rank}${card.suit}${trick}`);
  const side = next() < 0.5 ? -1 : 1;
  const tilt = next() < 1 / CARELESS ? TILT + next() * (CARELESS_TILT - TILT) : next() * TILT;
  return { tilt: side * tilt, out: (next() * 2 - 1) * SHIFT, across: (next() * 2 - 1) * SHIFT };
}

/**
 * Numbers from 0 to 1 that look random, but are always the same for the same text.
 * @param {string} text
 */
function numbers(text) {
  let state = 0;
  for (const char of text) state = Math.imul(state ^ (char.codePointAt(0) ?? 0), 0x9e3779b1);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}
