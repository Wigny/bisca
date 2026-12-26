// @ts-check
// Renders one player's View and reports the card they choose. It never sees the
// Game, so the same code serves the local game and, later, networked players.
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { MATCH_TARGET } from './mineira.js';
import { t } from './i18n.js';
import { trickWinner } from './rules.js';

/** @typedef {import('./rules.js').View} View */
/** @typedef {import('./rules.js').Play} Play */
/** @typedef {import('./rules.js').CardData} CardData */
/** @typedef {import('./rules.js').Seat} Seat */
/** @typedef {import('./mineira.js').MatchView} MatchView */
/** @typedef {readonly (string | null)[]} Names By seat; null for a bot. */
/** @typedef {{ seat: Seat, players: number }} Viewer Whose view of the table it is, and how many play. */

/**
 * The whole table, as one player sees it.
 * @param {{ view: View, names: Names, onPlay: (card: CardData) => void, onExchange: () => void, next: unknown }} props
 *   onExchange: in Bisca Mineira, exchange the 2 of trumps for the trump card.
 *   next: what to show once the game is over, to go on: a button.
 */
export function Table({ view, names, onPlay, onExchange, next }) {
  const others = /** @type {Seat[]} */ (view.handCounts.map((_, seat) => seat)).filter((seat) => seat !== view.seat);
  // How the viewer's last played card lay in the hand, so it can fly from there.
  const playedFrom = useRef(/** @type {DOMMatrix | null} */ (null));
  return (
    <main class="table">
      <Scene>
        {others.map((seat) => (
          <Seat key={seat} seat={seat} view={view} names={names} />
        ))}
        <Center view={view} playedFrom={playedFrom} onExchange={onExchange} />
        <Hand view={view} onPlay={onPlay} playedFrom={playedFrom} />
        <Won team={0} view={view} />
        <Won team={1} view={view} />
      </Scene>
      <Status view={view} names={names} />
      {view.match && <Scoreboard view={view} match={view.match} />}
      {view.result && (view.match ? <Summary view={view} match={view.match} next={next} /> : next)}
    </main>
  );
}

/**
 * The table top in perspective, with everything that lies or stands on it. What
 * is only to be read (status, scores) goes outside, flat on the screen.
 * @param {{ children?: import('preact').ComponentChildren }} props
 */
function Scene({ children }) {
  return (
    <div class="scene">
      <div class="surface">
        <div class="felt"></div>
        {children}
      </div>
    </div>
  );
}

/**
 * The table before a deal of Bisca Mineira, laid out as Table, so that the cards
 * are then dealt from the same pile. The player after the dealer cuts the deck,
 * and the dealer turns up the trump card; or knocks on it, and hearts are trumps.
 * @param {object} props
 * @param {Seat} props.seat The viewer's.
 * @param {Seat} props.cutter
 * @param {Seat} props.dealer
 * @param {[number, number]} props.points
 * @param {Names} props.names
 * @param {(cut: boolean) => void} props.onCut
 */
