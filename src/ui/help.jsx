// @ts-check
// A button, always in view, that shows the rules of the game, under what each card
// is worth. The rules are text files, one per language, in src/rules/, so that they can also be read in the repository.
import { useRef } from 'preact/hooks';
import { CloseButton } from './icons.jsx';
import { activeLocale, t } from './i18n.js';
import { parse } from './markdown.js';
import { Card as CardOf, RANKS } from '../game/rules.js';
import { Card } from './table.jsx';

/** @typedef {import('./markdown.js').Block} Block */
/** @typedef {import('./markdown.js').Span} Span */

/** @type {Record<string, string>} The text of each language's file, by its path here. */
const rules = import.meta.glob('../rules/*.md', { query: '?raw', import: 'default', eager: true });
const blocks = parse(rules[`../rules/${activeLocale}.md`]);

export function Help() {
  const dialog = useRef(/** @type {HTMLDialogElement | null} */ (null));

  const open = () => dialog.current?.showModal();
  const close = () => dialog.current?.close();
  // The dialog's content fills it, so a click on the dialog itself is on the backdrop.
  const closeOutside = (/** @type {MouseEvent} */ event) => event.target === dialog.current && close();

  return (
    <>
      <button class="help-button" aria-label={t('rules')} title={t('rules')} onClick={open}>
        ?
      </button>
      <dialog ref={dialog} class="help" aria-label={t('rules')} onClick={closeOutside}>
        <header>
          <h1>{t('rules')}</h1>
          <CloseButton onClick={close} />
        </header>
        <div class="help-content">
          <Ranks />
          {/* Their own title is above. */}
          {blocks.filter(({ tag }) => tag !== 'h1').map((block) => (
            <Text block={block} />
          ))}
        </div>
      </dialog>
    </>
  );
}

/** Every rank, from the strongest, over its points. */
function Ranks() {
  return (
    <figure class="ranks">
      <figcaption>{t('ranks')}</figcaption>
      <ol>
        {[...RANKS].map(([rank, points]) => (
          <li>
            <Card card={new CardOf(rank, '♠')} />
            {points}
          </li>
        ))}
      </ol>
    </figure>
  );
}

/** @param {{ block: Block }} props */
function Text({ block }) {
  const inline = (/** @type {Span[]} */ spans) => spans.map((s) => (s.bold ? <strong>{s.text}</strong> : s.text));
  if (block.tag === 'ul') {
    return (
      <ul>
        {block.items.map((item) => (
          <li>{inline(item)}</li>
        ))}
      </ul>
    );
  }
  return <block.tag>{inline(block.spans)}</block.tag>;
}
