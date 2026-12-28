// @ts-check
/**
 * @file Runs a session in this browser: the host plays in it, the bots are given
 * their turns and, in an online game, guests are kept up to date.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { useDeals } from './deals.js';
import { t } from './i18n.js';
import { Invite, Lobby, PartnerChoice } from './lobby.jsx';
import { connect } from './net.js';
import { useBotTurn } from './pace.js';
import { Play, pausedFor } from './play.jsx';
import { HOST } from './session.js';
import { Voice, useVoices } from './voice.jsx';


/** How long all see that a deal whose result was shown does not count, before it is dealt again. */
const DEAL_AGAIN_MS = 3000;

/** How many deals may fail in a row, each dealt again at once, before the game stops. */
const MAX_FAILED_DEALS = 3;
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
  const [connection, setConnection] = useState(/** @type {Connection | null} */ (null));
  const [failed, setFailed] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [voices, onVoice] = useVoices();

  // The table goes first: it tells the guests of the deal.
  const deals = useDeals(connection, () => {
    onChange(session);
    tellGuests();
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
    session.ended = true;
    tellGuests();
    onQuit();
  };
  return (
    <>
      <Voice connection={connection} voices={voices} />
      {state.started ? (
        <Play state={state} onAct={act} host={controls} paused={problem} ways={ways} onQuit={quit} />
      ) : (
        lobby()
      )}
    </>
  );
}
