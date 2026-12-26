// @ts-check
/** @file A started game, as one person sees it, whether they are the host or a guest. */
import { h } from 'preact';
import htm from 'htm';
import { t } from './i18n.js';
import { Table } from './ui.js';

/** @typedef {import('./session.js').Action} Action */
/** @typedef {import('./session.js').State} State */

const html = htm.bind(h);

/** @param {{ state: State, onAct: (action: Action) => void, onNext: () => void }} props */
export function Play({ state, onAct, onNext }) {
  const { view } = state;
  if (!view) return html`<${CutChoice} onChoose=${(/** @type {boolean} */ cut) => onAct({ type: 'cut', cut })} />`;
  const label = !view.match ? 'newGame' : view.match.winner === null ? 'nextDeal' : 'newMatch';
  return html`
    <${Table}
      key=${state.deal}
      view=${view}
      names=${state.names}
      onPlay=${(/** @type {import('./rules.js').CardData} */ card) => onAct({ type: 'play', card })}
      onExchange=${() => onAct({ type: 'exchange' })}
      next=${html`<button class="new-game" onClick=${onNext}>${t(label)}</button>`}
    />
  `;
}

/**
 * In Bisca Mineira, the player after the dealer cuts the deck, and the dealer
 * turns up the trump card; or knocks on it, and hearts are trumps, scoring more.
 * @param {{ onChoose: (cut: boolean) => void }} props
 */
function CutChoice({ onChoose }) {
  return html`
    <section class="setup">
      <h1>${t('cutOrKnock')}</h1>
      <p>${t('cutExplained')}</p>
      <button onClick=${() => onChoose(true)}>${t('cut')}</button>
      <button onClick=${() => onChoose(false)}>${t('knock')}</button>
    </section>
  `;
}
