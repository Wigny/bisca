// @ts-check
// Renders one player's View and reports the card they choose. It never sees the
// Game, so the same code serves the local game and, later, networked players.
import { h } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import htm from 'htm';

/** @typedef {import('./rules.js').View} View */
/** @typedef {import('./rules.js').CardData} CardData */
/** @typedef {import('./rules.js').Seat} Seat */

const html = htm.bind(h);

/**
 * The whole table, as one player sees it.
 * @param {{ view: View, onPlay: (card: CardData) => void }} props
 */
export function Table({ view, onPlay }) {
  const others = /** @type {Seat[]} */ (view.handCounts.map((_, seat) => seat)).filter((seat) => seat !== view.seat);
  // Where in the hand the viewer's last played card was, so it can fly from there.
  const playedFrom = useRef(/** @type {DOMRect | null} */ (null));
  return html`
    <main class="table">
      ${others.map((seat) => html`<${Seat} key=${seat} seat=${seat} view=${view} />`)}
      <${Center} view=${view} playedFrom=${playedFrom} />
      <${Hand} view=${view} onPlay=${onPlay} playedFrom=${playedFrom} />
      <${Won} team=${0} view=${view} />
      <${Won} team=${1} view=${view} />
      <${Status} view=${view} />
    </main>
  `;
}

/** @typedef {import('preact').RefObject<DOMRect | null>} PlayedFrom */

/**
 * Another player: their name and one face-down card per card they hold.
 * @param {{ seat: Seat, view: View }} props
 */
function Seat({ seat, view }) {
  const count = view.handCounts[seat];
  // Cards this seat has received from the deck so far. Keying the hand by these
  // numbers makes a drawn card new (and animated), while a played one just goes.
  const received = (40 - view.pileSize) / view.players;
  return html`
    <section class="seat ${position(seat, view)} ${seat === view.turn && view.result === null ? 'turn' : ''}">
      <p>${nameOf(seat, view)}</p>
      <div class="cards">
        ${Array.from({ length: count }, (_, i) => html`<${DealtBack} key=${received - count + i} seat=${seat} index=${i} view=${view} />`)}
      </div>
    </section>
  `;
}

/**
 * The trick in progress, stacked, next to the trump and the pile. A finished
 * trick stays until it is collected, with its winning card highlighted.
 * @param {{ view: View, playedFrom: PlayedFrom }} props
 */
function Center({ view, playedFrom }) {
  const between = view.trick.length === 0 && view.lastTrick !== null;
  const plays = between && view.lastTrick ? view.lastTrick : view.trick;
  // Each card's key is its move number, so only a newly played card is created (and animated).
  const firstMove = view.version - (between ? view.players : view.trick.length);
  return html`
    <section class="center">
      <div class="trick">
        ${plays.map(
          (play, i) => html`
            <${Played}
              key=${firstMove + i}
              play=${play}
              view=${view}
              playedFrom=${playedFrom}
              collect=${between}
              winner=${between && play.seat === view.turn}
            />
          `,
        )}
      </div>
      <${Stock} view=${view} />
    </section>
  `;
}

/**
 * A card in the trick. When first shown, it flies in from where it was played:
 * the spot in the viewer's hand, or another player's seat. Once the trick is
 * complete, it pauses, then flies to the winning team's pile.
 * @param {{ play: import('./rules.js').Play, view: View, playedFrom: PlayedFrom, collect: boolean, winner: boolean }} props
 */
function Played({ play, view, playedFrom, collect, winner }) {
  const ref = useRef(/** @type {HTMLDivElement | null} */ (null));
  const side = position(play.seat, view);

  useLayoutEffect(() => {
    if (!ref.current) return;
    flyIn(ref.current, (play.seat === view.seat && playedFrom.current) || rectOf(`.seat.${side}`));
  }, []);

  useLayoutEffect(() => {
    if (!ref.current || !collect) return;
    // The trick's winner leads next, so view.turn is the winner.
    flyOut(ref.current, rectOf(`.won.${pileSide(view.turn % 2, view)}`), COLLECT_DELAY_MS);
  }, [collect]);

  return html`<div ref=${ref} class="play ${side} ${winner ? 'winner' : ''}"><${Card} card=${play.card} /></div>`;
}

