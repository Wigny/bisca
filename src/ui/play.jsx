// @ts-check
/** @file A started game, as one person sees it, whether they are the host or a guest. */
import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from './i18n.js';
import { Table, UndealtTable } from './table.jsx';

/** @typedef {import('../game/rules.js').Seat} Seat */
/** @typedef {import('../online/session.js').Action} Action */
/** @typedef {import('../online/session.js').Table & import('../online/session.js').Seen} State */
/** @typedef {{ label: string, onChoose: () => void, optional?: boolean }} Way Something to do other than wait; optional: as waiting is too. */
/** @typedef {{ onNext: () => void, onLobby: () => void }} HostControls What the host can do once a game is over. */

/** How long the cards are checked at most, at the end of a deal, unless someone holds it back. */
const HELD_MS = 5000;

/** How long a pause lasts before it is shown: a quick reload goes unseen. */
const PAUSE_SHOWN_MS = 3000;

/**
 * @param {boolean} on
 * @param {number} ms
 * @returns {boolean} Whether it has been on for that long.
 */
function useAfter(on, ms) {
  const [after, setAfter] = useState(false);
  useEffect(() => {
    setAfter(false);
    if (!on) return;
    const timer = setTimeout(() => setAfter(true), ms);
    return () => clearTimeout(timer);
  }, [on]);
  return on && after;
}

/**
 * @param {object} props
 * @param {State} props.state
 * @param {(action: Action) => void} props.onAct
 * @param {HostControls | null} props.host Null for guests, who wait for the host.
 * @param {string | null} props.paused Why the game is paused, if it is.
 * @param {Way[]} props.ways What to do other than wait, while paused.
 * @param {() => void} props.onQuit
 */
export function Play({ state, onAct, host, paused, ways, onQuit }) {
  const shown = useAfter(paused !== null, PAUSE_SHOWN_MS) ? paused : null;
  return (
    <>
      <div inert={paused !== null}>
        <Round state={state} onAct={onAct} host={host} />
      </div>
      <QuitButton text={t(host ? 'quitHost' : 'quitGuest')} onQuit={onQuit} />
      {shown !== null && (
        <div class="paused" role="alertdialog" aria-label={t('paused')}>
          <h2>{t('paused')}</h2>
          <p>{shown}</p>
          {ways.map(({ label, onChoose, optional }) => (
            <button key={label} class={optional ? 'secondary' : ''} onClick={onChoose}>
              {label}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

/** @param {{ state: State, onAct: (action: Action) => void, host: HostControls | null }} props */
function Round({ state, onAct, host }) {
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
    <div class="next">
      {host ? (
        <button class="new-game" disabled={!state.finished} onClick={host.onNext}>
          {t(label)}
        </button>
      ) : (
        state.finished && <p>{t('waitingDeal')}</p>
      )}
      {/* Also when someone does not check the cards, which otherwise takes a moment: nobody has to wait for ever. */}
      {host && (label !== 'nextDeal' || held) && (
        <button class="secondary" onClick={host.onLobby}>
          {t('backToLobby')}
        </button>
      )}
    </div>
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
 * A button to quit, which asks first, as others are playing too.
 * @param {{ text: string, onQuit: () => void }} props text: what quitting means for them.
 */
export function QuitButton({ text, onQuit }) {
  const dialog = useRef(/** @type {HTMLDialogElement | null} */ (null));
  return (
    <>
      <button class="quit-button" aria-label={t('quit')} title={t('quit')} onClick={() => dialog.current?.showModal()}>
        ✕
      </button>
      <dialog ref={dialog} class="quit" aria-label={t('quitTitle')}>
        <h2>{t('quitTitle')}</h2>
        <p>{text}</p>
        <button onClick={() => dialog.current?.close()}>{t('keepPlaying')}</button>
        <button class="secondary" onClick={onQuit}>
          {t('quit')}
        </button>
      </dialog>
    </>
  );
}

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
