// @ts-check
/**
 * @file The page: a table of one's own or, through a link, someone else's. Once
 * friends are invited, the address has the room and the host's id, and is the link
 * for them. If the host is gone, whoever opens it takes over the room. The host's browser also keeps the game, so that opening the same
 * address resumes it.
 */
import { render } from 'preact';
import { useState } from 'preact/hooks';
import { Guest } from './guest.jsx';
import { Help } from './help.jsx';
import { Host } from './host.jsx';
import { NameForm, currentName, lastName } from './name.jsx';
import { Session } from './session.js';

/**
 * @typedef {{ name: 'host', session: Session, room: string | null }
 *   | { name: 'guest', room: string, host: string }} Screen
 */

/** Where the browser keeps the last online game it hosted, as { room, session }. */
const HOSTED_KEY = 'bisca:hosted';

/** The room and the host's id in the address of the page, if any. */
const invitation = () => location.hash.slice(1).split('.');

/** @returns {Screen | null} The game that the address resumes, if this browser hosts it. */
function resumed() {
  const [room] = invitation();
  const hosted = JSON.parse(localStorage.getItem(HOSTED_KEY) ?? 'null');
  if (!hosted || hosted.room !== room) return null;
  return { name: 'host', session: Session.fromJSON(hosted.session), room };
}

/**
 * @param {string} name
 * @returns {Screen} A new table, with this person at it.
 */
const ownTable = (name) => ({ name: 'host', session: new Session(name), room: null });

/**
 * @param {string} name
 * @returns {Screen} The table that the address invites to, or a new one.
 */
function fromAddress(name) {
  const [room, host] = invitation();
  return room && host ? { name: 'guest', room, host } : ownTable(name);
}

/** Asks for the person's name before anything else, except to resume a game. */
function App() {
  const [name, setName] = useState(() => currentName() ?? (resumed() && lastName()));
  if (name === null) return <NameForm onDone={setName} />;
  return <AtTable name={name} />;
}

/** @param {{ name: string }} props */
function AtTable({ name }) {
  const [screen, setScreen] = useState(() => resumed() ?? fromAddress(name));

  const quit = () => {
    if (screen.name === 'host') localStorage.removeItem(HOSTED_KEY);
    history.replaceState(null, '', location.pathname);
    setScreen(ownTable(name));
  };

  const inherit = () => setScreen({ name: 'host', session: new Session(name, true), room: screen.room });
  /** @param {string} host The id of another host in the same room. */
  const yieldTo = (host) => {
    const room = /** @type {string} */ (screen.room);
    if (resumed()) localStorage.removeItem(HOSTED_KEY);
    history.replaceState(null, '', `#${room}.${host}`);
    setScreen({ name: 'guest', room, host });
  };

  if (screen.name === 'guest') {
    return <Guest name={name} room={screen.room} host={screen.host} onInherit={inherit} onQuit={quit} />;
  }

  const { session, room } = screen;
  const save = () => {
    // Taking over a room must not lose a game kept from another, until one starts.
    if (room !== null && (session.started || !session.heir)) localStorage.setItem(HOSTED_KEY, JSON.stringify({ room, session }));
  };
  return (
    <Host
      key={session}
      session={session}
      room={room}
      onInvite={() => setScreen({ ...screen, room: crypto.randomUUID() })}
      onChange={save}
      onConnect={(/** @type {string} */ id) => history.replaceState(null, '', `#${room}.${id}`)}
      onYield={yieldTo}
      onQuit={quit}
    />
  );
}

addEventListener('hashchange', () => location.reload());

// Lets the page open without internet from then on. Without it, as in a private window, all else works.
if (import.meta.env.PROD) navigator.serviceWorker?.register('./sw.js').catch(() => {});

render(
  <>
    <App />
    <Help />
  </>,
  /** @type {HTMLElement} */ (document.getElementById('app')),
);
