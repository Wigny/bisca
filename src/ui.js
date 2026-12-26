// @ts-check
// Renders one player's View and reports the card they choose. It never sees the
// Game, so the same code serves the local game and, later, networked players.
import { h } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import htm from 'htm';
import { trickWinner } from './rules.js';

/** @typedef {import('./rules.js').View} View */
/** @typedef {import('./rules.js').Play} Play */
/** @typedef {import('./rules.js').CardData} CardData */
/** @typedef {import('./rules.js').Seat} Seat */

const html = htm.bind(h);

/**
 * The whole table, as one player sees it.
 * @param {{ view: View, onPlay: (card: CardData) => void, onExchange: () => void }} props
 *   onExchange: in Bisca Capixaba, exchange the 2 of trumps for the trump card.
 */
export function Table({ view, onPlay, onExchange }) {
  const others = /** @type {Seat[]} */ (view.handCounts.map((_, seat) => seat)).filter((seat) => seat !== view.seat);
  // Where in the hand the viewer's last played card was, so it can fly from there.
  const playedFrom = useRef(/** @type {DOMRect | null} */ (null));
  return html`
    <main class="table">
      ${others.map((seat) => html`<${Seat} key=${seat} seat=${seat} view=${view} />`)}
      <${Center} view=${view} playedFrom=${playedFrom} onExchange=${onExchange} />
      <${Hand} view=${view} onPlay=${onPlay} playedFrom=${playedFrom} />
      <${Won} team=${0} view=${view} />
      <${Won} team=${1} view=${view} />
      <${Status} view=${view} />
    </main>
  `;
}

/** @typedef {import('preact').RefObject<DOMRect | null>} PlayedFrom */

/**
 * Another player: their name and one card per card they hold, face down but for
 * the viewer's partner while they show their hand.
 * @param {{ seat: Seat, view: View }} props
 */
function Seat({ seat, view }) {
  const count = view.handCounts[seat];
  const shown = (seat + 2) % 4 === view.seat ? view.partnerHand : null;
  // Cards this seat has received from the deck so far. Keying the hand by these
  // numbers makes a drawn card new (and animated), while a played one just goes.
  const received = (40 - view.pileSize) / view.players;
  return html`
    <section class="seat ${position(seat, view)} ${seat === view.turn && view.result === null ? 'turn' : ''}">
      <p>${nameOf(seat, view)}</p>
      <div class="cards">
        ${Array.from({ length: count }, (_, i) => html`<${DealtCard} key=${received - count + i} card=${shown?.[i]} seat=${seat} index=${i} view=${view} />`)}
      </div>
    </section>
  `;
}

/**
 * The trick in progress, stacked, next to the trump and the pile. A finished
 * trick stays until it is collected, with its winning card highlighted.
 * @param {{ view: View, playedFrom: PlayedFrom, onExchange: () => void }} props
 */
function Center({ view, playedFrom, onExchange }) {
  // Between tricks, the last one stays on the table until it is collected.
  const collecting = view.trick.length === 0 ? view.lastTrick : null;
  const plays = collecting ?? view.trick;
  // Every completed trick lies captured, so this counts them.
  const done = (view.wonCounts[0] + view.wonCounts[1]) / view.players;
  return html`
    <section class="center">
      <${Trick} key=${collecting ? done - 1 : done} plays=${plays} complete=${collecting !== null} view=${view} playedFrom=${playedFrom} />
      <${Stock} view=${view} onExchange=${onExchange} />
    </section>
  `;
}

/**
 * The cards of one trick, stacked as played. Keyed by its number, so every trick
 * is a new one. Once complete, its winning card stands out; after a pause, the
 * winner gathers the trick and it flies, as one, to their team's pile, where its
 * cards leave the table.
 * @param {{ plays: readonly Play[], complete: boolean, view: View, playedFrom: PlayedFrom }} props
 */