export function UndealtTable({ seat: viewer, cutter, dealer, points, names, onCut }) {
  const view = { seat: viewer, players: 4 };
  const mine = cutter === viewer;
  const seats = /** @type {Seat[]} */ ([0, 1, 2, 3]);
  return (
    <main class="table undealt">
      <Scene>
        {seats.map((seat) => (
          <section key={seat} class={`seat ${position(seat, view)} ${seat === cutter ? 'turn' : ''}`}>
            {seat !== viewer && <p>{nameOf(seat, view, names)}</p>}
            <div class="cards"></div>
            {seat === dealer && <span class="dealer">{t('dealer')}</span>}
          </section>
        ))}
        <section class="center">
          <div class="trick"></div>
          <div class="stock">
            <div class={`pile ${mine ? 'choice' : ''}`}>
              <Stack count={40} />
              {mine && (
                <div class="cut-options" role="group" aria-label={t('cutOrKnock')}>
                  <button title={t('cutExplained')} onClick={() => onCut(true)}>
                    {t('cut')}
                  </button>
                  <button title={t('cutExplained')} onClick={() => onCut(false)}>
                    {t('knock')}
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>
        <Stack class="won mine" count={0} />
        <Stack class="won theirs" count={0} />
      </Scene>
      <p class="status">{!mine && t('cutting', { name: nameOf(cutter, view, names) })}</p>
      <Scoreboard view={view} match={{ points }} />
    </main>
  );
}

/** @typedef {import('preact').RefObject<DOMMatrix | null>} PlayedFrom */

/**
 * Another player: their name and one card per card they hold, face down but for
 * the viewer's partner while they show their hand.
 * @param {{ seat: Seat, view: View, names: Names }} props
 */
function Seat({ seat, view, names }) {
  const count = view.handCounts[seat];
  const shown = (seat + 2) % 4 === view.seat ? view.partnerHand : null;
  // Cards this seat has received from the deck so far. Keying the hand by these
  // numbers makes a drawn card new (and animated), while a played one just goes.
  const received = (40 - view.pileSize) / view.players;
  const turn = seat === view.turn && view.result === null;
  // With two players, an answer to the viewer's lead usually comes at once, and
  // marking whose turn it is would only flash: it waits, in case they take longer.
  const answering = turn && view.players === 2 && view.trick.length > 0;
  return (
    <section class={`seat ${position(seat, view)} ${turn ? 'turn' : ''} ${answering ? 'answering' : ''}`}>
      <p>{nameOf(seat, view, names)}</p>
      <div class="cards">
        {Array.from({ length: count }, (_, i) => (
          <DealtCard key={received - count + i} card={shown?.[i]} seat={seat} index={i} count={count} view={view} />
        ))}
      </div>
      <DealerTag seat={seat} view={view} />
    </section>
  );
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
  return (
    <section class="center">
      <Trick
        key={collecting ? done - 1 : done}
        plays={plays}
        complete={collecting !== null}
        view={view}
        playedFrom={playedFrom}
      />
      <Stock view={view} onExchange={onExchange} />
    </section>
  );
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
    const flight = flyOut(ref.current, turnedOver(poseOf(`.won.${pileSide(winner % 2, view)}`)), COLLECT_DELAY_MS);
    if (!flight) return;
    flight.onfinish = () => setCollected(true);
    return () => flight.cancel();
  }, [winner]);

  return (
    <div ref={ref} class="trick">
      {!collected &&
        plays.map((play, i) => (
          <Played key={i} play={play} view={view} playedFrom={playedFrom} winner={play.seat === winner} />
        ))}
    </div>
  );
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
    flyIn(ref.current, (play.seat === view.seat && playedFrom.current) || handPose(play.seat, view));
  }, []);

  return (
    <div ref={ref} class={`play ${side} ${winner ? 'winner' : ''}`}>
      <Card card={play.card} />
      <Reverse />
    </div>
  );
}

/**
 * A team's captured cards, face down, growing without revealing points.
 * @param {{ team: 0 | 1, view: View }} props
 */
function Won({ team, view }) {
  return <Stack class={`won ${pileSide(team, view)}`} count={view.wonCounts[team]} appearDelay={COLLECTED_MS} />;
}

/**
 * A face-down stack, one layer per card, so its size shows only as its height.
 * @param {{ class?: string, count: number, appearDelay?: number }} props
 *   appearDelay: new layers show only after this long, when their cards arrive.
 */
function Stack({ class: className = '', count, appearDelay = 0 }) {
  return (
    <div class={`stack ${className}`}>
      {Array.from({ length: count }, (_, i) => (
        <Layer key={i} layer={i} appearDelay={appearDelay} />
      ))}
    </div>
  );
}

/** @param {{ layer: number, appearDelay: number }} props */
function Layer({ layer, appearDelay }) {
  const ref = useRef(/** @type {HTMLSpanElement | null} */ (null));
  useLayoutEffect(() => {
    if (ref.current) holdFor(ref.current, { opacity: 0 }, appearDelay);
  }, []);
  return <span ref={ref} class="card back" style={{ '--layer': layer }}></span>;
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
 * knocked deal in Bisca Mineira), the trump suit is marked on the felt where it
 * would lie. Once the last cards are drawn, the mark stays where the pile was.
 * @param {{ view: View, onExchange: () => void }} props
 */
