// @ts-check
/**
 * @file Runs a session in this browser: the host plays in it, the bots are given
 * their turns and, in an online game, guests are kept up to date.
 */
import { useEffect, useState } from 'preact/hooks';
import { useDeals } from './deals.js';
import { t } from './i18n.js';
import { Invite, Lobby, PartnerChoice } from './lobby.jsx';
import { connect } from './net.js';
import { useBotTurn } from './pace.js';
import { Play, pausedFor } from './play.jsx';
import { HOST } from './session.js';
import { Voice, useVoices } from './voice.jsx';

/** @typedef {import('./session.js').Action} Action */
/** @typedef {import('./session.js').Session} Session */
/** @typedef {import('./net.js').Connection} Connection */

/**
 * @param {object} props
 * @param {Session} props.session
 * @param {string | null} props.room Where guests join; null until the host invites them.
 * @param {() => void} props.onInvite Opens a room.
 * @param {(session: Session) => boolean} props.onChange Saves it, if there is room.
 * @param {(id: string) => void} props.onConnect Puts the room and the host's id in the address, making it the link for guests.
 * @param {(id: string) => void} props.onYield Joins the table of another host in the room instead.
 * @param {() => void} props.onQuit
 */
export function Host({ session, room, onInvite, onChange, onConnect, onYield, onQuit }) {
  const [connection, setConnection] = useState(/** @type {Connection | null} */ (null));
  const [failed, setFailed] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [voices, onVoice] = useVoices();

  // The table goes first: it tells the guests of the deal.
  const deals = useDeals(connection, () => {
    const saved = onChange(session);
    tellGuests();
    return saved;
  });

  /** @param {() => void} change A change to the session, which happens in place. */
  const update = (change) => {
    change();
    if (session.deals[0] === deals.deals[0]) deals.changed();
    else deals.begin(session.deals);
  };

  useEffect(() => {
    if (room === null) return;
    const connecting = connect(room, {
      onJoin: (id) => {
        session.join(id);
        deals.resend(id);
      },
      onLeave: (id) => update(() => session.leave(id)),
      onMessage: (id, text) => {
        try {
          const message = JSON.parse(text);
          // Only hosts send their table.
          if (message.people) return meetHost(id, message);
          if (message.type === 'parcels') return deals.receive(id, message);
          update(() => session.act(id, message));
        } catch (error) {
          console.warn('Refused an action from a guest:', error);
        }
      },
      onVoice,
      onFail: () => {},
    });
    /**
     * @param {string} id
     * @param {import('./session.js').Table} table
     */
    const meetHost = async (id, table) => {
      const { id: own } = await connecting;
      if (session.yieldsTo(table, id < own)) onYield(id);
    };
    connecting.then(
      (c) => {
        onConnect(c.id);
        setConnection(c);
      },
      () => setFailed(true),
    );
    return () => void connecting.then((c) => c.close(), () => {});
  }, [room]);

  const tellGuests = () => {
    for (const id of session.connected) connection?.send(id, JSON.stringify(session.tableFor(id)));
  };

  useEffect(() => {
    session.onChange = deals.changed;
    deals.begin(session.deals);
  }, []);

  useBotTurn(session.botTurn, () => update(() => session.moveBot()), deals.version);

  const state = { ...session.tableFor(HOST), ...session.seen };
  /** @param {Action} action */
  const act = (action) => update(() => session.act(HOST, action));
  const lobby = () => {
    const [, ...friends] = session.players;
    const start = (/** @type {string | null} */ partner) => update(() => session.start(partner));
    if (choosing && friends.length > 1) {
      return <PartnerChoice friends={friends} onChoose={start} onBack={() => setChoosing(false)} />;
    }
    return (
      <Lobby
        people={state.people}
        invite={!failed && <Invite link={connection && location.href} onOpen={() => room === null && onInvite()} />}
        onStart={friends.length === 0 ? () => start(null) : undefined}
      >
        <button onClick={() => (friends.length > 1 ? setChoosing(true) : start(null))}>{t('start')}</button>
        {failed && <p role="alert">{t('connectionFailed')}</p>}
      </Lobby>
    );
  };
  const controls = {
    onNext: () => update(() => session.next()),
    onLobby: () => {
      setChoosing(false);
      update(() => session.backToLobby());
    },
  };
  const toLobby = { label: t(session.spoiled ? 'backToLobby' : 'cancelGame'), onChoose: controls.onLobby };
  // Refused for its score, it would be again.
  const canDealAgain = session.spoiled && !session.paused && state.refusedBy === null;
  const ways = canDealAgain ? [{ label: t('dealAgain'), onChoose: () => update(() => session.dealAgain()) }, toLobby] : [toLobby];
  const quit = () => {
    session.ended = true;
    tellGuests();
    onQuit();
  };
  return (
    <>
      <Voice connection={connection} voices={voices} />
      {state.started ? (
        <Play state={state} onAct={act} host={controls} paused={pausedFor(state)} ways={ways} saved={deals.saved} onQuit={quit} />
      ) : (
        lobby()
      )}
    </>
  );
}