function Trick({ plays, complete, view, playedFrom }) {
  const ref = useRef(/** @type {HTMLDivElement | null} */ (null));
  const [collected, setCollected] = useState(false);
  const winner = complete ? trickWinner(plays, view.trumpSuit).seat : null;

  useLayoutEffect(() => {
    if (!ref.current || winner === null) return;
    const flight = flyOut(ref.current, rectOf(`.won.${pileSide(winner % 2, view)}`), COLLECT_DELAY_MS);
    if (!flight) return;
    flight.onfinish = () => setCollected(true);
    return () => flight.cancel();
  }, [winner]);

  return html`
    <div ref=${ref} class="trick">
      ${!collected &&
      plays.map(
        (play, i) => html`
          <${Played} key=${i} play=${play} view=${view} playedFrom=${playedFrom} winner=${play.seat === winner} />
        `,
      )}
    </div>
  `;
}

/**
 * A card in the trick. When first shown, it flies in from where it was played:
 * the spot in the viewer's hand, or another player's seat.
 * @param {{ play: Play, view: View, playedFrom: PlayedFrom, winner: boolean }} props
 */
function Played({ play, view, playedFrom, winner }) {
  const ref = useRef(/** @type {HTMLDivElement | null} */ (null));
  const side = position(play.seat, view);

  useLayoutEffect(() => {
    if (!ref.current) return;
    flyIn(ref.current, (play.seat === view.seat && playedFrom.current) || rectOf(`.seat.${side}`));
  }, []);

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
 * @param {{ class?: string, count: number, appearDelay?: number }} props
 *   appearDelay: new layers show only after this long, when their cards arrive.
 */
function Stack({ class: className = '', count, appearDelay = 0 }) {
  return html`
    <div class="stack ${className}">
      ${Array.from({ length: count }, (_, i) => html`<${Layer} key=${i} layer=${i} appearDelay=${appearDelay} />`)}
    </div>
  `;
}

/** @param {{ layer: number, appearDelay: number }} props */
function Layer({ layer, appearDelay }) {
  const ref = useRef(/** @type {HTMLSpanElement | null} */ (null));
  useLayoutEffect(() => {
    if (ref.current) holdFor(ref.current, { opacity: 0 }, appearDelay);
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
 * face-down pile on top of it, as tall as the cards left. With no trump card (a
 * knocked deal in Bisca Capixaba), the trump suit is marked on the felt where it
 * would lie. Once the last cards are drawn, the mark stays where the pile was.
 * @param {{ view: View, onExchange: () => void }} props
 */
function Stock({ view, onExchange }) {
  const suit = view.trumpSuit;
  if (view.pileSize === 0) {
    return html`
      <div class="stock">
        <div class="felt-mark" role="img" aria-label="Trump ${suit}" style=${{ '--appear': `${COLLECTED_MS}ms` }}>
          ${suit}
        </div>
      </div>
    `;
  }
  const trump = view.trumpCard;
  return html`
    <div class="stock">
      <div class="pile">
        ${trump
          ? html`<${TrumpCard} key=${trump.rank + trump.suit} card=${trump} view=${view} onExchange=${onExchange} />`
          : html`<span class="felt-mark" role="img" aria-label="Trump ${suit}">${suit}</span>`}
        <${Stack} count=${view.pileSize - (trump ? 1 : 0)} />
      </div>
    </div>
  `;
}

/**
 * The face-up trump card under the pile. In Bisca Capixaba, a player holding the 2
 * of trumps can take it in exchange, by clicking it; after an exchange, the 2
 * flies in from whoever made it.
 * @param {{ card: CardData, view: View, onExchange: () => void }} props
 */
function TrumpCard({ card, view, onExchange }) {
  const ref = useRef(/** @type {HTMLElement | null} */ (null));
  useLayoutEffect(() => {
    const by = view.match?.exchangedBy;
    if (ref.current && by != null) flyIn(ref.current, rectOf(`.seat.${position(by, view)}`));
  }, []);
  if (!view.canExchange) return html`<span ref=${ref} class="trump"><${Card} card=${card} /></span>`;
  return html`
    <button ref=${ref} class="trump exchange" title="Exchange your 2 of trumps for this card" onClick=${onExchange}>
      <${Card} card=${card} />
    </button>
  `;
}

/**
 * The viewer's own cards, playable on their turn. Records where a played card was,
 * so it can fly from there into the trick.
 * @param {{ view: View, onPlay: (card: CardData) => void, playedFrom: PlayedFrom }} props
 */
function Hand({ view, onPlay, playedFrom }) {
  const myTurn = view.turn === view.seat && view.result === null;
  return html`
    <section class="seat bottom ${myTurn ? 'turn' : ''}">
      ${view.hand.map(
        (card, index) => html`
          <${HandCard}
            key=${card.rank + card.suit}
            card=${card}
            index=${index}
            view=${view}
            disabled=${!myTurn || !view.playable.some((c) => c.equals(card))}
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
 * A card in another player's hand, dealt in from the pile: face down, unless they show it.
 * @param {{ card?: CardData, seat: Seat, index: number, view: View }} props
 */
function DealtCard({ card, seat, index, view }) {
  const ref = useDealt(seat, index, view);
  return html`
    <span ref=${ref} class="dealt">
      ${card && html`<${Card} card=${card} />`}
      <span class="card back ${card ? 'cover' : ''}"></span>
    </span>
  `;
}

/**
 * Flies a card into a hand from the pile when it first appears. In the opening
 * deal, cards go out one at a time round the table from the first player; after
 * a trick, the draws wait for it to be collected, then go winner first.
 * A card with a cover (the viewer's own, or one their partner shows them) travels face down and shows its face
 * only on landing, so it is never seen before it is in the hand.
 * @param {Seat} seat
 * @param {number} index The card's place in the hand, which in the opening deal is its round.
 * @param {View} view
 */
function useDealt(seat, index, view) {
  const ref = useRef(/** @type {HTMLElement | null} */ (null));
  useLayoutEffect(() => {
    if (!ref.current) return;
    // A card joins a hand in the opening deal, in the draws after a trick, or (in
    // Bisca Capixaba) as the trump card, exchanged for the 2 of trumps.
    const drawn = view.trick.length === 0 && view.lastTrick !== null;
    if (view.version > 0 && !drawn) {
      flyIn(ref.current, rectOf('.pile .trump'));
      return;
    }
    // At the deal, the first player has the turn; after a trick, its winner does.
    const order = (seat - view.turn + view.players) % view.players;
    const delay =
      view.version === 0 ? (index * view.players + order) * DEAL_STEP_MS : COLLECTED_MS + order * DEAL_STEP_MS;
    // Dealt from the top of the pile. The last draw takes the whole pile, so those
    // cards come from where it lay.
    const from = rectOf('.pile .stack .card:last-child') ?? rectOf('.stock');
    // Until its turn to be dealt, the card is still, as far as anyone can see, in the pile.
    holdFor(ref.current, { opacity: 0 }, delay);
    flyIn(ref.current, from, delay);
    const cover = ref.current.querySelector('.cover');
    if (cover) holdFor(cover, { opacity: 1 }, delay + FLIGHT_MS);
  }, []);
  return ref;
}

/**
 * Whose turn it is or, at the end, the result.
 * @param {{ view: View }} props
 */
function Status({ view }) {
  if (view.match) return html`<${MatchStatus} view=${view} match=${view.match} />`;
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

/** @type {Record<import('./capixaba.js').AwardKind, string>} */
const AWARD_NAMES = {
  game: 'Game',
  capote: 'Capote',
  all: 'All the points',
  heley: 'Heley',
  heleyDeRoda: 'Heley de Roda',
  heleyDeParceiros: 'Heley de Parceiros',
  rodarO7: 'Rodar o 7',
};

/**
 * In Bisca Capixaba: the match score and the latest game points scored and, at
 * the end, the deal's card points or the match's winner.
 * @param {{ view: View, match: import('./capixaba.js').MatchView }} props
 */
function MatchStatus({ view, match }) {
  const mine = view.seat % 2;
  const award = match.awards.at(-1);
  const scored = award && `${AWARD_NAMES[award.kind]}: ${award.team === mine ? 'your team' : 'their team'} +${award.points}`;
  const score = `${match.points[mine]} to ${match.points[1 - mine]}`;
  const turn = view.turn === view.seat ? 'Your turn' : `${nameOf(view.turn, view)}'s turn`;
  if (match.winner !== null) {
    return html`<p class="status">${scored} · ${match.winner === mine ? 'Your' : 'Their'} team won the match, ${score}</p>`;
  }
  if (view.result) {
    const [us, them] = [view.result.scores[mine], view.result.scores[1 - mine]];
    return html`<p class="status">Deal ${us} to ${them}${scored ? ` · ${scored}` : ''} · Match ${score}</p>`;
  }
  // The only card that may be played is the 7 of trumps: say why.
  const forced = view.turn === view.seat && view.playable.length < view.hand.length;
  return html`
    <p class="status">
      <span class="sr-only">${turn}. </span>Match ${score}${scored ? ` · ${scored}` : ''}
      ${forced && ' · The 7 of trumps cannot be your last card'}
    </p>
  `;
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
 * Resolves once the table is still: every animation started so far (dealing,
 * a card landing, a trick being collected) has finished or been cancelled.
 * Call it after a render, once the animations for the new view have started.
 * @returns {Promise<unknown>}
 */
export function settled() {
  return Promise.allSettled(document.getAnimations().map((a) => a.finished));
}

/**
 * A `translate` value moving the centre of rect `b` to the centre of rect `a`.
 * @param {DOMRect} a
 * @param {DOMRect} b
 */
function offset(a, b) {
  const dx = a.left + a.width / 2 - (b.left + b.width / 2);
  const dy = a.top + a.height / 2 - (b.top + b.height / 2);
  return `${dx}px ${dy}px`;
}

/** Raised above everything else while flying, so a card never passes under others. */
const RAISED = 10;

/**
 * Flights are offsets added to where an element rests (`composite: 'add'`), so
 * they never override its own placement: a trick card's nudge and tilt, a hand
 * lifted on its turn, or the flight of the trick it lies in.
 * @param {number} delay
 * @param {FillMode} fill
 * @returns {KeyframeAnimationOptions}
 */
const flightTiming = (delay, fill) => ({ duration: FLIGHT_MS, delay, easing: EASING, fill, composite: 'add' });

/**
 * Flies an element in from `from` to where it rests. Call it when the element is
 * first placed, before anything animates it, so its measured place is its resting one.
 * @param {HTMLElement} element
 * @param {DOMRect | undefined} from
 * @param {number} [delay]
 */
function flyIn(element, from, delay = 0) {
  if (!from || reducedMotion()) return;
  const start = offset(from, element.getBoundingClientRect());
  element.animate(
    [
      { translate: start, zIndex: RAISED },
      { translate: '0px 0px', zIndex: RAISED },
    ],
    flightTiming(delay, 'backwards'),
  );
}

/**
 * Flies an element from where it rests to `to`, where it stays.
 * @param {HTMLElement} element
 * @param {DOMRect | undefined} to
 * @param {number} [delay]
 * @returns {Animation | undefined}
 */
function flyOut(element, to, delay = 0) {
  if (!to || reducedMotion()) return;
  const end = offset(to, element.getBoundingClientRect());
  return element.animate(
    [
      { translate: '0px 0px', zIndex: RAISED },
      { translate: end, zIndex: RAISED },
    ],
    flightTiming(delay, 'forwards'),
  );
}

/**
 * Holds a style on an element for a while, then lets its own style return: such
 * as keeping a card hidden until it is dealt.
 * @param {Element} element
 * @param {Keyframe} style
 * @param {number} duration
 */
function holdFor(element, style, duration) {
  if (duration > 0 && !reducedMotion()) element.animate([style, style], { duration });
}

/**
 * @param {string} selector
 * @returns {DOMRect | undefined}
 */
const rectOf = (selector) => document.querySelector(selector)?.getBoundingClientRect();