function Stock({ view, onExchange }) {
  const suit = view.trumpSuit;
  if (view.pileSize === 0) {
    return (
      <div class="stock">
        <div class="felt-mark" role="img" aria-label={t('trump', { suit })} style={{ '--appear': `${COLLECTED_MS}ms` }}>
          {suit}
        </div>
      </div>
    );
  }
  const trump = view.trumpCard;
  return (
    <div class="stock">
      <div class="pile">
        {trump ? (
          <TrumpCard key={trump.rank + trump.suit} card={trump} view={view} onExchange={onExchange} />
        ) : (
          <span class="felt-mark" role="img" aria-label={t('trump', { suit })}>
            {suit}
          </span>
        )}
        <Stack count={view.pileSize - (trump ? 1 : 0)} />
      </div>
    </div>
  );
}

/**
 * The face-up trump card under the pile. In Bisca Mineira, a player holding the 2
 * of trumps can take it in exchange, by clicking it; after an exchange, the 2
 * flies in from whoever made it.
 * @param {{ card: CardData, view: View, onExchange: () => void }} props
 */
function TrumpCard({ card, view, onExchange }) {
  const ref = useRef(/** @type {HTMLElement | null} */ (null));
  useLayoutEffect(() => {
    const by = view.match?.exchangedBy;
    if (ref.current && by != null) flyIn(ref.current, handPose(by, view));
  }, []);
  return (
    <span ref={ref} class="trump">
      {view.canExchange ? (
        <button class="exchange" title={t('exchange')} onClick={onExchange}>
          <Card card={card} />
        </button>
      ) : (
        <Card card={card} />
      )}
      <Reverse />
    </span>
  );
}

/**
 * The viewer's own cards, playable on their turn. Records where a played card was,
 * so it can fly from there into the trick.
 * @param {{ view: View, onPlay: (card: CardData) => void, playedFrom: PlayedFrom }} props
 */
function Hand({ view, onPlay, playedFrom }) {
  const myTurn = view.turn === view.seat && view.result === null;
  return (
    <section class={`seat bottom ${myTurn ? 'turn' : ''}`}>
      <div class="cards">
        {view.hand.map((card, index) => (
          <HandCard
            key={card.rank + card.suit}
            card={card}
            index={index}
            count={view.hand.length}
            view={view}
            disabled={!myTurn || !view.playable.some((c) => c.equals(card))}
            onPlay={(/** @type {DOMMatrix} */ from) => {
              playedFrom.current = from;
              onPlay(card);
            }}
          />
        ))}
      </div>
      <DealerTag seat={view.seat} view={view} />
    </section>
  );
}

/**
 * Marks the dealer's hand, while they have cards.
 * @param {{ seat: Seat, view: View }} props
 */
function DealerTag({ seat, view }) {
  if (seat !== view.dealer || view.handCounts[seat] === 0) return null;
  return <span class="dealer">{t('dealer')}</span>;
}

/**
 * One of the viewer's cards: dealt in from the pile, and reporting how it lay when played.
 * @param {{ card: CardData, index: number, count: number, view: View, disabled: boolean, onPlay: (from: DOMMatrix) => void }} props
 */
function HandCard({ card, index, count, view, disabled, onPlay }) {
  const ref = useDealt(view.seat, index, view, true);
  const play = () => {
    const from = poseOf(ref.current?.querySelector('.card'));
    if (from) onPlay(from);
  };
  return (
    <span ref={ref} class="dealt" style={fanned(index, count)}>
      <button class="play-card" disabled={disabled} onClick={play}>
        <Card card={card} />
      </button>
      <Reverse />
    </span>
  );
}

/**
 * A card in another player's hand, dealt in from the pile: its back to the viewer, unless they show it.
 * @param {{ card?: CardData, seat: Seat, index: number, count: number, view: View }} props
 */
function DealtCard({ card, seat, index, count, view }) {
  const ref = useDealt(seat, index, view, card !== undefined);
  return (
    <span ref={ref} class="dealt" style={fanned(index, count)}>
      {card ? (
        <>
          <Card card={card} />
          <Reverse />
        </>
      ) : (
        <span class="card back"></span>
      )}
    </span>
  );
}

/**
 * A card's place in a hand, for the style sheet to fan it out: its order, and how
 * many cards it is from the middle.
 * @param {number} index
 * @param {number} count
 */
const fanned = (index, count) => ({ '--i': index, '--from-middle': index - (count - 1) / 2 });

