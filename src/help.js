// @ts-check
// A button, always in view, that shows the rules of the game. They are text files,
// one per language, in rules/, so that they can also be read in the repository.
import { h } from 'preact';
import { useRef, useState } from 'preact/hooks';
import htm from 'htm';
import { activeLocale, t } from './i18n.js';
import { parse } from './markdown.js';

/** @typedef {import('./markdown.js').Block} Block */
/** @typedef {import('./markdown.js').Span} Span */

const html = htm.bind(h);

/** @type {Record<string, string>} The address of each language's file, by its path here. */
const addresses = import.meta.glob('./rules/*.md', { query: '?url&no-inline', import: 'default', eager: true });

export function Help() {
  const dialog = useRef(/** @type {HTMLDialogElement | null} */ (null));
  const [blocks, setBlocks] = useState(/** @type {Block[] | null} */ (null));
  const [failed, setFailed] = useState(false);

  const open = async () => {
    dialog.current?.showModal();
    if (blocks) return;
    setFailed(false);
    try {
      const response = await fetch(addresses[`./rules/${activeLocale}.md`]);
      if (!response.ok) throw new Error(`status ${response.status}`);
      setBlocks(parse(await response.text()));
    } catch {
      // Opening it again tries again.
      setFailed(true);
    }
  };
  const close = () => dialog.current?.close();
  // The dialog's content fills it, so a click on the dialog itself is on the backdrop.
  const closeOutside = (/** @type {MouseEvent} */ event) => event.target === dialog.current && close();

  return html`
    <button class="help-button" aria-label=${t('rules')} title=${t('rules')} onClick=${open}>?</button>
    <dialog ref=${dialog} class="help" aria-label=${t('rules')} onClick=${closeOutside}>
      <div class="help-content">
        <button class="help-close" onClick=${close}>${t('close')}</button>
        ${blocks ? blocks.map((block) => html`<${Text} block=${block} />`) : failed && html`<p>${t('rulesFailed')}</p>`}
      </div>
    </dialog>
  `;
}

/** @param {{ block: Block }} props */
function Text({ block }) {
  const inline = (/** @type {Span[]} */ spans) => spans.map((s) => (s.bold ? html`<strong>${s.text}</strong>` : s.text));
  if (block.tag === 'ul') return html`<ul>${block.items.map((item) => html`<li>${inline(item)}</li>`)}</ul>`;
  return html`<${block.tag}>${inline(block.spans)}<//>`;
}
