// @ts-check
/**
 * @file Runs a session in this browser: the host plays in it, the bots are given
 * their turns and, in an online game, guests are kept up to date.
 */
import { h } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import htm from 'htm';
import { t } from './i18n.js';
import { Invite, Lobby, PartnerChoice } from './lobby.js';
import { connect } from './net.js';
import { Play, pausedFor } from './play.js';
import { HOST } from './session.js';
import { settled } from './ui.js';
import { Voice, useVoices } from './voice.js';

/** @typedef {import('./session.js').Action} Action */
/** @typedef {import('./session.js').Session} Session */
/** @typedef {import('./net.js').Connection} Connection */

const html = htm.bind(h);

/** How long a bot "thinks" once the table has settled, so its play can be followed. */
const BOT_THINK_MS = 350;

/** Longer than any animation. Browsers stop them in a hidden tab, where the bots must still play for the guests. */
const MAX_SETTLE_MS = 2500;

/**
 * @param {number} ms
 * @returns {Promise<void>}
 */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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

  /** @param {() => void} change A change to the session, which happens in place. */
  const update = (change) => {
    change();
    setVersion((v) => v + 1);
  };

  useEffect(() => {
    if (room === null) return;
    const connecting = connect(room, {
      onJoin: (id) => update(() => session.join(id)),
      onLeave: (id) => update(() => session.leave(id)),
      onMessage: (id, text) => {
        try {
          const message = JSON.parse(text);
          // Only hosts send their table.
          if (message.people) return meetHost(id, message);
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
    for (const id of session.present) {
      if (id !== HOST) connection?.send(id, JSON.stringify(session.stateFor(id)));
    }
  };

  useEffect(() => {
    onChange(session);
    tellGuests();
  }, [version, connection]);

  useEffect(() => {
    if (!session.botTurn) return;
    let left = false;
    Promise.race([settled(), wait(MAX_SETTLE_MS)])
      .then(() => wait(BOT_THINK_MS))
      .then(() => {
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
      return html`<${PartnerChoice} friends=${friends} onChoose=${start} onBack=${() => setChoosing(false)} />`;
    }
    return html`
      <${Lobby} people=${state.people}>
        ${session.heir && friends.length === 0 && html`<p role="status">${t('inherited')}</p>`}
        <button onClick=${() => (friends.length > 1 ? setChoosing(true) : start(null))}>${t('start')}</button>
        ${failed
          ? html`<p role="alert">${t('connectionFailed')}</p>`
          : html`<${Invite} link=${connection && location.href} onOpen=${() => room === null && onInvite()} />`}
      <//>
    `;
  };
  const controls = {
    onNext: () => update(() => session.next()),
    onLobby: () => {
      setChoosing(false);
      update(() => session.backToLobby());
    },
  };
  const quit = () => {
    session.ended = true;
    tellGuests();
    onQuit();
  };
  return html`
    <${Voice} connection=${connection} voices=${voices} />
    ${state.started
      ? html`<${Play} state=${state} onAct=${act} host=${controls} paused=${pausedFor(state)} onQuit=${quit} />`
      : lobby()}
  `;
}
