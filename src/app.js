// @ts-check
/**
 * @file The page: a table of one's own or, through a link, someone else's. Once
 * friends are invited, the address has the room and the host's id, and is the link
 * for them. The host's browser also keeps the game, so that opening the same
 * address resumes it.
 */
import { h, render } from 'preact';
import { useState } from 'preact/hooks';
import htm from 'htm';
import { Guest } from './guest.js';
import { Help } from './help.js';
import { Host } from './host.js';
import { NameForm, currentName, lastName } from './name.js';
import { Session } from './session.js';

const html = htm.bind(h);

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
  if (name === null) return html`<${NameForm} onDone=${setName} />`;
  return html`<${AtTable} name=${name} />`;
}

/** @param {{ name: string }} props */
function AtTable({ name }) {
  const [screen, setScreen] = useState(() => resumed() ?? fromAddress(name));

  const quit = () => {
    if (screen.name === 'host') localStorage.removeItem(HOSTED_KEY);
    history.replaceState(null, '', location.pathname);
    setScreen(ownTable(name));
  };

  if (screen.name === 'guest') {
    return html`<${Guest} name=${name} room=${screen.room} host=${screen.host} onQuit=${quit} />`;
  }

  const { session, room } = screen;
  const save = () => {
    if (room !== null) localStorage.setItem(HOSTED_KEY, JSON.stringify({ room, session }));
  };
  return html`
    <${Host}
      key=${session}
      session=${session}
      room=${room}
      onInvite=${() => setScreen({ ...screen, room: crypto.randomUUID() })}
      onChange=${save}
      onConnect=${(/** @type {string} */ id) => history.replaceState(null, '', `#${room}.${id}`)}
      onQuit=${quit}
    />
  `;
}

addEventListener('hashchange', () => location.reload());

render(html`<${App} /><${Help} />`, /** @type {HTMLElement} */ (document.getElementById('app')));
