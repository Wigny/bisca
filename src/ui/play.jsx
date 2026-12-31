// @ts-check
/** @file A started game, as one person sees it, whether they are the host or a guest. */
import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from './i18n.js';
import { Icon } from './icons.jsx';
import { useAfter, useSecondsLeft } from './clock.js';
import { Confirm } from './confirm.jsx';
import { Table, UndealtTable } from './table.jsx';

/** @typedef {import('../game/rules.js').Seat} Seat */
/** @typedef {import('../online/session.js').Action} Action */
/** @typedef {import('../online/session.js').Table & import('../online/session.js').Seen} State */
/** @typedef {{ label: string, onChoose: () => void, optional?: boolean }} Way Something to do other than wait; optional: as waiting is too. */
/** @typedef {import('../online/session.js').Clock} Clock */

/** How long the cards are checked at most, at the end of a deal, unless someone holds it back. */
const HELD_MS = 5000;

/** How long a pause lasts before it is shown: a quick reload goes unseen. */
const PAUSE_SHOWN_MS = 3000;

/**
 * @param {object} props
 * @param {State} props.state
 * @param {(action: Action) => void} props.onAct
 * @param {Clock | null} [props.clock] What happens by itself in a while.
 * @param {string | null} props.paused Why the game is paused, if it is.
 * @param {Way[]} props.ways What to do other than wait, while paused.
 * @param {string} props.exit What leads out of a game that is over.
 */
export function Play({ state, onAct, clock = null, paused, ways, exit }) {
  const seconds = useSecondsLeft(clock);
  const shown = useAfter(paused !== null, PAUSE_SHOWN_MS) ? paused : null;
  return (
    <>
      <div inert={paused !== null}>
        <Round state={state} onAct={onAct} seconds={seconds} exit={exit} />
      </div>
      {shown !== null && (
        <div class="paused" role="alertdialog" aria-label={t('paused')}>
          <div>
            <h2>{t('paused')}</h2>
            <p>{shown}</p>
            {clock?.kind === 'pause' && seconds !== null && <p>{t('endsIn', { seconds })}</p>}
            {ways.map(({ label, onChoose, optional }) => (
              <button key={label} class={optional ? 'secondary' : ''} onClick={onChoose}>
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

/** @param {{ state: State, onAct: (action: Action) => void, seconds: number | null, exit: string }} props seconds: until what comes next happens by itself. */
function Round({ state, onAct, seconds, exit }) {
  const { view, deal } = state;
  // The latest deal seen before it was dealt, and the latest whose shuffle, and knock, were then seen.
  const awaited = useRef(-1);
  if (!view || view.version === 0) awaited.current = deal;
  const [shuffledDeal, setShuffled] = useState(-1);
  const [shown, setShown] = useState(-1);
  const fresh = awaited.current === deal;
  const shuffling = fresh && shuffledDeal !== deal;
  const knocked = !shuffling && view?.match?.knocked === true && fresh && shown !== deal;
  const held = useAfter(view?.result != null && !state.finished && state.problem === null, HELD_MS);
  if (!view || shuffling || knocked) {
    // Only someone with a seat gets here, and only while the deck is shuffled, the trump chosen, or the knock seen.
    const { seat, chooser } = /** @type {{ seat: Seat, chooser: Seat | null }} */ (state);
    return (
      <UndealtTable
        seat={seat}
        chooser={chooser}
        dealer={state.dealer}
        points={state.points}
        names={state.names}
        onChoose={(/** @type {boolean} */ knock) => onAct({ type: 'trump', knock })}
        shuffling={shuffling}
        onShuffled={() => setShuffled(deal)}
        knocked={knocked}
        onShown={() => setShown(deal)}
      />
    );
  }
  const label = !view.match ? 'newGame' : view.match.winner === null ? 'nextDeal' : 'newMatch';
  // A deal whose result was shown, but which does not count, as all were not told the same.
  const voided = view.result !== null && state.problem !== null;
  const next = voided ? (
    <div class="next">
      <p>{t('dealNotCounted')}</p>
    </div>
  ) : (
    <Next state={state} label={label} held={held} seconds={seconds} exit={exit} onAct={onAct} />
  );
  return (
    <Table
      key={deal}
      view={view}
      names={state.names}
      gamesBefore={state.points}
      onPlay={(/** @type {import('../game/rules.js').CardData} */ card) => onAct({ type: 'play', card })}
      onExchange={() => onAct({ type: 'exchange' })}
      next={next}
    />
  );
}

/**
 * After a deal: each says that they are ready to go on. Once a whole game is over,
 * anyone can also take all back to the lobby, which happens by itself if someone is gone.
 * @param {object} props
 * @param {State} props.state
 * @param {'newGame' | 'nextDeal' | 'newMatch'} props.label What comes next.
 * @param {boolean} props.held Whether someone holds back the end of the deal.
 * @param {number | null} props.seconds
 * @param {string} props.exit
 * @param {(action: Action) => void} props.onAct
 */
function Next({ state, label, held, seconds, exit, onAct }) {
  const { people, you, finished } = state;
  const names = (/** @type {typeof people} */ some) => some.map(({ name }) => name).join(', ');
  const count = seconds === null ? '' : ` (${seconds})`;
  const toLobby = (
    <button class="secondary" onClick={() => onAct({ type: 'lobby' })}>
      {exit}
    </button>
  );
  const others = people.filter((_, i) => i !== you);
  const unready = others.filter(({ ready }) => !ready);
  const ready = others.filter((person) => person.ready);
  const mine = people[you]?.ready === true;
  return (
    <div class="next">
      {mine && unready.length > 0 && <p role="status">{t('waitingReady', { names: names(unready) }) + count}</p>}
      {!mine && ready.length > 0 && <p role="status">{t('areReady', { names: names(ready) }) + count}</p>}
      {!mine && (
        <button class="new-game" disabled={!finished} onClick={() => onAct({ type: 'ready', ready: true })}>
          {t(label)}
        </button>
      )}
      {/* Also when someone does not check the cards, which otherwise takes a moment: nobody has to wait for ever. */}
      {(label !== 'nextDeal' || held) && toLobby}
    </div>
  );
}

/**
 * A button to quit, which asks first.
 * @param {{ text: string, onQuit: () => void }} props text: what quitting means.
 */
export function QuitButton({ text, onQuit }) {
  const [asked, setAsked] = useState(0);
  return (
    <>
      <Cross onClick={() => setAsked((n) => n + 1)} />
      <ConfirmQuit text={text} asked={asked} onQuit={onQuit} />
    </>
  );
}

/** @param {{ onClick: () => void }} props */
export const Cross = ({ onClick }) => (
  <button class="quit-button" aria-label={t('quit')} title={t('quit')} onClick={onClick}>
    <Icon name="close" />
  </button>
);

/** @param {{ text: string, asked: number, onQuit: () => void }} props As in Confirm. */
export const ConfirmQuit = ({ text, asked, onQuit }) => (
  <Confirm asked={asked} title={t('quitTitle')} text={text} no={t('keepPlaying')} yes={t('quit')} onYes={onQuit} />
);

/**
 * @param {State} state
 * @returns {string | null} Why the game is paused, if it is.
 */
export function pausedFor(state) {
  const { problem, refusedBy, missing, apart } = state;
  if (refusedBy !== null) return t('wrongScore', { name: refusedBy });
  // Any other problem only has the deal dealt again.
  if (problem?.kind === 'version') return t('otherVersion');
  if (missing.length > 0) return t('waitingFor', { names: missing.join(', ') });
  if (apart.length > 0) return t('cannotReach', { name: apart[0][0], other: apart[0][1] });
  return null;
}
