// @ts-check
/**
 * @file The page: a table of one's own or, through a link, someone else's. Once
 * friends are invited, the address has the room and the host's id, and is the link
 * for them. If the host is gone, whoever opens it can take over the room. The host's
 * browser also keeps the game, so that opening the same address resumes it.
 */
import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { useChat } from './ui/chat.jsx';
import { Guest } from './ui/guest.jsx';
import { Host } from './ui/host.jsx';
import { t } from './ui/i18n.js';
import { NameForm, savedName } from './ui/name.jsx';
import { Toolbar } from './ui/toolbar.jsx';
import { forgetGame, saveGame, savedGame, tidyGames } from './online/saved.js';
import { Session } from './online/session.js';
import { claimRoom, leaveRoom } from './online/tab.js';

/**
 * @typedef {{ name: 'host', session: Session, room: string | null }
 *   | { name: 'guest', room: string, host: string }} Screen
 */

/** How long another tab may take to let go of the room, as when reloading, before telling the person about it. */
const CLAIM_MS = 500;

/** The room and the host's id in the address of the page, if any. */
const invitation = () => location.hash.slice(1).split('.');

/** @returns {Screen | null} The game that the address resumes, if this browser hosts it. */
function resumed() {
  const [room] = invitation();
  const session = savedGame(room);
  return session && { name: 'host', session, room };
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

/** Asks for the person's name before anything else, unless this browser has it. */
function App() {
  const [name, setName] = useState(savedName);
  if (name === null) {
    return (
      <>
        <Toolbar />
        <NameForm onDone={setName} />
      </>
    );
  }
  return (
    <OnlyTab>
      <AtTable name={name} onRename={setName} />
    </OnlyTab>
  );
}

/**
 * Shows its children once no other tab is in the room of the address, if any.
 * They must not be rendered before: the other tab may still change the saved game.
 * @param {{ children: import('preact').ComponentChildren }} props
 */
function OnlyTab({ children }) {
  const [room] = useState(() => invitation()[0]);
  const [claimed, setClaimed] = useState(!room);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!room) return;
    claimRoom(room).then(() => setClaimed(true));
    const timer = setTimeout(() => setSlow(true), CLAIM_MS);
    return () => clearTimeout(timer);
  }, []);

  if (claimed) return <>{children}</>;
  return (
    <>
      <Toolbar />
      {slow && (
        <section class="setup">
          <h1>Bisca</h1>
          <p role="status">{t('otherTab')}</p>
        </section>
      )}
    </>
  );
}

/** @param {{ name: string, onRename: (name: string) => void }} props */
function AtTable({ name, onRename }) {
  const [screen, setScreen] = useState(() => resumed() ?? fromAddress(name));
  const chat = useChat(name);

  const quit = () => {
    if (screen.name === 'host' && screen.room !== null) forgetGame(screen.room);
    leaveRoom();
    chat.clear();
    history.replaceState(null, '', location.pathname);
    setScreen(ownTable(name));
  };

  const inherit = () => setScreen({ name: 'host', session: new Session(name, true), room: screen.room });
  /** @param {string} host The id of another host in the same room. */
  const yieldTo = (host) => {
    const room = /** @type {string} */ (screen.room);
    forgetGame(room);
    history.replaceState(null, '', `#${room}.${host}`);
    setScreen({ name: 'guest', room, host });
  };

  if (screen.name === 'guest') {
    return <Guest name={name} room={screen.room} host={screen.host} chat={chat} onInherit={inherit} onRename={onRename} onQuit={quit} />;
  }

  const { session, room } = screen;
  const save = () => {
    // Resumed, an heir would no longer give way to the first host: keep nothing of theirs until a game starts.
    if (room !== null && (session.started || !session.heir)) saveGame(room, session);
  };
  const invite = () => {
    const opened = crypto.randomUUID();
    claimRoom(opened);
    setScreen({ ...screen, room: opened });
  };
  return (
    <Host
      key={session}
      session={session}
      room={room}
      chat={chat}
      onInvite={invite}
      onChange={save}
      onConnect={(/** @type {string} */ id) => history.replaceState(null, '', `#${room}.${id}`)}
      onYield={yieldTo}
      onRename={onRename}
      onQuit={quit}
    />
  );
}

tidyGames();

addEventListener('hashchange', () => location.reload());

// Lets the page open without internet from then on. Without it, as in a private window, all else works.
if (import.meta.env.PROD) navigator.serviceWorker?.register('./sw.js').catch(() => {});

render(<App />, /** @type {HTMLElement} */ (document.getElementById('app')));
