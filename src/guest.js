// @ts-check
/** @file Plays in a session that runs in the host's browser: shows what the host sends, and sends back what this person does. */
import { h } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import htm from 'htm';
import { t } from './i18n.js';
import { Lobby } from './lobby.js';
import { connect } from './net.js';
import { Play, pausedFor } from './play.js';
import { parseState, playAhead } from './session.js';
import { Voice, useVoices } from './voice.js';

/** @typedef {import('./rules.js').CardData} CardData */
/** @typedef {import('./session.js').Action} Action */
/** @typedef {import('./session.js').State} State */
/** @typedef {import('./net.js').Connection} Connection */

const html = htm.bind(h);

/** @param {{ name: string, room: string, host: string, onQuit: () => void }} props host: their id. */
export function Guest({ name, room, host, onQuit }) {
  const [connection, setConnection] = useState(/** @type {Connection | null} */ (null));
  const [state, setState] = useState(/** @type {State | null} */ (null));
  /** A card played that the host has not confirmed yet, shown as played meanwhile. */
  const [sentCard, setSentCard] = useState(/** @type {CardData | null} */ (null));
  const [hostHere, setHostHere] = useState(false);
  /** How many times the host has come: each time, their lobby may not know of us. */
  const [arrivals, setArrivals] = useState(0);
  const [failed, setFailed] = useState(false);
  const [voices, onVoice] = useVoices();

  useEffect(() => {
    const connecting = connect(room, {
      onJoin: (id) => {
        if (id !== host) return;
        setHostHere(true);
        setSentCard(null);
        setArrivals((n) => n + 1);
      },
      onLeave: (id) => {
        if (id !== host) return;
        setHostHere(false);
        setSentCard(null);
      },
      onMessage: (id, text) => {
        if (id !== host) return;
        const received = parseState(text);
        setState(received);
        setSentCard((card) => (card && playAhead(received, card) ? card : null));
      },
      onVoice,
      onFail: () => setFailed(true),
    });
    connecting.then(setConnection, () => setFailed(true));
    return () => void connecting.then((c) => c.close(), () => {});
  }, []);

  /** @param {Action} action */
  const act = (action) => {
    if (!connection) return;
    connection.send(host, JSON.stringify(action));
    if (action.type === 'play') setSentCard(action.card);
  };

  useEffect(() => {
    if (arrivals > 0) act({ type: 'enter', name });
  }, [connection, arrivals]);

  if (state?.ended) return html`<${Notice} text=${t('hostQuit')} label=${t('continue')} onQuit=${onQuit} />`;
  if (!state || (!state.started && !hostHere)) {
    return html`<${Notice} text=${t(failed ? 'connectionFailed' : 'connecting')} onQuit=${onQuit} />`;
  }
  const paused = hostHere ? pausedFor(state) : t('waitingHost');
  const shown = (sentCard && playAhead(state, sentCard)) ?? state;
  return html`
    <${Voice} connection=${connection} voices=${voices} />
    ${!state.started
      ? html`<${Lobby} people=${state.people}><p>${t('waitingStart')}</p><//>`
      : state.seat === null
        ? html`<${Notice} text=${t('tableFull')} onQuit=${onQuit} />`
        : html`<${Play} state=${shown} onAct=${act} host=${null} paused=${paused} onQuit=${onQuit} />`}
  `;
}

/** @param {{ text: string, label?: string, onQuit: () => void }} props label: of the button. */
function Notice({ text, label = t('quit'), onQuit }) {
  return html`
    <section class="setup">
      <p role="status">${text}</p>
      <button onClick=${onQuit}>${label}</button>
    </section>
  `;
}
