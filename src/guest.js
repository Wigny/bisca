// @ts-check
/**
 * @file Plays in a session that runs in the host's browser: shows what the host
 * sends, and sends back what this person does. The host is the one in the link or,
 * if they are not there, whoever took over the room; if nobody has, this person does.
 */
import { h } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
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

/** How long to look for a host before taking over the room. If one was only slow to find, their tables join. */
const FIND_HOST_S = 10;

/**
 * @param {object} props
 * @param {string} props.name
 * @param {string} props.room
 * @param {string} props.host The id of the host in the link.
 * @param {() => void} props.onInherit Takes over the room.
 * @param {() => void} props.onQuit
 */
export function Guest({ name, room, host, onInherit, onQuit }) {
  /** The host followed now, for the network's callbacks. */
  const following = useRef({ id: host, here: false, started: false });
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
        if (id !== following.current.id) return;
        following.current.here = true;
        setHostHere(true);
        setSentCard(null);
        setArrivals((n) => n + 1);
      },
      onLeave: (id) => {
        if (id !== following.current.id) return;
        following.current.here = false;
        setHostHere(false);
        setSentCard(null);
      },
      onMessage: (id, text) => {
        const { id: current, here, started } = following.current;
        // A game under way waits for its own host.
        if (id !== current && (here || started)) return;
        const received = parseState(text);
        if (id !== current) {
          // Only hosts send their table.
          if (!received.people || received.ended) return;
          setHostHere(true);
          setArrivals((n) => n + 1);
        }
        following.current = { id, here: true, started: received.started };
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
    connection.send(following.current.id, JSON.stringify(action));
    if (action.type === 'play') setSentCard(action.card);
  };

  useEffect(() => {
    if (arrivals > 0) act({ type: 'enter', name });
  }, [connection, arrivals]);

  const hostless = connection !== null && !hostHere && !failed && !state?.started;
  /** Seconds until this person takes over the room, while there is no host. */
  const [secondsLeft, setSecondsLeft] = useState(FIND_HOST_S);
  useEffect(() => {
    if (!hostless) return;
    setSecondsLeft(FIND_HOST_S);
    const timer = setInterval(() => setSecondsLeft((s) => s - 1), 1000);
    return () => clearInterval(timer);
  }, [hostless]);
  useEffect(() => {
    if (hostless && secondsLeft <= 0) onInherit();
  }, [hostless, secondsLeft]);

  if (state?.ended) return html`<${Notice} text=${t('hostQuit')} label=${t('continue')} onQuit=${onInherit} />`;
  if (!state || (!state.started && !hostHere)) {
    return html`
      <${Notice} text=${t(failed ? 'connectionFailed' : 'connecting')} onQuit=${onQuit}>
        ${hostless && html`<p class="countdown">${t('yoursIn', { seconds: Math.max(secondsLeft, 0) })}</p>`}
      <//>
    `;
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

/** @param {{ text: string, label?: string, onQuit: () => void, children?: unknown }} props label: of the button. */
function Notice({ text, label = t('quit'), onQuit, children }) {
  return html`
    <section class="setup">
      <p role="status">${text}</p>
      ${children}
      <button onClick=${onQuit}>${label}</button>
    </section>
  `;
}
