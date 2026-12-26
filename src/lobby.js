// @ts-check
/** @file The table before a game starts: who sits where, how friends come in, and who plays with whom. */
import { h } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import htm from 'htm';
import { t } from './i18n.js';
import { MAX_PLAYERS } from './session.js';
import { flyIn, position } from './ui.js';

/** @typedef {import('./rules.js').Seat} Seat */
/** @typedef {import('./session.js').State} State */

const html = htm.bind(h);

/**
 * The table with people at it and no cards yet, laid out as in the game. There
 * are 2 seats or, from the third person on, 4. In Bisca Mineira, the host picks
 * their partner by clicking them, and they come to sit across.
 * @param {object} props
 * @param {State} props.state
 * @param {(seat: Seat) => void} [props.onPartner] For the host.
 * @param {unknown} [props.children] In the middle: what the host can do, or what a guest waits for.
 */
export function Lobby({ state, onPartner, children }) {
  const { names, people } = state;
  const table = useRef(/** @type {HTMLElement | null} */ (null));
  /** Where each person was, so that they are seen changing seats. */
  const places = useRef(/** @type {Map<string, DOMRect>} */ (new Map()));
  useLayoutEffect(() => {
    const now = new Map();
    for (const face of /** @type {NodeListOf<HTMLElement>} */ (table.current?.querySelectorAll('.face'))) {
      const name = face.dataset.name ?? '';
      now.set(name, face.getBoundingClientRect());
      flyIn(face, places.current.get(name));
    }
    places.current = now;
  }, [names.join('\n'), state.seat]);

  // Those without a seat see the table as the host does.
  const view = { seat: state.seat ?? /** @type {Seat} */ (0), players: names.length };
  const four = names.length === MAX_PLAYERS;
  const left = people.slice(MAX_PLAYERS);
  return html`
    <main ref=${table} class="table lobby">
      ${names.map((name, i) => {
        const seat = /** @type {Seat} */ (i);
        const place = position(seat, view);
        const partner = four && place === 'top';
        const choose = four && onPartner && seat % 2 === 1 ? () => onPartner(seat) : null;
        return html`
          <section key=${place} class="seat ${place}">
            <${Person} name=${name ?? (four ? t('computer') : null)} bot=${name === null} onChoose=${choose} />
            ${partner && html`<span class="partner">${t('partner')}</span>`}
          </section>
        `;
      })}
      <section class="center">
        <h1>Bisca</h1>
        ${children}
      </section>
      <p class="status">
        ${four && onPartner && t('choosePartner')}
        ${left.length > 0 && html`<small>${left.join(', ')} ${t('leftOut')}</small>`}
      </p>
    </main>
  `;
}

/**
 * Someone at the table, or an empty seat.
 * @param {{ name: string | null, bot: boolean, onChoose: (() => void) | null }} props onChoose: makes them the host's partner.
 */
function Person({ name, bot, onChoose }) {
  if (name === null) return html`<div class="person empty"><span class="seat-face"></span><span>${t('emptySeat')}</span></div>`;
  const face = html`
    <span class="seat-face face" data-name=${name}>
      ${bot ? html`<${Robot} />` : [...name][0].toUpperCase()}
      ${onChoose && html`<span class="swap" aria-hidden="true">⇄</span>`}
    </span>
    <span class="name">${name}</span>
  `;
  return onChoose
    ? html`<button class="person" title=${t('makePartner', { name })} onClick=${onChoose}>${face}</button>`
    : html`<div class="person">${face}</div>`;
}

const Robot = () => html`
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 3v4M2.5 13v3M21.5 13v3" />
    <rect x="5" y="7" width="14" height="12" rx="3" />
    <path d="M9.5 12v1M14.5 12v1M9.5 16h5" />
  </svg>
`;

/**
 * Offers a link through the browser's share dialog or, without one, copies it.
 * @param {string} url
 * @returns {Promise<boolean>} Whether it was copied.
 */
async function share(url) {
  try {
    if (navigator.share) {
      await navigator.share({ title: 'Bisca', url });
      return false;
    }
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return false;
  }
  return navigator.clipboard.writeText(url).then(() => true, () => false);
}

/** How long the button says that the link was copied. */
const COPIED_MS = 2000;

/**
 * Invites friends in one click, even the first, when there is no link yet.
 * @param {{ link: string | null, onOpen: () => void }} props onOpen: asks for a link.
 */
export function Invite({ link, onOpen }) {
  const [waiting, setWaiting] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!waiting || link === null) return;
    setWaiting(false);
    share(link).then(setCopied);
  }, [waiting, link]);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);

  const invite = () => {
    setWaiting(true);
    if (link === null) onOpen();
  };
  return html`<button class="secondary" disabled=${waiting} onClick=${invite}>${t(copied ? 'copied' : 'inviteFriends')}</button>`;
}
