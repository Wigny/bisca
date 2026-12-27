// @ts-check
/**
 * @file Plays at a table that the host's browser runs: it tells who is there, and when
 * a deal starts. The deal itself is between the browsers of all who play: this one has
 * its own copy, and sends to the others what this person does. The host is the one in
 * the link or, if they are not there, whoever took over the room; if nobody has, this
 * person does.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { botToMove, moveIn } from './bot.js';
import { isBot } from './deal.js';
import { useFollowedDeal } from './follow.js';
import { t } from './i18n.js';
import { Lobby } from './lobby.jsx';
import { connect } from './net.js';
import { useBotTurn } from './pace.js';
import { Play, pausedFor } from './play.jsx';
import { playIn, seenIn } from './session.js';
import { Voice, useVoices } from './voice.jsx';

/** @typedef {import('./session.js').Action} Action */
/** @typedef {import('./session.js').State} State */
/** @typedef {import('./net.js').Connection} Connection */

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
  const following = useRef({ id: host, here: false, started: false, greeted: false });
  const [connection, setConnection] = useState(/** @type {Connection | null} */ (null));
  const [state, setState] = useState(/** @type {State | null} */ (null));
  const followed = useFollowedDeal();
  const [hostHere, setHostHere] = useState(false);
  /** How many times the host has come: each time, their lobby may not know of us. */
  const [arrivals, setArrivals] = useState(0);
  const [failed, setFailed] = useState(false);
  const [voices, onVoice] = useVoices();

  useEffect(() => {
    const connecting = connect(room, {
      onJoin: (id) => {
        followed.resend(id);
        // They may be here as a guest of another host: only their table tells.
        if (id === following.current.id) following.current.greeted = false;
      },
      onLeave: (id) => {
        if (id !== following.current.id) return;
        following.current.here = false;
        setHostHere(false);
      },
      onMessage: (id, text) => {
        const received = JSON.parse(text);
        if (received.type === 'parcels') return followed.receive(id, received);
        const { id: current, here, started, greeted } = following.current;
        // A game under way waits for its own host.
        if (id !== current && (here || started)) return;
        // Only hosts send their table.
        if (!received.people) return;
        if (id !== current && received.ended) return;
        if (id !== current || !here || !greeted) {
          setHostHere(true);
          setArrivals((n) => n + 1);
        }
        following.current = { id, here: true, started: received.started, greeted: true };
        setFailed(false);
        setState(received);
        connecting.then((c) => followed.follow(c, id, received));
      },
      onVoice,
      onFail: () => setFailed(true),
    });
    connecting.then(setConnection, () => setFailed(true));
    return () => void connecting.then((c) => c.close(), () => {});
  }, []);

  /** @param {Action} action */
  const act = (action) => {
    if (followed.deals.length > 0) playIn(followed.deals[0], action);
  };

  const bot = hostHere && state?.missing.length === 0 ? botToMove(followed.deals) : undefined;
  useBotTurn(bot !== undefined, () => bot && moveIn(bot), followed.version);

  useEffect(() => {
    if (arrivals > 0) connection?.send(following.current.id, JSON.stringify({ type: 'enter', name }));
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

  if (state?.ended) return <Notice text={t('hostQuit')} label={t('continue')} onQuit={onInherit} />;
  if (!state || (!state.started && !hostHere)) {
    return (
      <Notice text={t(failed ? 'connectionFailed' : 'connecting')} onQuit={onQuit}>
        {hostless && <p class="countdown">{t('yoursIn', { seconds: Math.max(secondsLeft, 0) })}</p>}
      </Notice>
    );
  }
  // Whatever the host sends, only what our copy of the deal lets us see is shown.
  const [deal] = followed.deals;
  const shown = { ...state, ...(deal ? seenIn(deal) : { view: null, cutter: null }), spoiled: followed.deals.some((each) => each.spoiled) };
  // And a bot is shown as one, whatever name the host gives it.
  if (deal) shown.names = state.names.map((each, seat) => (isBot(deal.terms.ids, seat) ? null : each));
  const paused = hostHere ? pausedFor(shown) : t('waitingHost');
  // Only the host can start the next deal. If they come back before anyone else
  // is at the new table, whoever opened it returns to the game.
  const instead = hostHere ? null : { label: t('newTable'), onChoose: onInherit };
  return (
    <>
      <Voice connection={connection} voices={voices} />
      {!state.started ? (
        <Lobby people={state.people}>
          <p>{t('waitingStart')}</p>
        </Lobby>
      ) : state.seat === null ? (
        <Notice text={hostHere ? t('tableFull') : t('waitingHost')} onQuit={onQuit}>
          {instead && <button onClick={instead.onChoose}>{instead.label}</button>}
        </Notice>
      ) : (
        <Play state={shown} onAct={act} host={null} paused={paused} instead={instead} onQuit={onQuit} />
      )}
    </>
  );
}

/** @param {{ text: string, label?: string, onQuit: () => void, children?: unknown }} props label: of the button. */
function Notice({ text, label = t('quit'), onQuit, children }) {
  return (
    <section class="setup">
      <p role="status">{text}</p>
      {children}
      <button onClick={onQuit}>{label}</button>
    </section>
  );
}
