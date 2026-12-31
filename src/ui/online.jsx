// @ts-check
/** @file What there is to play with others: the tables, and the one this person is at, as a Member has them. It connects them to the others in the room. */
import { useEffect, useRef, useState } from 'preact/hooks';
import { Chat, useChat } from './chat.jsx';
import { HOME, TABLES } from './address.js';
import { useAfter } from './clock.js';
import { Confirm } from './confirm.jsx';
import { t } from './i18n.js';
import { Seats } from './seats.jsx';
import { useNotifications } from './notify.jsx';
import { useBotTurn } from './pace.js';
import { ConfirmQuit, Cross, Play, pausedFor } from './play.jsx';
import { Failed, Searching, Tables } from './tables.jsx';
import { useHeading } from './title.js';
import { Toolbar } from './toolbar.jsx';
import { Voice, useVoices } from './voice.jsx';
import { Member } from '../online/member.js';
import { connect } from '../online/net.js';
import { forgetDeals, forgetGame, forgetPlaying, saveDeals, saveGame, savePlaying, savedDeals, savedGame, savedPlaying } from '../online/saved.js';

/** @typedef {import('../online/net.js').Connection} Connection */

const WHY = /** @type {const} */ ({ closed: 'tableClosed', full: 'tableFull', playing: 'tablePlaying' });

/** How long to look for the table of a link before saying that it is not there. */
const LOOK_MS = 10_000;

/**
 * @param {string} room
 * @returns {import('../online/member.js').Store}
 */
const storeOf = (room) => ({
  game: () => savedGame(room),
  saveGame: (session) => saveGame(room, session),
  forgetGame: () => forgetGame(room),
  playing: () => savedPlaying(room),
  savePlaying: (place) => savePlaying(room, place),
  forgetPlaying: () => forgetPlaying(room),
  deals: {
    save: (deals) => saveDeals(room, deals),
    load: (onChange) => savedDeals(room, onChange),
    forget: () => forgetDeals(room),
  },
});

/**
 * @param {object} props
 * @param {string} props.name
 * @param {string} props.room
 * @param {string} props.at Where the address of the page leads: the list of tables, one of them, or back to the first screen.
 * @param {(at: string, instead?: boolean) => void} props.go
 * @param {(engaged: boolean) => void} props.onEngage Whether leaving asks first, and this is to stay until it is answered.
 */
