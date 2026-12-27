// @ts-check
/**
 * @file Runs a session in this browser: the host plays in it, the bots are given
 * their turns and, in an online game, guests are kept up to date.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from './i18n.js';
import { Invite, Lobby, PartnerChoice } from './lobby.jsx';
import { connect } from './net.js';
import { botThinks } from './pace.js';
import { Play, pausedFor } from './play.jsx';
import { Post } from './post.js';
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
 * @param {(session: Session) => void} props.onChange
 * @param {(id: string) => void} props.onConnect Puts the room and the host's id in the address, making it the link for guests.
 * @param {(id: string) => void} props.onYield Joins the table of another host in the room instead.
 * @param {() => void} props.onQuit
 */
export function Host({ session, room, onInvite, onChange, onConnect, onYield, onQuit }) {
  const [version, setVersion] = useState(0);
  const [connection, setConnection] = useState(/** @type {Connection | null} */ (null));
  const [failed, setFailed] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [voices, onVoice] = useVoices();
  const post = useRef(/** @type {Post | null} */ (null));

  /** @param {() => void} change A change to the session, which happens in place. */
  const update = (change) => {
    change();
    setVersion((v) => v + 1);
  };

  useEffect(() => {
    if (room === null) return;
    const connecting = connect(room, {
      onJoin: (id) =>
        update(() => {
          session.join(id);
          post.current?.forget(id);
        }),
      onLeave: (id) => update(() => session.leave(id)),
      onMessage: (id, text) => {
        try {
          const message = JSON.parse(text);
          // Only hosts send their table.
          if (message.people) return meetHost(id, message);
          update(() => (message.type === 'parcels' ? post.current?.receive(id, message) : session.act(id, message)));
        } catch (error) {
          console.warn('Refused an action from a guest:', error);
        }
      },
      onVoice,
      onFail: () => {},
    });
    /**
     * @param {string} id
     * @param {import('./session.js').State} table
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
    for (const id of session.connected) connection?.send(id, JSON.stringify(session.stateFor(id)));
  };

  useEffect(() => {
    session.onChange = () => setVersion((v) => v + 1);
    return () => {
      session.onChange = () => {};
    };
  }, []);

  useEffect(() => {
    // Before anything is sent: what the others have must not be lost here.
    onChange(session);
    tellGuests();
    const { shared } = session;
    if (!connection || !shared) post.current = null;
    else if (post.current?.deal !== shared) {
      post.current = new Post(shared, connection.send);
      post.current.greet();
    }
    post.current?.tell();
  }, [version, connection]);

  useEffect(() => {
    if (!session.botTurn) return;
    let left = false;
    botThinks().then(() => {
      if (!left) update(() => session.moveBot());
    });
    return () => {
      left = true;
    };
  }, [version]);

  const state = session.stateFor(HOST);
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
  const cancel = { label: t(state.spoiled ? 'backToLobby' : 'cancelGame'), onChoose: controls.onLobby };
  const quit = () => {
    session.ended = true;
    tellGuests();
    onQuit();
  };
  return (
    <>
      <Voice connection={connection} voices={voices} />
      {state.started ? (
        <Play state={state} onAct={act} host={controls} paused={pausedFor(state)} instead={cancel} onQuit={quit} />
      ) : (
        lobby()
      )}
    </>
  );
}
