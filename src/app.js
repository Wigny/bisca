// @ts-check
/** @file The page: choosing a game, then playing it. */
import { h, render } from 'preact';
import { useState } from 'preact/hooks';
import htm from 'htm';
import { Help } from './help.js';
import { Host } from './host.js';
import { t } from './i18n.js';
import { MATCH_TARGET } from './mineira.js';
import { HOST, Session } from './session.js';

const html = htm.bind(h);

function App() {
  const [session, setSession] = useState(/** @type {Session | null} */ (null));
  if (session) return html`<${Host} session=${session} />`;
  return html`<${Setup} onStart=${(/** @type {2 | 4} */ players) => setSession(againstBots(players))} />`;
}

/**
 * @param {2 | 4} players
 * @returns {Session} A started game, with bots in every other seat.
 */
function againstBots(players) {
  const session = new Session(players);
  session.sit(HOST, 0, HOST);
  session.start();
  return session;
}

/** @param {{ onStart: (players: 2 | 4) => void }} props */
function Setup({ onStart }) {
  return html`
    <section class="setup">
      <h1>Bisca</h1>
      <button onClick=${() => onStart(2)}>${t('players2')}</button>
      <button onClick=${() => onStart(4)}>${t('mineira', { target: MATCH_TARGET })}</button>
    </section>
  `;
}

render(html`<${App} /><${Help} />`, /** @type {HTMLElement} */ (document.getElementById('app')));