/**
 * A team's captured cards, face down, growing without revealing points.
 * @param {{ team: 0 | 1, view: View }} props
 */
function Won({ team, view }) {
  return html`<${Stack} class="won ${pileSide(team, view)}" count=${view.wonCounts[team]} appearDelay=${COLLECTED_MS} />`;
}

/**
 * A face-down stack, one layer per card, so its size shows only as its height.
 * @param {{ class: string, count: number, appearDelay?: number }} props
 *   appearDelay: new layers show only after this long, when their cards arrive.
 */
function Stack({ class: className, count, appearDelay }) {
  return html`
    <div class="stack ${className}">
      ${Array.from({ length: count }, (_, i) => html`<${Layer} key=${i} layer=${i} appearDelay=${appearDelay} />`)}
    </div>
  `;
}

/** @param {{ layer: number, appearDelay?: number }} props */
function Layer({ layer, appearDelay }) {
  const ref = useRef(/** @type {HTMLSpanElement | null} */ (null));
  useLayoutEffect(() => {
    if (!ref.current || !appearDelay || reducedMotion()) return;
    ref.current.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 1, delay: appearDelay, fill: 'backwards' });
  }, []);
  return html`<span ref=${ref} class="card back" style=${{ '--layer': layer }}></span>`;
}

/**
 * Where a team's captured pile sits: the viewer's team next to their hand,
 * the other team in the opposite corner.
 * @param {number} team
 * @param {View} view
 * @returns {'mine' | 'theirs'}
 */
function pileSide(team, view) {
  return team === view.seat % 2 ? 'mine' : 'theirs';
}

/**
 * The pile as on a real table: the trump lies face up and sideways, with the
 * face-down pile on top of it, as tall as the cards left. Once the last cards are
 * drawn, the trump suit stays marked on the felt where the pile was.
 * @param {{ view: View }} props
 */
function Stock({ view }) {
  if (view.pileSize === 0) {
    const suit = view.trump.suit;
    return html`
      <div class="stock">
        <div class="felt-mark" role="img" aria-label="Trump ${suit}" style=${{ '--appear': `${COLLECTED_MS}ms` }}>
          ${suit}
        </div>
      </div>
    `;
  }
  return html`
    <div class="stock">
      <div class="pile">
        <span class="trump"><${Card} card=${view.trump} /></span>
        <${Stack} class="" count=${view.pileSize - 1} />
      </div>
    </div>
  `;
}

/**
 * The viewer's own cards, playable on their turn. Records where a played card was,
 * so it can fly from there into the trick.
 * @param {{ view: View, onPlay: (card: CardData) => void, playedFrom: PlayedFrom }} props
 */
function Hand({ view, onPlay, playedFrom }) {
  const playable = view.turn === view.seat && view.result === null;
  return html`
    <section class="seat bottom ${playable ? 'turn' : ''}">
      ${view.hand.map(
        (card, index) => html`
          <${HandCard}
            key=${card.rank + card.suit}
            card=${card}
            index=${index}
            view=${view}
            disabled=${!playable}
            onPlay=${(/** @type {DOMRect} */ from) => {
              playedFrom.current = from;
              onPlay(card);
            }}
          />
        `,
      )}
    </section>
  `;
}

/**
 * One of the viewer's cards: dealt in from the pile, and reporting where it was when played.
 * @param {{ card: CardData, index: number, view: View, disabled: boolean, onPlay: (from: DOMRect) => void }} props
 */
function HandCard({ card, index, view, disabled, onPlay }) {
  const ref = useDealt(view.seat, index, view);
  return html`
    <button
      ref=${ref}
      class="play-card"
      disabled=${disabled}
      onClick=${() => ref.current && onPlay(ref.current.getBoundingClientRect())}
    >
      <${Card} card=${card} />
      <span class="card back cover"></span>
    </button>
  `;
}

