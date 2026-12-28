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
import { checkScore, dealsOf, isBot, isFair } from './deal.js';
import { useDeals } from './deals.js';
import { t } from './i18n.js';
import { Lobby } from './lobby.jsx';
import { connect } from './net.js';
import { useBotTurn } from './pace.js';
import { Play, pausedFor } from './play.jsx';
import { forgetDeals, saveDeals, savedDeals } from './saved.js';
import { HOST, playIn, seenIn } from './session.js';
import { Voice, useVoices } from './voice.jsx';

/** @typedef {import('./session.js').Action} Action */
/** @typedef {import('./session.js').Table} Table */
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
  const [table, setTable] = useState(/** @type {Table | null} */ (null));
  const deals = useDeals(connection, (all) => {
    if (all.length > 0) saveDeals(room, all);
  });
  /** The id of a deal whose score is wrong. */
  const [refused, setRefused] = useState(/** @type {string | null} */ (null));
  /** Ids of the people we are connected to. */
  const [reached, setReached] = useState(/** @type {readonly string[]} */ ([]));
  const [hostHere, setHostHere] = useState(false);
  /** How many times the host has come: each time, their lobby may not know of us. */
  const [arrivals, setArrivals] = useState(0);
  const [failed, setFailed] = useState(false);
  const [voices, onVoice] = useVoices();

  /**
   * Has our copy of the deal that the host tells of, if they do.
   * @param {string} me
   * @param {string} hostId
   * @param {Table} told
   */
  const follow = (me, hostId, { terms, seat }) => {
    const last = deals.deals.length > 0 ? deals.deals : (savedDeals(room, deals.changed) ?? []);
    if (!terms || seat === null) {
      forgetDeals(room);
      if (deals.deals.length > 0) deals.begin([]);
      return;
    }
    if (last[0]?.terms.id === terms.id) {
      if (last !== deals.deals) deals.begin(last);
      return;
    }
    const ids = terms.ids.map((id) => (id === HOST ? hostId : id));
    if (ids[seat] !== me || isBot(ids, seat)) throw new Error('not our seat');
    if (!isFair(ids)) throw new Error('someone would have the cards of an opponent');
    // Without a copy of the last deal, as after it was lost, there is nothing to check it with.
    if (checkScore({ ...terms, ids }, last[0]) !== 'wrong') return deals.begin(dealsOf({ ...terms, ids }, me, deals.changed));
    deals.begin([]);
    setRefused(terms.id);
  };

  useEffect(() => {
    const connecting = connect(room, {
      onJoin: (id) => {
        setReached((ids) => [...ids.filter((each) => each !== id), id]);
        deals.resend(id);
        // They may be here as a guest of another host: only their table tells.
        if (id === following.current.id) following.current.greeted = false;
      },
      onLeave: (id) => {
        setReached((ids) => ids.filter((each) => each !== id));
        if (id !== following.current.id) return;
        following.current.here = false;
        setHostHere(false);
      },
      onMessage: (id, text) => {
        const received = JSON.parse(text);
        if (received.type === 'parcels') return deals.receive(id, received);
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
        setTable(received);
        connecting.then((c) => follow(c.id, id, received));
      },
      onVoice,
      onFail: () => setFailed(true),
    });
    connecting.then(setConnection, () => setFailed(true));
    return () => void connecting.then((c) => c.close(), () => {});
  }, []);

  /** @param {Action} action */
  const act = (action) => {
    if (deals.deals.length > 0) playIn(deals.deals[0], action);
  };

  const bot = hostHere && table?.missing.length === 0 && table.apart.length === 0 ? botToMove(deals.deals) : undefined;
  useBotTurn(bot !== undefined, () => bot && moveIn(bot), deals.version);

  /** @param {Action} news */
  const tellHost = (news) => connection?.send(following.current.id, JSON.stringify(news));
  useEffect(() => {
    if (arrivals > 0) tellHost({ type: 'enter', name });
  }, [connection, arrivals]);
  useEffect(() => {
    if (arrivals > 0) tellHost({ type: 'reach', ids: [...reached] });
  }, [connection, arrivals, reached]);
  useEffect(() => {
    if (arrivals > 0 && refused !== null) tellHost({ type: 'refuse', deal: refused });
  }, [connection, arrivals, refused]);

  const hostless = connection !== null && !hostHere && !failed && !table?.started;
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

  if (table?.ended) return <Notice text={t('hostQuit')} label={t('continue')} onQuit={onInherit} />;
  if (!table || (!table.started && !hostHere)) {
    return (
      <Notice text={t(failed ? 'connectionFailed' : 'connecting')} onQuit={onQuit}>
        {hostless && <p class="countdown">{t('yoursIn', { seconds: Math.max(secondsLeft, 0) })}</p>}
      </Notice>
    );
  }
  const [deal] = deals.deals;
  // A bot is shown as one, whatever name the host gives it.
  const shown = deal && { ...table, ...seenIn(deals.deals), names: table.names.map((each, seat) => (isBot(deal.terms.ids, seat) ? null : each)) };
  const problem = shown && pausedFor(shown);
  const paused = !hostHere ? t('waitingHost') : (problem ?? null);
  // Only the host can deal, again or the next. If they come back before anyone else
  // is at the new table, whoever opened it returns to the game.
  const instead = hostHere ? null : { label: t('newTable'), onChoose: onInherit };
  return (
    <>
      <Voice connection={connection} voices={voices} />
      {!table.started ? (
        <Lobby people={table.people}>
          <p>{t('waitingStart')}</p>
        </Lobby>
      ) : table.seat === null ? (
        <Notice text={hostHere ? t('tableFull') : t('waitingHost')} onQuit={onQuit}>
          {instead && <button onClick={instead.onChoose}>{instead.label}</button>}
        </Notice>
      ) : !shown ? (
        <Notice text={refused !== null && refused === table.terms?.id ? t('wrongScore', { name }) : t('connecting')} onQuit={onQuit} />
      ) : (
        <Play state={shown} onAct={act} host={null} paused={paused} ways={instead ? [instead] : []} onQuit={onQuit} />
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
