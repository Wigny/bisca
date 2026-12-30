// @ts-check
/**
 * @file Runs a session in this browser: the host plays in it, the bots are given
 * their turns and, in an online game, guests are kept up to date.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { Chat } from './chat.jsx';
import { t } from './i18n.js';
import { Lesson } from './lesson.jsx';
import { Invite, Lobby, PartnerChoice } from './lobby.jsx';
import { connect } from '../online/net.js';
import { NotifyButton, notifyArrival } from './notify.jsx';
import { useBotTurn } from './pace.js';
import { Play, QuitButton, pausedFor } from './play.jsx';
import { Toolbar } from './toolbar.jsx';
import { Hosting } from '../online/host.js';
import { HOST } from '../online/session.js';
import { Voice, useVoices } from './voice.jsx';


/** How long all see that a deal whose result was shown does not count, before it is dealt again. */
const DEAL_AGAIN_MS = 3000;

/** How many deals may fail in a row, each dealt again at once, before the game stops. */
const MAX_FAILED_DEALS = 3;
/** @typedef {import('../online/session.js').Action} Action */
/** @typedef {import('../online/session.js').Session} Session */
/** @typedef {import('../online/net.js').Connection} Connection */

/**
 * @param {object} props
 * @param {Session} props.session
 * @param {string | null} props.room Where guests join; null until the host invites them.
 * @param {import('./chat.jsx').ChatState} props.chat
 * @param {() => void} props.onInvite Opens a room.
 * @param {(session: Session) => void} props.onChange
 * @param {(id: string) => void} props.onConnect Puts the room and the host's id in the address, making it the link for guests.
 * @param {(id: string) => void} props.onYield Joins the table of another host in the room instead.
 * @param {(name: string) => void} props.onRename Keeps the host's new name for their next tables.
 * @param {() => void} props.onQuit
 */
export function Host({ session, room, chat, onInvite, onChange, onConnect, onYield, onRename, onQuit }) {
  const [connection, setConnection] = useState(/** @type {Connection | null} */ (null));
  const [failed, setFailed] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [learning, setLearning] = useState(false);
  const [voices, onVoice] = useVoices();

  const [hosting] = useState(() => new Hosting(session));
  const [version, setVersion] = useState(0);
  // Hosting outlives a render: it uses the latest props, which know the room once it is opened.
  const latest = useRef({ onChange, onYield });
  latest.current = { onChange, onYield };

  /** @param {() => void} change A change to the session, which happens in place. */
  const update = (change) => hosting.update(change);

  useEffect(() => {
    hosting.onChange = () => {
      latest.current.onChange(session);
      setVersion((v) => v + 1);
    };
    hosting.onYield = (id) => latest.current.onYield(id);
    hosting.onArrive = notifyArrival;
    hosting.changed();
    return () => hosting.close();
  }, []);

  useEffect(() => {
    if (room === null) return;
    const connecting = connect(room, {
      onJoin: (id) => hosting.join(id),
      onLeave: (id) => hosting.leave(id),
      onMessage: (id, text) => {
        try {
          hosting.receive(id, text);
        } catch (error) {
          console.warn('Refused an action from a guest:', error);
        }
      },
      onSaid: chat.onSaid,
      onVoice,
      onFail: () => {},
    });
    connecting.then(
      (c) => {
        onConnect(c.id);
        setConnection(c);
        hosting.setConnection(c);
      },
      () => setFailed(true),
    );
    return () => {
      hosting.setConnection(null);
      connecting.then((c) => c.close(), () => {});
    };
  }, [room]);

  useBotTurn(session.botTurn, () => update(() => session.moveBot()), version, session.seen.view);

  const state = { ...session.tableFor(HOST), ...session.seen };
  /** @param {Action} action */
  const act = (action) => update(() => session.act(HOST, action));
  const lobby = () => {
    const [, ...friends] = session.players;
    const start = (/** @type {string | null} */ partner) => update(() => session.start(partner));
    if (learning) {
      const play = () => {
        setLearning(false);
        start(null);
      };
      return <Lesson onClose={() => setLearning(false)} onStart={friends.length === 0 ? play : undefined} />;
    }
    if (choosing && friends.length > 1) {
      return <PartnerChoice friends={friends} onChoose={start} onBack={() => setChoosing(false)} />;
    }
    return (
      <Lobby
        people={state.people}
        you={state.you}
        onRename={(name) => {
          onRename(name);
          update(() => session.enter(HOST, name));
        }}
        invite={!failed && <Invite link={connection && location.href} onOpen={() => room === null && onInvite()} />}
        onLearn={() => setLearning(true)}
      >
        {/* Before inviting too: on a phone, sharing the link leads to another app at once. */}
        {!failed && <NotifyButton />}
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
  // While it waits for someone, waiting is the other way.
  const toLobby = { label: t('backToLobby'), onChoose: controls.onLobby, optional: !session.spoiled };
  // A deal that failed is dealt again at once, as nothing else can be done; not one refused
  // for its score, nor among other versions of the game: it would fail again. Nor if deals keep failing.
  const failedDeals = useRef(0);
  if (state.finished) failedDeals.current = 0;
  const fails = session.spoiled && !session.paused && state.refusedBy === null && state.problem?.kind !== 'version';
  const dealsAgain = fails && failedDeals.current < MAX_FAILED_DEALS;
  useEffect(() => {
    if (!dealsAgain) return;
    // Once its result was shown, all see first that it does not count.
    const timer = setTimeout(
      () => {
        failedDeals.current++;
        update(() => session.dealAgain());
      },
      state.view?.result ? DEAL_AGAIN_MS : 0,
    );
    return () => clearTimeout(timer);
  }, [dealsAgain, state.deal]);
  const ways = dealsAgain ? [] : [toLobby];
  const problem = fails ? (dealsAgain ? null : t('cannotDeal')) : pausedFor(state);
  const quit = () => {
    hosting.quit();
    onQuit();
  };
  return (
    <>
      <Toolbar>
        {state.started ? (
          <QuitButton key="game" text={t('quitHost')} onQuit={quit} />
        ) : (
          learning && <QuitButton key="lesson" text={t('quitLesson')} onQuit={() => setLearning(false)} />
        )}
        <Voice connection={connection} voices={voices} />
        {connection && <Chat connection={connection} chat={chat} alone={session.connected.size === 0} />}
      </Toolbar>
      {state.started ? (
        <Play state={state} onAct={act} host={controls} paused={problem} ways={ways} />
      ) : (
        lobby()
      )}
    </>
  );
}
