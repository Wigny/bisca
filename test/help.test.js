import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { parse } from '../src/ui/markdown.js';

const rules = (locale) => parse(readFileSync(new URL(`../src/rules/${locale}.md`, import.meta.url), 'utf8'));

test('reads headings, lists, paragraphs and bold', () => {
  const plain = (text) => ({ text, bold: false });
  assert.deepEqual(parse('# Title\n\n## Part\n\n- **One:** 1\n- Two\n\nText\n'), [
    { tag: 'h1', spans: [plain('Title')] },
    { tag: 'h2', spans: [plain('Part')] },
    { tag: 'ul', items: [[{ text: 'One:', bold: true }, plain(' 1')], [plain('Two')]] },
    { tag: 'p', spans: [plain('Text')] },
  ]);
});

test('every language of the interface has the rules, saying the same', () => {
  // i18n.js reads the browser's language when loaded.
  globalThis.document = { documentElement: {} };
  return import('../src/ui/i18n.js').then(({ dictionaries }) => {
    const locales = Object.keys(dictionaries).sort();
    assert.deepEqual(readdirSync(new URL('../src/rules/', import.meta.url)).sort(), locales.map((l) => `${l}.md`));
    // The same blocks and items, with the same numbers in each.
    const numbers = (spans) => spans.flatMap((s) => s.text.match(/\d+/g) ?? []).sort();
    const shape = (locale) =>
      rules(locale).map((b) => (b.tag === 'ul' ? b.items.map(numbers) : [b.tag, numbers(b.spans)]));
    for (const locale of locales) assert.deepEqual(shape(locale), shape('en'), locale);
  });
});
