// @ts-check
// Reads the little Markdown the rules are written in: # and ## headings, "-" lists
// and **bold**, one block to a line.

/** @typedef {{ text: string, bold: boolean }} Span */
/** @typedef {{ tag: 'h1' | 'h2' | 'p', spans: Span[] } | { tag: 'ul', items: Span[][] }} Block */

/**
 * @param {string} text
 * @returns {Span[]}
 */
const spansOf = (text) =>
  text
    .split('**')
    .map((part, i) => ({ text: part, bold: i % 2 === 1 }))
    .filter((span) => span.text !== '');

/**
 * @param {string} markdown
 * @returns {Block[]}
 */
export function parse(markdown) {
  /** @type {Block[]} */
  const blocks = [];
  for (const line of markdown.split(/\r?\n/)) {
    const [, mark, text] = /** @type {RegExpMatchArray} */ (line.match(/^(# |## |- )?(.*)$/));
    if (text.trim() === '') continue;
    const spans = spansOf(text);
    const last = blocks.at(-1);
    if (mark !== '- ') blocks.push({ tag: mark === '# ' ? 'h1' : mark === '## ' ? 'h2' : 'p', spans });
    else if (last?.tag === 'ul') last.items.push(spans);
    else blocks.push({ tag: 'ul', items: [spans] });
  }
  return blocks;
}
