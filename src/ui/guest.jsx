// @ts-check
/**
 * @file Plays at a table that the host's browser runs, through a GuestSession: shows it,
 * and connects it to the others in the room. If nobody hosts it, this person can.
 */
import { useEffect, useState } from 'preact/hooks';
import { isBot } from '../online/deal.js';
import { GuestSession } from '../online/guest.js';
import { Chat } from './chat.jsx';
import { t } from './i18n.js';
import { Lobby } from './lobby.jsx';
import { connect } from '../online/net.js';
import { askToNotify, notifyEnd, notifyStart } from './notify.js';
import { useBotTurn } from './pace.js';
import { Play, QuitButton, pausedFor } from './play.jsx';
import { Toolbar } from './toolbar.jsx';
import { forgetDeals, saveDeals, savedDeals } from '../online/saved.js';
import { seenIn } from '../online/session.js';
import { Voice, useVoices } from './voice.jsx';

/** @typedef {import('../online/net.js').Connection} Connection */

/** How long to look for a host before offering to take over the room. If one was only slow to find, their tables join. */
const FIND_HOST_MS = 5000;

/**
 * @param {object} props
 * @param {string} props.name
 * @param {string} props.room
 * @param {string} props.host The id of the host in the link.
 * @param {import('./chat.jsx').ChatState} props.chat
 * @param {() => void} props.onInherit Takes over the room.
 * @param {(name: string) => void} props.onRename Keeps the person's new name for their next tables.
 * @param {() => void} props.onQuit
 */
export function Guest({ name, room, host, chat, onInherit, onRename, onQuit }) {
  const [session] = useState(
    () =>
      new GuestSession(name, host, {
        save: (deals) => saveDeals(room, deals),
        load: (onChange) => savedDeals(room, onChange),
        forget: () => forgetDeals(room),
      }),
  );
  const [version, setVersion] = useState(0);
  const [connection, setConnection] = useState(/** @type {Connection | null} */ (null));
  const [voices, onVoice] = useVoices();

  useEffect(() => {
    session.onChange = () => setVersion((v) => v + 1);
    session.onStart = ({ deal }) => notifyStart(deal);
    session.onEnd = ({ deal }) => notifyEnd(deal);
    const connecting = connect(room, {
      onJoin: (id) => session.join(id),
      onLeave: (id) => session.leave(id),
      onMessage: (id, text) => {
        try {
          session.receive(id, text);
        } catch (error) {
          console.warn('Refused what came from the network:', error);
        }
      },
      onSaid: chat.onSaid,
      onVoice,
      onFail: () => session.fail(),
    });
    connecting.then(
      (c) => {
        setConnection(c);
        session.setConnection(c);
      },
      () => session.fail(),
    );
    return () => {
      session.close();
      connecting.then((c) => c.close(), () => {});
    };
  }, []);

  useBotTurn(session.botDeal !== undefined, () => session.moveBot(), version, session.botDeal?.view ?? null);

  const { table, hostHere, failed, refused, deals } = session;
  const hostless = connection !== null && !hostHere && !failed && !table?.started;
  /** Whether we looked for a host long enough. */
  const [hostMissing, setHostMissing] = useState(false);
  useEffect(() => {
    if (!hostless) return;
    const timer = setTimeout(() => setHostMissing(true), FIND_HOST_MS);
    return () => {
      clearTimeout(timer);
      setHostMissing(false);
    };
  }, [hostless]);

  /** Whether they are in the lobby, or without a seat in the game being played. */
  const waiting = table !== null && hostHere && !table.ended && (!table.started || table.seat === null);
  useEffect(() => {
    if (waiting) askToNotify();
  }, [waiting]);

  const deal = deals.at(0);
  // A bot is shown as one, whatever name the host gives it.
  const shown = table && deal && { ...table, ...seenIn(deals), names: table.names.map((each, seat) => (isBot(deal.terms.ids, seat) ? null : each)) };
  const playing = table?.started && !table.ended && table.seat !== null ? shown : undefined;

  const screen = () => {
    if (table?.ended) return <Notice text={t('hostQuit')} label={t('continue')} onQuit={onInherit} />;
    if (!table || (!table.started && !hostHere)) {
      return (
        <Notice text={t(failed ? 'connectionFailed' : hostMissing ? 'hostMissing' : 'connecting')} onQuit={onQuit}>
          {hostMissing && <button onClick={onInherit}>{t('newTable')}</button>}
        </Notice>
      );
    }
    if (!table.started) {
      return (
        <Lobby
          people={table.people}
          you={table.you}
          onRename={(changed) => {
            onRename(changed);
            session.rename(changed);
          }}
        >
          <p>{t('waitingStart')}</p>
        </Lobby>
      );
    }
    // Only the host can deal, again or the next. If they come back before anyone else
    // is at the new table, whoever opened it returns to the game.
    const instead = hostHere ? null : { label: t('newTable'), onChoose: onInherit };
    if (table.seat === null) {
      return (
        <Notice text={hostHere ? t('tableFull') : t('waitingHost')} onQuit={onQuit}>
          {instead && <button onClick={instead.onChoose}>{instead.label}</button>}
        </Notice>
      );
    }
    if (!playing) {
      return <Notice text={refused !== null && refused === table.terms?.id ? t('wrongScore', { name }) : t('connecting')} onQuit={onQuit} />;
    }
    const paused = hostHere ? pausedFor(playing) : t('waitingHost');
    return <Play state={playing} onAct={(action) => session.act(action)} host={null} paused={paused} ways={instead ? [instead] : []} />;
  };
  // The microphone and the chat stay through every screen: whom they reach does not depend on there being a host.
  return (
    <>
      <Toolbar>
        {playing && <QuitButton text={t('quitGuest')} onQuit={onQuit} />}
        <Voice connection={connection} voices={voices} />
        {connection && <Chat connection={connection} chat={chat} alone={session.reached.size === 0} />}
      </Toolbar>
      {screen()}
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