/**
 * Flies a card into a hand from the pile when it first appears. In the opening
 * deal, cards go out one at a time round the table from the first player; after
 * a trick, the draws wait for it to be collected, then go winner first.
 * A card leaves the pile face down, and turns to the viewer on its way if they may see it.
 * @param {Seat} seat
 * @param {number} index The card's place in the hand, which in the opening deal is its round.
 * @param {View} view
 * @param {boolean} faceUp Whether the viewer sees its face once in the hand.
 */
function useDealt(seat, index, view, faceUp) {
  const ref = useRef(/** @type {HTMLElement | null} */ (null));
  useLayoutEffect(() => {
    if (!ref.current) return;
    // A card joins a hand in the opening deal, in the draws after a trick, or (in
    // Bisca Mineira) as the trump card, exchanged for the 2 of trumps.
    const drawn = view.trick.length === 0 && view.lastTrick !== null;
    if (view.version > 0 && !drawn) {
      const trump = poseOf('.pile .trump');
      flyIn(ref.current, faceUp ? trump : turnedOver(trump));
      return;
    }
    // At the deal, the first player has the turn; after a trick, its winner does.
    const order = (seat - view.turn + view.players) % view.players;
    const delay =
      view.version === 0 ? (index * view.players + order) * DEAL_STEP_MS : COLLECTED_MS + order * DEAL_STEP_MS;
    // Dealt from the top of the pile. The last draw takes the whole pile, so those
    // cards come from where it lay.
    const from = poseOf('.pile .stack .card:last-child') ?? poseOf('.stock');
    // Until its turn to be dealt, the card is still, as far as anyone can see, in the pile.
    holdFor(ref.current, { opacity: 0 }, delay);
    flyIn(ref.current, faceUp ? turnedOver(from) : from, delay);
  }, []);
  return ref;
}

/**
 * Whose turn it is or, at the end, the result.
 * @param {{ view: View, names: Names }} props
 */
function Status({ view, names }) {
  if (view.match) return <MatchStatus view={view} names={names} match={view.match} />;
  if (view.result === null) {
    // Whose turn it is shows on the table, as that player's hand lifts; it is
    // spelled out only for screen readers.
    return (
      <p class="status">
        <span class="sr-only">{turnOf(view, names)}</span>
      </p>
    );
  }
  const { scores, winner } = view.result;
  const mine = view.seat % 2;
  const name = names[1 - mine];
  const outcome = winner === 'draw' ? 'draw' : winner === mine ? 'youWon' : name ? 'playerWon' : 'opponentWon';
  return <p class="status">{t(outcome, { name: name ?? '', mine: scores[mine], theirs: scores[1 - mine] })}</p>;
}

/**
 * In Bisca Mineira: the latest game points scored, and why a card may not be
 * played now. The match score has its own board, and the end of a deal its summary.
 * @param {{ view: View, names: Names, match: MatchView }} props
 */
function MatchStatus({ view, names, match }) {
  if (view.result) return <p class="status"></p>;
  const award = match.awards.at(-1);
  const scored =
    award &&
    t(award.team === view.seat % 2 ? 'awardMine' : 'awardTheirs', { award: t(award.kind), points: award.points });
  // The Ace or 7 of trumps may not be played now: say why.
  const card = view.turn === view.seat && view.playable.length > 0 && view.hand.find((c) => !view.playable.some((p) => p.equals(c)));
  const blocked = card && t(card.rank === 'A' ? 'aceBlocked' : 'sevenBlocked');
  return (
    <p class="status">
      <span class="sr-only">{turnOf(view, names)}. </span>
      {[scored, blocked].filter(Boolean).join(' · ')}
    </p>
  );
}

/**
 * The match score in Bisca Mineira, always in view.
 * @param {{ view: Viewer, match: Pick<MatchView, 'points'> }} props
 */
function Scoreboard({ view, match }) {
  const mine = view.seat % 2;
  return (
    <table class="scoreboard">
      <caption>{t('upTo', { target: MATCH_TARGET })}</caption>
      <tbody>
        <tr>
          <th scope="row">{t('us')}</th>
          <td>{match.points[mine]}</td>
        </tr>
        <tr>
          <th scope="row">{t('them')}</th>
          <td>{match.points[1 - mine]}</td>
        </tr>
      </tbody>
    </table>
  );
}