/**
 * A face-down card in another player's hand, dealt in from the pile.
 * @param {{ seat: Seat, index: number, view: View }} props
 */
function DealtBack({ seat, index, view }) {
  const ref = useDealt(seat, index, view);
  return html`<span ref=${ref} class="card back"></span>`;
}

/**
 * Flies a card into a hand from the pile when it first appears. In the opening
 * deal, cards go out one at a time round the table from the first player; after
 * a trick, the draws wait for it to be collected, then go winner first.
 * A card with a cover (the viewer's own) travels face down and shows its face
 * only on landing, so it is never seen before it is in the hand.
 * @param {Seat} seat
 * @param {number} index The card's place in the hand, which in the opening deal is its round.
 * @param {View} view
 */
function useDealt(seat, index, view) {
  const ref = useRef(/** @type {HTMLElement | null} */ (null));
  useLayoutEffect(() => {
    if (!ref.current) return;
    // At the deal, the first player has the turn; after a trick, its winner does.
    const order = (seat - view.turn + view.players) % view.players;
    const delay =
      view.version === 0 ? (index * view.players + order) * DEAL_STEP_MS : COLLECTED_MS + order * DEAL_STEP_MS;
    // Dealt from the top of the pile. The last draw empties it, and the pile leaves
    // the table: those cards come from the middle.
    const from = rectOf('.pile .stack .card:last-child') ?? rectOf('.center');
    flyIn(ref.current, from, delay);
    if (from && !reducedMotion()) {
      ref.current
        .querySelector('.cover')
        ?.animate([{ opacity: 1 }, { opacity: 1 }], { duration: FLIGHT_MS, delay, fill: 'backwards' });
    }
  }, []);
  return ref;
}

/**
 * Whose turn it is or, at the end, the result.
 * @param {{ view: View }} props
 */
function Status({ view }) {
  if (view.result === null) {
    // Whose turn it is shows on the table, as that player's hand lifts; it is
    // spelled out only for screen readers.
    const turn = view.turn === view.seat ? 'Your turn' : `${nameOf(view.turn, view)}'s turn`;
    return html`<p class="status"><span class="sr-only">${turn}</span></p>`;
  }
  const { scores, winner } = view.result;
  const mine = view.seat % 2;
  const team = view.players === 4;
  const outcome =
    winner === 'draw' ? 'Draw' : winner === mine ? `${team ? 'Your team' : 'You'} won` : `${team ? 'Their team' : 'Opponent'} won`;
  return html`<p class="status">${outcome}, ${scores[mine]} to ${scores[1 - mine]}</p>`;
}

/**
 * A face-up card. Like a real card, its rank and suit sit in two opposite corners,
 * so it stays readable when another card covers part of it.
 * @param {{ card: CardData }} props
 */
function Card({ card }) {
  const red = card.suit === '♥' || card.suit === '♦';
  const index = html`${card.rank}<br />${card.suit}`;
  return html`
    <span class="card ${red ? 'red' : ''}" aria-label="${card.rank}${card.suit}">
      <span class="index">${index}</span>
      <span class="pip">${card.suit}</span>
      <span class="index flip">${index}</span>
    </span>
  `;
}

/**
 * Where a seat sits on screen, relative to the viewer at the bottom. Play passes
 * to the right, so with 4 players the next seat is on the right and the partner on top.
 * @param {Seat} seat
 * @param {View} view
 * @returns {'bottom' | 'right' | 'top' | 'left'}
 */
function position(seat, view) {
  const offset = (seat - view.seat + view.players) % view.players;
  if (view.players === 2) return offset === 0 ? 'bottom' : 'top';
  return /** @type {const} */ (['bottom', 'right', 'top', 'left'])[offset];
}

/**
 * @param {Seat} seat
 * @param {View} view
 * @returns {string}
 */
function nameOf(seat, view) {
  if (seat === view.seat) return 'You';
  if (view.players === 4 && seat % 2 === view.seat % 2) return 'Partner';
  return 'Opponent';
}

