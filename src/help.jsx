// @ts-check
// A button, always in view, that shows the rules of the game, and leads to the guide
// for new players. The rules are text files,
// one per language, in rules/, so that they can also be read in the repository.
import { useRef, useState } from 'preact/hooks';
import { Guide } from './guide.jsx';
import { activeLocale, t } from './i18n.js';
import { parse } from './markdown.js';

/** @typedef {import('./markdown.js').Block} Block */
/** @typedef {import('./markdown.js').Span} Span */

/** @type {Record<string, string>} The text of each language's file, by its path here. */
const rules = import.meta.glob('./rules/*.md', { query: '?raw', import: 'default', eager: true });
const blocks = parse(rules[`./rules/${activeLocale}.md`]);

export function Help() {
  const dialog = useRef(/** @type {HTMLDialogElement | null} */ (null));

  const [learning, setLearning] = useState(false);

  const open = () => dialog.current?.showModal();
  const close = () => dialog.current?.close();
  const learn = () => {
    close();
    setLearning(true);
  };
  // The dialog's content fills it, so a click on the dialog itself is on the backdrop.
  const closeOutside = (/** @type {MouseEvent} */ event) => event.target === dialog.current && close();

  return (
    <>
      <button class="help-button" aria-label={t('rules')} title={t('rules')} onClick={open}>
        ?
      </button>
      <dialog ref={dialog} class="help" aria-label={t('rules')} onClick={closeOutside}>
        <div class="help-content">
          <button class="help-close" onClick={close}>
            {t('close')}
          </button>
          <button class="help-learn" onClick={learn}>
            {t('learn')}
          </button>
          {blocks.map((block) => (
            <Text block={block} />
          ))}
        </div>
      </dialog>
      {learning && <Guide onClose={() => setLearning(false)} />}
    </>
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