/**
 * The end of a deal in Bisca Mineira: who won, the card points, everything that
 * scored game points, and the match score they lead to. It shows once the last
 * trick is collected.
 * @param {{ view: View, match: MatchView, next: unknown }} props
 *   next: what to show under it, to go on.
 */
function Summary({ view, match, next }) {
  const { scores } = /** @type {NonNullable<View['result']>} */ (view.result);
  const mine = view.seat % 2;
  // A relo can win the match with cards still to play: then the deal has no winner.
  const finished = view.handCounts.every((count) => count === 0);
  const title =
    match.winner !== null
      ? match.winner === mine ? 'matchWon' : 'matchLost'
      : scores[0] === scores[1] ? 'dealDrawn' : scores[mine] > scores[1 - mine] ? 'dealWon' : 'dealLost';
  return (
    <section class="summary" role="status" style={{ '--appear': `${COLLECTED_MS}ms` }}>
      <h2>{t(title)}</h2>
      <table>
        <thead>
          <tr>
            <td></td>
            <th scope="col">{t('us')}</th>
            <th scope="col">{t('them')}</th>
          </tr>
        </thead>
        <tbody>
          {finished && (
            <tr>
              <th scope="row">{t('cardPoints')}</th>
              <td>{scores[mine]}</td>
              <td>{scores[1 - mine]}</td>
            </tr>
          )}
          {match.awards.map(({ team, kind, points }) => (
            <tr>
              <th scope="row">{t(kind)}</th>
              <td>{team === mine ? `+${points}` : ''}</td>
              <td>{team === mine ? '' : `+${points}`}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">{t('matchScore', { target: MATCH_TARGET })}</th>
            <td>{match.points[mine]}</td>
            <td>{match.points[1 - mine]}</td>
          </tr>
        </tfoot>
      </table>
      {next}
    </section>
  );
}

/**
 * A face-up card. Like a real card, its rank and suit sit in two opposite corners,
 * so it stays readable when another card covers part of it.
 * @param {{ card: CardData }} props
 */
function Card({ card }) {
  const red = card.suit === '♥' || card.suit === '♦';
  const index = (
    <>
      {card.rank}
      <br />
      {card.suit}
    </>
  );
  return (
    <span class={`card ${red ? 'red' : ''}`} aria-label={`${card.rank}${card.suit}`}>
      <span class="index">{index}</span>
      <span class="pip">{card.suit}</span>
      <span class="index flip">{index}</span>
    </span>
  );
}

/** The back of a card whose face shows, seen while the card turns over in flight. */
function Reverse() {
  return <span class="card back reverse"></span>;
}

/**
 * Where a seat sits on screen, relative to the viewer at the bottom. Play passes
 * to the right, so with 4 players the next seat is on the right and the partner on top.
 * @param {Seat} seat
 * @param {Viewer} view
 * @returns {'bottom' | 'right' | 'top' | 'left'}
 */
function position(seat, view) {
  const offset = (seat - view.seat + view.players) % view.players;
  if (view.players === 2) return offset === 0 ? 'bottom' : 'top';
  return /** @type {const} */ (['bottom', 'right', 'top', 'left'])[offset];
}

/**
 * @param {Seat} seat Another player's.
 * @param {Viewer} view
 */
const isPartner = (seat, view) => view.players === 4 && seat % 2 === view.seat % 2;

/**
 * A person's name or, for a bot, what it is to the viewer.
 * @param {Seat} seat Another player's.
 * @param {Viewer} view
 * @param {Names} names
 */
const nameOf = (seat, view, names) => names[seat] ?? t(isPartner(seat, view) ? 'partner' : 'opponent');

/**
 * @param {View} view
 * @param {Names} names
 */
function turnOf(view, names) {
  if (view.turn === view.seat) return t('turnYou');
  const name = names[view.turn];
  if (name) return t('turnOf', { name });
  return t(isPartner(view.turn, view) ? 'turnPartner' : 'turnOpponent');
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
 * a card landing, a trick being collected) has finished or been cancelled. CSS
 * transitions, which only mark whose turn it is, do not count.
 * Call it after a render, once the animations for the new view have started.
 * @returns {Promise<unknown>}
 */
export function settled() {
  const moving = document.getAnimations().filter((a) => !(a instanceof CSSTransition));
  return Promise.allSettled(moving.map((a) => a.finished));
}

/**
 * How an element lies in the scene: a matrix from its own coordinates, with the
 * origin at its centre, to those of the table top. It is worked out from the layout,
 * as the browser only tells where things end up on the screen, after the perspective.
 * Every element from it up to the surface must be positioned, to be found by
 * offsetParent, and use only `transform` and `translate`.
 * @param {string | Element | null | undefined} target An element, or a selector for it.
 * @returns {DOMMatrix | undefined}
 */
function poseOf(target) {
  const element = typeof target === 'string' ? document.querySelector(target) : target;
  if (!(element instanceof HTMLElement)) return;
  let pose = new DOMMatrix().translate(element.offsetWidth / 2, element.offsetHeight / 2);
  for (
    let node = /** @type {Element | null} */ (element);
    node instanceof HTMLElement && !node.matches('.surface');
    node = node.offsetParent
  ) {
    const { transform, transformOrigin, translate } = getComputedStyle(node);
    const [ox, oy] = transformOrigin.split(' ').map(parseFloat);
    const [x, y = 0, z = 0] = translate === 'none' ? [0] : translate.split(' ').map(parseFloat);
    pose = new DOMMatrix()
      .translate(node.offsetLeft + ox + x, node.offsetTop + oy + y, z)
      .multiply(new DOMMatrix(transform))
      .translate(-ox, -oy)
      .multiply(pose);
  }
  return pose;
}

/**
 * The same place with the other side up: where a card showing its face lies face down.
 * @param {DOMMatrix | undefined} pose
 */
const turnedOver = (pose) => pose?.rotate(0, 180, 0);

/**
 * How a card shows in the middle of another player's hand, whether or not any are left there.
 * @param {Seat} seat
 * @param {View} view
 */
function handPose(seat, view) {
  const hand = poseOf(`.seat.${position(seat, view)} .cards`);
  // The hand is a point at the foot of its cards, so their middle is half a card up. The trick is as large as a card.
  const height = document.querySelector('.trick')?.clientHeight ?? 0;
  const pose = hand?.translate(0, -height / 2);
  return seat === view.seat || (isPartner(seat, view) && view.partnerHand) ? pose : turnedOver(pose);
}

/**
 * Flies an element from one pose to another, in an arc over the table, so that it
 * has room to turn over. Both movements are added to how the element rests
 * (`composite: 'add'`), so they never override its own placement: a trick card's
 * nudge and tilt, its place in the fan of a hand, or the flight of the trick it lies in.
 * @param {HTMLElement} element
 * @param {DOMMatrix} from Relative to how it rests, as is `to`.
 * @param {DOMMatrix} to
 * @param {number} delay
 * @param {FillMode} fill
 * @returns {Animation}
 */
function fly(element, from, to, delay, fill) {
  /** @type {KeyframeAnimationOptions} */
  const timing = { duration: FLIGHT_MS, delay, easing: EASING, fill, composite: 'add' };
  const height = `0px 0px ${element.offsetWidth * 0.8}px`;
  element.animate([{ translate: '0px 0px 0px' }, { translate: height }, { translate: '0px 0px 0px' }], timing);
  return element.animate([{ transform: from.toString() }, { transform: to.toString() }], timing);
}

/**
 * Flies an element in from `from` to where it rests. Call it when the element is
 * first placed, before anything animates it, so its measured pose is its resting one.
 * @param {HTMLElement} element
 * @param {DOMMatrix | undefined} from
 * @param {number} [delay]
 */
function flyIn(element, from, delay = 0) {
  const rest = poseOf(element);
  if (!from || !rest || reducedMotion()) return;
  fly(element, rest.inverse().multiply(from), new DOMMatrix(), delay, 'backwards');
}

/**
 * Flies an element from where it rests to `to`, where it stays.
 * @param {HTMLElement} element
 * @param {DOMMatrix | undefined} to
 * @param {number} [delay]
 * @returns {Animation | undefined}
 */
function flyOut(element, to, delay = 0) {
  const rest = poseOf(element);
  if (!to || !rest || reducedMotion()) return;
  return fly(element, new DOMMatrix(), rest.inverse().multiply(to), delay, 'forwards');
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
