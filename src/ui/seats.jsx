// @ts-check
/** @file At a table, between games: who is there, where they sit, who plays with whom, and who is ready. */
import { useEffect, useRef, useState } from 'preact/hooks';
import { linkTo } from './address.js';
import { useSecondsLeft } from './clock.js';
import { Icon } from './icons.jsx';
import { t } from './i18n.js';
import { NotifyButton, askToNotify } from './notify.jsx';
import { useHeading, useTitle } from './title.js';
import { MAX_PEOPLE, seatsFor } from '../online/session.js';

/** @typedef {import('../online/session.js').Table} Table */
/** @typedef {Table['people'][number]} Person */
/** @typedef {import('../online/session.js').Action} Action */

/** @typedef {'bottom' | 'right' | 'top' | 'left'} Side Of the table, as in the game: this person is at the bottom. */

/** The sides that are taken, in the order of the seats, from this person's on. */
const SIDES = /** @type {const} */ ({ 2: ['bottom', 'top'], 4: ['bottom', 'right', 'top', 'left'] });

/** All, in the order they are read. */
const ORDER = /** @type {const} */ (['top', 'left', 'right', 'bottom']);

/**
 * @param {Table} table
 * @returns {Partial<Record<Side, Person | null>>} Null is the computer. Nobody is where none is told.
 */
function around({ people, pair, you }) {
  if (people.length === 1) return { bottom: people[0] };
  const seats = seatsFor(people, pair);
  const sides = SIDES[seats.length === 2 ? 2 : 4];
  // Whoever is still to get a place sees it as its host does.
  const own = Math.max(0, seats.indexOf(people[you]));
  return Object.fromEntries(sides.map((side, i) => [side, seats[(own + i) % seats.length]]));
}

/**
 * @param {object} props
 * @param {Table} props.table
 * @param {import('../online/session.js').Clock | null} props.clock
 * @param {boolean} props.hostHere Without them, nothing can be done.
 * @param {(action: Action) => void} props.onAct
 * @param {() => void} props.onLeave
 */
export function Seats({ table, clock, hostHere, onAct, onLeave }) {
  const { people, you, left } = table;
  const heading = useHeading();
  const seconds = useSecondsLeft(clock);
  useTitle(`${people.length}/${MAX_PEOPLE}`);
  const me = /** @type {Person | undefined} */ (people[you]);
  const inPairs = people.length > 2;
  // Whoever is ready agreed to these pairs.
  const settled = people.some((person) => person.ready);
  const seats = around(table);
  const late = people.filter((person) => !person.ready && person !== me);
  const waiting = me?.ready === true && late.length > 0;
  const invite = people.length > 1 && people.length < MAX_PEOPLE && <Invite id={table.id} quiet />;
  const status = () => {
    if (!hostHere) return t('waitingFor', { names: people[0].name });
    if (!me) return t('joining');
    if (seconds !== null) return t('startsIn', { seconds });
    if (people.length === 1) return t('aloneHere');
    if (waiting) return t('waitingReady', { names: late.map((person) => person.name).join(', ') });
    return t(!inPairs ? 'moreCanJoin' : settled ? 'pairsSettled' : 'changePair');
  };
  return (
    <section class="setup menu seats">
      <div class="head">
        <h1 ref={heading} tabIndex={-1}>
          {t('tableOf', { name: people[0].name })}
        </h1>
        {left !== null && <p class="notice">{t('leftGame', { name: left })}</p>}
      </div>
      <ul class="players" inert={!hostHere}>
        {ORDER.map((side) => {
          const player = seats[side];
          if (player === undefined) return <FreeSeat key={side} side={side} />;
          const other = side === 'left' || side === 'right';
          return (
            <Player
              key={side}
              side={side}
              player={player}
              role={player && player === me ? 'you' : inPairs && side === 'top' ? 'partner' : null}
              // For 2, the other faces them.
              rival={inPairs ? other : side === 'top'}
              onChoose={inPairs && other && me && !settled ? () => onAct({ type: 'pair', with: player?.id ?? null }) : null}
            />
          );
        })}
        <li class="middle" aria-hidden="true">
          {seconds !== null ? <strong key={seconds}>{seconds}</strong> : people.length > 1 && <span>{inPairs ? 'Bisca Mineira' : 'Bisca'}</span>}
        </li>
      </ul>
      <div class="foot">
        <p role="status" class={seconds === null ? '' : 'counting'}>
          {status()}
        </p>
        {people.length === 1 ? (
          <Invite id={table.id} />
        ) : (
          <button class={me?.ready ? 'secondary' : ''} disabled={!hostHere || !me} onClick={() => onAct({ type: 'ready', ready: !me?.ready })}>
            {t(me?.ready ? 'notReady' : 'imReady')}
          </button>
        )}
        <div class="less">
          {waiting ? <NotifyButton>{invite}</NotifyButton> : invite}
          <button class="quiet" onClick={onLeave}>
            {t('leave')}
          </button>
        </div>
      </div>
    </section>
  );
}

