// @ts-check
/** @file The first screen, and what one does from there: play with friends, or the computer, or learn how. */
import { useEffect, useState } from 'preact/hooks';
import { ALONE, HOME, TABLES, useAddress } from './address.js';
import { Icon } from './icons.jsx';
import { t } from './i18n.js';
import { Lesson } from './lesson.jsx';
import { AskName, Name, savedName } from './name.jsx';
import { Online } from './online.jsx';
import { useBotTurn } from './pace.js';
import { ConfirmQuit, Cross, Play } from './play.jsx';
import { Tables } from './tables.jsx';
import { Toolbar } from './toolbar.jsx';
import { Hosting } from '../online/host.js';
import { HOST, Session } from '../online/session.js';
import { savedTable } from '../online/saved.js';
import { claimRoom } from '../online/tab.js';

/** How long another tab may take to let go of the table, as when reloading, before telling the person about it. */
const CLAIM_MS = 500;

/**
 * Whether this tab is the one of the browser that plays with friends. It must not start to
 * before: the other tab may still change the saved game.
 * @param {string} room
 * @param {boolean} asks Whether it is to be.
 * @returns {{ claimed: boolean, elsewhere: boolean }}
 */
function useOnlyTab(room, asks) {
  const [claimed, setClaimed] = useState(false);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!asks) return;
    const release = claimRoom(room, () => setClaimed(true));
    const timer = setTimeout(() => setSlow(true), CLAIM_MS);
    return () => {
      release();
      clearTimeout(timer);
      setClaimed(false);
      setSlow(false);
    };
  }, [asks]);
  return { claimed: asks && claimed, elsewhere: slow && !claimed };
}

/** @param {{ room: string }} props */
export function Home({ room }) {
  const [given, setGiven] = useState(savedName);
  const name = given ?? t('guest');
  const [hosting] = useState(() => new Hosting(new Session(name)));
  const [learning, setLearning] = useState(false);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    hosting.onChange = () => setVersion((v) => v + 1);
    return () => hosting.close();
  }, []);

  const { session } = hosting;
  const { at, go } = useAddress();
  // Whoever closed the page in the middle of a game may open it here, while the others wait.
  useEffect(() => {
    const table = savedTable(room);
    if (at !== HOME || table === null) return;
    // As if they had come by the list, for Back to lead there, and to ask first.
    go(TABLES);
    go(table);
  }, []);
  // Going back this far from a game, or from friends at a table of theirs, asks first too.
  const [engaged, setEngaged] = useState(false);
  const alone = learning || session.started;
  const withFriends = (at !== HOME && at !== ALONE && !alone) || engaged;
  const { claimed, elsewhere } = useOnlyTab(room, withFriends && given !== null);
  useBotTurn(session.botTurn, () => hosting.update(() => session.moveBot()), version, session.seen.view);
  const start = () => {
    setLearning(false);
    hosting.update(() => session.start());
    if (at !== ALONE) go(ALONE);
  };
  const learn = () => {
    setLearning(true);
    go(ALONE);
  };
  const stop = () => {
    setLearning(false);
    if (session.started) hosting.update(() => session.end());
    go(HOME, true);
  };
  /** Counts the times this person was to leave a game, which asks them first. */
  const [asked, setAsked] = useState(0);
  const ask = () => setAsked((n) => n + 1);
  useEffect(() => {
    // Such as after reloading, which ends it.
    if (at === ALONE && !alone) go(HOME, true);
    // Back would leave the game without a word.
    if (at !== ALONE && alone) {
      go(ALONE);
      ask();
    }
  }, [at]);

  if (withFriends) {
    // Also of whoever came through a link, which then goes on to the table.
    if (given === null) {
      return (
        <>
          <Toolbar />
          <AskName onName={setGiven} onBack={() => go(HOME)} />
        </>
      );
    }
    if (claimed) return <Online name={name} room={room} at={at} go={go} onEngage={setEngaged} />;
    return (
      <>
        <Toolbar />
        <Tables away={elsewhere ? t('otherTab') : null} onBack={() => go(HOME)} />
      </>
    );
  }
  if (alone) {
    return (
      <>
        <Toolbar>
          <Cross onClick={ask} />
        </Toolbar>
        <ConfirmQuit text={t(learning ? 'quitLesson' : 'quitAlone')} asked={asked} onQuit={stop} />
        {learning ? (
          <Lesson onClose={stop} onStart={start} />
        ) : (
          <Play
            state={{ ...session.tableFor(HOST), ...session.seen }}
            onAct={(action) => hosting.update(() => session.act(HOST, action))}
            paused={null}
            ways={[]}
            exit={t('toMenu')}
          />
        )}
      </>
    );
  }
  return (
    <>
      <Toolbar />
      <section class="setup menu">
        <Logo />
        <Name name={given} onRename={setGiven} />
        <Choice icon="friends" name={t('playFriends')} about={t('friendsAbout')} onChoose={() => go(TABLES)} />
        <Choice icon="computer" name={t('playComputer')} about={t('computerAbout')} onChoose={start} />
        <button class="quiet with-icon" onClick={learn}>
          <Icon name="learn" />
          {t('learn')}
        </button>
      </section>
    </>
  );
}

/** The strongest cards of Bisca, fanned out, over its name. */
const Logo = () => (
  <h1 class="logo">
    <span aria-hidden="true">
      <span>7♠</span>
      <span class="red">A♥</span>
      <span>K♣</span>
    </span>
    Bisca
  </h1>
);

/** @param {{ icon: 'friends' | 'computer', name: string, about: string, onChoose: () => void }} props */
const Choice = ({ icon, name, about, onChoose }) => (
  <button class="choice" aria-label={name} aria-describedby={`about-${icon}`} onClick={onChoose}>
    <Icon name={icon} />
    <span class="about">
      <strong>{name}</strong>
      <small id={`about-${icon}`}>{about}</small>
    </span>
    <Icon name="next" />
  </button>
);