/** Timings shared by the animations, in milliseconds. */
const FLIGHT_MS = 450;
/** How long a finished trick stays in the middle before it is collected. */
const COLLECT_DELAY_MS = 900;
/** When a collected trick reaches its pile, and players then start drawing. */
const COLLECTED_MS = COLLECT_DELAY_MS + FLIGHT_MS;
/** Time between cards when dealing. */
const DEAL_STEP_MS = 120;
const EASING = 'cubic-bezier(0.2, 0.7, 0.3, 1)';

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * How long until the animations for this view have finished: the opening deal,
 * a trick being collected and the draws after it, or a card landing.
 * @param {View} view
 * @returns {number} Milliseconds.
 */
export function settleTime(view) {
  if (reducedMotion()) return 0;
  const lastDeal = (view.players - 1) * DEAL_STEP_MS + FLIGHT_MS;
  if (view.version === 0) return (view.hand.length * view.players - 1) * DEAL_STEP_MS + FLIGHT_MS;
  // After a trick, hands are full again only if everyone drew.
  if (view.trick.length === 0) return COLLECTED_MS + (view.hand.length === 3 ? lastDeal : 0);
  return FLIGHT_MS;
}

/**
 * A translate() moving the centre of rect `b` to the centre of rect `a`.
 * @param {DOMRect} a
 * @param {DOMRect} b
 */
function offset(a, b) {
  const dx = a.left + a.width / 2 - (b.left + b.width / 2);
  const dy = a.top + a.height / 2 - (b.top + b.height / 2);
  return `translate(${dx}px, ${dy}px)`;
}

/**
 * The element's own CSS transform (such as a trick card's nudge and tilt), so a
 * flight can start or end exactly on it.
 * @param {HTMLElement} element
 */
const restingTransform = (element) => getComputedStyle(element).transform.replace('none', '');

/**
 * Raised above everything else while flying, so a card never passes under
 * others. It is part of each flight's keyframes rather than set on the element,
 * so overlapping flights (a card landing as its trick starts to be collected)
 * cannot undo each other, and cards at rest stack in the order they were played.
 */
const RAISED = 10;

/**
 * Flies an element in from `from` to where it rests. While waiting out the delay,
 * it is hidden, so a card yet to be dealt is still, as far as anyone can see, in the pile.
 * @param {HTMLElement} element
 * @param {DOMRect | undefined} from
 * @param {number} [delay]
 */
function flyIn(element, from, delay = 0) {
  if (!from || reducedMotion()) return;
  const rest = restingTransform(element);
  element.animate(
    [
      { transform: `${offset(from, element.getBoundingClientRect())} ${rest}`, zIndex: RAISED },
      { transform: rest || 'none', zIndex: RAISED },
    ],
    { duration: FLIGHT_MS, delay, easing: EASING, fill: 'backwards' },
  );
  if (delay > 0) element.animate([{ opacity: 0 }, { opacity: 0 }], { duration: delay });
}

/**
 * Flies an element from where it rests to `to`, where it vanishes.
 * @param {HTMLElement} element
 * @param {DOMRect | undefined} to
 * @param {number} [delay]
 */
function flyOut(element, to, delay = 0) {
  if (!to || reducedMotion()) return;
  const start = performance.now();
  // A trick's last card is still flying in when its collection starts, and mid-flight
  // its position and transform are the animated ones. Measure once it has landed,
  // then wait out whatever is left of the delay.
  Promise.all(element.getAnimations().map((a) => a.finished)).then(
    () => {
      const rest = restingTransform(element);
      element.animate(
        [
          { transform: rest || 'none', opacity: 1, zIndex: RAISED },
          { transform: `${offset(to, element.getBoundingClientRect())} ${rest}`, opacity: 0, zIndex: RAISED },
        ],
        { duration: FLIGHT_MS, delay: Math.max(0, delay - (performance.now() - start)), easing: EASING, fill: 'forwards' },
      );
    },
    () => {}, // The flight in was cancelled because the card left the page: nothing to collect.
  );
}

/**
 * @param {string} selector
 * @returns {DOMRect | undefined}
 */
const rectOf = (selector) => document.querySelector(selector)?.getBoundingClientRect();