export function Online({ name, room, at, go, onEngage }) {
  const [member] = useState(() => new Member(name, storeOf(room)));
  const [version, setVersion] = useState(0);
  const [connection, setConnection] = useState(/** @type {Connection | null} */ (null));
  const [voices, onVoice] = useVoices();
  const chat = useChat(name);

  const online = useOnLine();
  /** Counts the times to connect again, after it could not. */
  const [attempt, setAttempt] = useState(0);
  const retry = () => {
    member.retry();
    setAttempt((n) => n + 1);
  };

  useEffect(() => {
    member.onChange = () => setVersion((v) => v + 1);
    return () => {
      // They went to the first screen. A page that closes, or reloads, does not get here.
      member.onChange = () => {};
      if (member.at !== null) member.leaveTable();
      member.close();
    };
  }, []);

  useEffect(() => {
    let left = false;
    const connecting = connect(room, {
      onJoin: (id) => member.join(id),
      onLeave: (id) => member.leave(id),
      onMessage: (id, text) => member.receive(id, text),
      // Only from those at our table, as a page that was changed may say it to all, and by the name they have there.
      onSaid: (id, text) => {
        const from = member.nameOf(id);
        if (from !== null) chat.onSaid(from, text);
      },
      onVoice,
      onFail: () => member.fail(),
    });
    connecting.then(
      (c) => {
        if (left) return;
        setConnection(c);
        member.setConnection(c);
      },
      () => left || member.fail(),
    );
    return () => {
      left = true;
      setConnection(null);
      connecting.then((c) => c.close(), () => {});
    };
  }, [attempt]);
  // What could not even be loaded without internet is, once it is back.
  useEffect(() => {
    if (online && member.failed) retry();
  }, [online]);

  useEffect(() => {
    if (member.name !== name) member.rename(name);
  }, [name]);

  const { company } = member;
  useEffect(() => connection?.setCompany(company), [connection, company.join()]);
  const atTable = member.role !== null;
  // What was said at a table stays there.
  useEffect(() => chat.clear(), [member.at]);

  const { state, session, clock, hostHere } = member;
  useNotifications(state);
  useBotTurn(member.botTurn, () => member.moveBot(), version, state?.view ?? null);

  const playing = state !== null && state.started && state.seat !== null;
  const leave = () => member.leaveTable();
  // Leaving ends the game for all, or closes the table on whoever came to it.
  const engaged = playing || (session !== null && company.length > 0);
  useEffect(() => onEngage(engaged), [engaged]);
  useEffect(() => () => onEngage(false), []);

  /** Counts the times this person was to leave while engaged, which asks them first. */
  const [asked, setAsked] = useState(0);
  const leaveOrAsk = () => (engaged ? setAsked((n) => n + 1) : leave());
  const arrived = useRef(false);
  // The address leads to a table, or away from it.
  useEffect(() => {
    const first = !arrived.current;
    arrived.current = true;
    if (at === member.at) return;
    // Another table takes the place of that of a moment ago, which this browser may still have.
    if (at !== TABLES && at !== HOME && (first || !engaged)) return member.visit(at);
    // After a reload, they are still at theirs.
    if (first || member.at === null) return;
    if (engaged) go(member.at);
    leaveOrAsk();
  }, [at]);
  // And it follows them, as when the table closes.
  useEffect(() => {
    // As of now: the address may just have led them there.
    const where = member.at ?? TABLES;
    if (where !== at) go(where, true);
  }, [member.at]);

  const screen = () => {
    if (member.at === null) {
      const { notice } = member;
      return (
        <Tables
          away={online ? null : t('offline')}
          notice={notice && t(WHY[notice.kind], { name: notice.name })}
          onRetry={member.failed ? retry : null}
          tables={[...member.tables.values()]}
          onJoin={go}
          onOpen={() => go(member.open())}
          onBack={() => go(HOME)}
        />
      );
    }
    if (!atTable) return <Looking online={online} onRetry={member.failed ? retry : null} onLeave={leave} />;
    if (state === null) {
      return (
        <section class="setup menu">
          <Searching done={false}>{t('comingBack')}</Searching>
          <button class="secondary" onClick={leave}>
            {t('leave')}
          </button>
        </section>
      );
    }
    if (!playing) return <Seats table={state} clock={clock} hostHere={hostHere} onAct={(action) => member.act(action)} onLeave={leaveOrAsk} />;
    const { failedDeal } = member;
    const dealsAgain = failedDeal === 'again';
    const paused = !hostHere ? t('waitingFor', { names: state.people[0].name }) : dealsAgain ? null : failedDeal ? t('cannotDeal') : pausedFor(state);
    // While it waits for someone, waiting is the other way.
    const toLobby = { label: t('backToLobby'), onChoose: () => member.act({ type: 'lobby' }) };
    const ways = dealsAgain ? [] : [{ ...(hostHere ? toLobby : { label: t('leave'), onChoose: leave }), optional: clock?.kind === 'pause' }];
    return <Play state={state} onAct={(action) => member.act(action)} clock={clock} paused={paused} ways={ways} exit={t('backToLobby')} />;
  };
  const heard = Object.fromEntries(Object.entries(voices).filter(([id]) => company.includes(id)));
  // The microphone and the chat are of the table, and stay through its games.
  return (
    <>
      <Toolbar>
        {playing && <Cross onClick={leaveOrAsk} />}
        {atTable && <Voice connection={connection} voices={heard} />}
        {atTable && connection && <Chat connection={connection} chat={chat} alone={company.length === 0} />}
      </Toolbar>
      {screen()}
      {/* Each only while it applies: the other may come to while it is open. */}
      {playing && <ConfirmQuit text={t('quitOnline')} asked={asked} onQuit={leave} />}
      {engaged && !playing && (
        <Confirm asked={asked} title={t('closeTitle')} text={t('closeAbout')} no={t('stay')} yes={t('closeTable')} onYes={leave} />
      )}
    </>
  );
}

/** @returns {boolean} Whether the browser has a network. */
function useOnLine() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    addEventListener('online', update);
    addEventListener('offline', update);
    return () => {
      removeEventListener('online', update);
      removeEventListener('offline', update);
    };
  }, []);
  return online;
}

/**
 * For who came through the link of a table that is not there, or not yet.
 * @param {{ online: boolean, onRetry: (() => void) | null, onLeave: () => void }} props
 */
function Looking({ online, onRetry, onLeave }) {
  const looked = useAfter(true, LOOK_MS);
  const heading = useHeading();
  return (
    <section class="setup menu">
      <h1 ref={heading} tabIndex={-1}>
        {t('playFriends')}
      </h1>
      {!online ? (
        <p role="status">{t('offline')}</p>
      ) : onRetry ? (
        <Failed onRetry={onRetry} />
      ) : (
        <Searching done={looked}>{t(looked ? 'tableNotHere' : 'lookingForTable')}</Searching>
      )}
      <button class="secondary" onClick={onLeave}>
        {t('seeTables')}
      </button>
    </section>
  );
}