/** @param {{ side: Side }} props */
const FreeSeat = ({ side }) => (
  <li class={`place free ${side}`}>
    <div>
      <small>{t('freeSeat')}</small>
    </div>
  </li>
);

/**
 * @param {object} props
 * @param {Side} props.side
 * @param {Person | null} props.player Null is the computer.
 * @param {'you' | 'partner' | null} props.role
 * @param {boolean} props.rival
 * @param {(() => void) | null} props.onChoose To play with them.
 */
function Player({ side, player, role, rival, onChoose }) {
  const name = player?.name ?? t('computer');
  const about = (
    <>
      <span class="face" aria-hidden="true">
        {player ? [...name][0] : <Icon name="computer" />}
        {(player?.ready || onChoose) && (
          <span class="badge">
            <Icon name={player?.ready ? 'ready' : 'swap'} />
          </span>
        )}
      </span>
      <span class="who">{name}</span>
      {player?.ready ? <small>{t('ready')}</small> : role && <small>{t(role)}</small>}
    </>
  );
  return (
    <li class={`place ${side} ${player ? '' : 'computer'} ${rival ? 'rival' : ''} ${player?.ready ? 'ready' : ''}`}>
      {onChoose ? (
        <button aria-label={t('pairWith', { name })} title={t('pairWith', { name })} onClick={onChoose}>
          {about}
        </button>
      ) : (
        <div>{about}</div>
      )}
    </li>
  );
}

/**
 * Offers the link to a table through the browser's share dialog or, without one, copies it. Whoever
 * invites may want to be notified of who comes, so this is when the browser asks.
 * @param {string} url
 * @returns {Promise<'shared' | 'copied' | 'failed'>}
 */
async function share(url) {
  try {
    if (navigator.share) {
      // Before, as on a phone sharing leads to another app.
      await askToNotify();
      await navigator.share({ title: 'Bisca', url });
      return 'shared';
    }
  } catch (error) {
    // They closed it.
    if (error instanceof DOMException && error.name === 'AbortError') return 'shared';
  }
  try {
    await navigator.clipboard.writeText(url);
    // After, as the question takes the focus, without which nothing is copied.
    askToNotify();
    return 'copied';
  } catch {
    return 'failed';
  }
}

/** How long the button says that the link was copied. */
const COPIED_MS = 2000;

/** @param {{ id: string, quiet?: boolean }} props id: of the table. */
function Invite({ id, quiet = false }) {
  const [became, setBecame] = useState(/** @type {Awaited<ReturnType<typeof share>>} */ ('shared'));
  const link = useRef(/** @type {HTMLInputElement | null} */ (null));
  useEffect(() => {
    if (became === 'failed') link.current?.select();
    if (became !== 'copied') return;
    const timer = setTimeout(() => setBecame('shared'), COPIED_MS);
    return () => clearTimeout(timer);
  }, [became]);
  // Neither worked, so they copy it themselves.
  if (became === 'failed') return <input ref={link} class="link" readonly aria-label={t('copyLink')} title={t('copyLink')} value={linkTo(id)} onFocus={() => link.current?.select()} />;
  const copied = became === 'copied';
  return (
    <button class={`with-icon ${quiet ? 'quiet' : ''}`} onClick={() => share(linkTo(id)).then(setBecame)}>
      <Icon name={copied ? 'ready' : 'share'} />
      <span aria-live="polite">{t(copied ? 'copied' : 'inviteFriends')}</span>
    </button>
  );
}
