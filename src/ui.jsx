// @ts-check
// Renders one player's View and reports the card they choose. It never sees the
// Game, so the same code serves the local game and, later, networked players.
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { MATCH_TARGET } from './mineira.js';
import { t } from './i18n.js';
import { gamesWon, trickWinner } from './rules.js';
import { thrown } from './throw.js';

/** @typedef {import('./rules.js').View} View */
/** @typedef {import('./rules.js').Play} Play */
/** @typedef {import('./rules.js').CardData} CardData */
/** @typedef {import('./rules.js').Seat} Seat */
/** @typedef {import('./mineira.js').MatchView} MatchView */
/** @typedef {readonly (string | null)[]} Names By seat; null for a bot. */
/** @typedef {(card: import('./rules.js').Card) => import('./coach.js').Hint | null} HintFor */
/** @typedef {{ seat: Seat, players: number }} Viewer Whose view of the table it is, and how many play. */

/**
 * The whole table, as one player sees it.
 * @param {{ view: View, names: Names, onPlay: (card: CardData) => void, onExchange: () => void, next: unknown, gamesBefore?: [number, number], hintFor?: HintFor }} props
 *   onExchange: exchange the 2 of trumps for the trump card.
 *   next: what to show once the game is over, to go on: a button.
 *   gamesBefore: in Bisca for 2, the games won by each before this one, if they are counted.
 *   hintFor: for who is learning, what each of their cards would do.
 */
export function Table({ view: latest, names, onPlay, onExchange, next, gamesBefore, hintFor }) {
  const view = useDealing(latest);
  const others = /** @type {Seat[]} */ (view.handCounts.map((_, seat) => seat)).filter((seat) => seat !== view.seat);
  const memory = useRef(/** @type {Memory} */ ({ opened: view.version, left: new Map() })).current;
  // A card that the viewer tried to play though they may not now, until the next move.
  const [tried, setTried] = useState(/** @type {{ card: CardData, version: number } | null} */ (null));
  const blocked = tried?.version === view.version ? tried.card : null;
  return (
    <main class="table">
      <Scene
        won={
          <>
            <Won team={0} view={view} />
            <Won team={1} view={view} />
          </>
        }
        labels={others.map((seat) => (
          <Name key={seat} seat={seat} view={view} names={names} />
        ))}
      >
        {others.map((seat) => (
          <Seat key={seat} seat={seat} view={view} memory={memory} />
        ))}
        <Center view={view} memory={memory} onExchange={onExchange} />
        <Hand view={view} onPlay={onPlay} onTry={(card) => setTried({ card, version: view.version })} memory={memory} hintFor={hintFor} />
      </Scene>
      <Status view={view} names={names} blocked={blocked} />
      {view.match ? (
        <Scoreboard view={view} points={view.match.points} />
      ) : (
        gamesBefore && <Scoreboard view={view} points={gamesWon(gamesBefore, view.result?.winner ?? null)} />
      )}
      {view.result && (view.match ? <Summary view={view} match={view.match} next={next} /> : next)}
    </main>
  );
}

/**
 * Holds a new deal as it began until its cards are out and the trump card is turned
 * up. Nobody can play before, and what others already did shows only then.
 * @param {View} view
 * @returns {View}
 */
function useDealing(view) {
  const [dealing, setDealing] = useState(view.version === 0 ? view : null);
  useLayoutEffect(() => {
    if (!dealing) return;
    let left = false;
    settled().then(() => {
      if (!left) setDealing(null);
    });
    return () => {
      left = true;
    };
  }, []);
  return dealing ? { ...dealing, playable: [], canExchange: false } : view;
}

/**
 * The table top in perspective, with everything that lies or stands on it. What
 * is only to be read (status, scores) goes outside, flat on the screen.
 * It is made of three surfaces in the same place, painted one over the other: the
 * table with the captured cards, the players' names, and all other cards. Browsers
 * cut elements where the plane of another one crosses them, with a visible seam,
 * but only within a surface.
 * @param {object} props
 * @param {import('preact').ComponentChildren} props.won
 * @param {import('preact').ComponentChildren} props.labels
 * @param {import('preact').ComponentChildren} [props.children]
 */
function Scene({ won, labels, children }) {
  return (
    <div class="scene">
      <div class="surface">
        <div class="felt"></div>
        {won}
      </div>
      <div class="surface">{labels}</div>
      <div class="surface">{children}</div>
    </div>
  );
}

/**
 * The table before a deal, laid out as Table, so that the cards are then dealt from the
 * same pile. All first see the deck shuffled, for a round. In Bisca Mineira, the player
 * after the dealer then chooses the trump: the dealer turns up a card, or they knock on
 * the deck, and hearts are trumps. All then see the knock, before the deck is dealt.
 * @param {object} props
 * @param {Seat} props.seat The viewer's.
 * @param {Seat | null} props.chooser Who is choosing the trump, in Bisca Mineira, until they do.
 * @param {Seat} props.dealer
 * @param {[number, number]} props.points Of the match or, in Bisca for 2, games won by each.
 * @param {Names} props.names
 * @param {(knock: boolean) => void} props.onChoose
 * @param {boolean} props.shuffling Whether the deck is to be seen shuffled.
 * @param {() => void} props.onShuffled Called once it has been, for a round.
 * @param {boolean} props.knocked Whether the deck was knocked on.
 * @param {() => void} props.onShown Called once all have seen the knock.
 */
export function UndealtTable({ seat: viewer, chooser, dealer, points, names, onChoose, shuffling, onShuffled, knocked, onShown }) {
  const view = { seat: viewer, players: names.length };
  useLayoutEffect(() => {
    if (!shuffling) return;
    let left = false;
    shuffled().then(() => {
      if (!left) onShuffled();
    });
    return () => {
      left = true;
    };
  }, [shuffling]);
  const mine = chooser === viewer && !knocked && !shuffling;
  const pile = useRef(/** @type {HTMLDivElement | null} */ (null));
  useLayoutEffect(() => {
    if (!knocked || !pile.current) return;
    let left = false;
    Promise.allSettled(pile.current.getAnimations({ subtree: true }).map((animation) => animation.finished)).then(() => {
      if (!left) onShown();
    });
    return () => {
      left = true;
    };
  }, [knocked]);
  const seats = /** @type {Seat[]} */ ([...names.keys()]);
  return (
    <main class="table undealt">
      <Scene
        won={null}
        labels={seats
          .filter((seat) => seat !== viewer)
          .map((seat) => (
            <div key={seat} class={`seat ${position(seat, view)} ${seat === chooser ? 'turn' : ''}`}>
              <p>{nameOf(seat, view, names)}</p>
            </div>
          ))}
      >
        {seats.map((seat) => (
          <section key={seat} class={`seat ${position(seat, view)} ${seat === chooser ? 'turn' : ''}`}>
            <div class="cards"></div>
            {seat === dealer && <DealerChip />}
          </section>
        ))}
        <section class="center">
          <div class="trick"></div>
          <div class="stock">
            <div ref={pile} class={`pile ${knocked ? 'knocking' : shuffling ? 'shuffling' : mine ? 'choice' : ''}`}>
              <Stack count={40} />
              {mine && (
                <div class="trump-options" role="group" aria-label={t('turnUpOrKnock')}>
                  <button title={t('trumpExplained')} onClick={() => onChoose(false)}>
                    {t('turnUp')}
                  </button>
                  <button title={t('trumpExplained')} onClick={() => onChoose(true)}>
                    {t('knock')}
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>
      </Scene>
      <p class="status">
        {shuffling ? (
          <span class="sr-only">{t('shuffling')}</span>
        ) : (
          !mine && !knocked && chooser !== null && t('choosingTrump', { name: nameOf(chooser, view, names) })
        )}
      </p>
      <Scoreboard view={view} points={points} />
    </main>
  );
}

/**
 * What the table remembers between views, to move cards from where they were.
 * @typedef {object} Memory
 * @property {number} opened The version of the first view: what was there then does not fly in, but for a new deal.
 * @property {Map<Seat, { from: DOMMatrix, via: DOMMatrix }>} left How the last card to leave each hand
 *   lay in it, face up, and once pulled out in front of the others.
 */

/**
 * A card in another player's hand: its key, and what it is, if the viewer has seen it.
 * @typedef {{ id: number, card: CardData | null }} HeldCard
 */

/** @param {CardData} a @param {CardData} b */
const same = (a, b) => a.rank === b.rank && a.suit === b.suit;

/**
 * Follows the cards of another player's hand from view to view, so that the one
 * they play is the one that leaves it, and a drawn one comes in at its end.
 * @param {Seat} seat
 * @param {View} view
 * @param {readonly CardData[] | null} shown
 * @returns {readonly HeldCard[]}
 */
function useHeld(seat, view, shown) {
  const ref = useRef({ cards: /** @type {HeldCard[]} */ ([]), next: 0, played: 0, exchanged: false }).current;
  const { cards } = ref;
  const played = view.played.filter((p) => p.seat === seat).map((p) => p.card);
  const exchanged = view.exchangedBy === seat;
  const isNew = ref.next === 0;
  const add = () => ({ id: ref.next++, card: null });
  /**
   * Where a card is in the hand. If not known, the front one the viewer has not seen,
   * which leaves the hand without passing through the others.
   * @param {CardData | null} card
   */
  const find = (card) => {
    const at = cards.findIndex((c) => card && c.card && same(c.card, card));
    if (at >= 0) return at;
    const unseen = cards.findLastIndex((c) => c.card === null);
    return unseen >= 0 ? unseen : cards.length - 1;
  };
  if (!isNew) {
    if (exchanged && !ref.exchanged) {
      const two = cards.findIndex((c) => c.card?.rank === '2' && c.card.suit === view.trumpSuit);
      cards[two >= 0 ? two : find(null)] = add();
    }
    for (const card of played.slice(ref.played)) cards.splice(find(card), 1);
  }
  ref.played = played.length;
  ref.exchanged = exchanged;
  while (cards.length < view.handCounts[seat]) cards.push(add());
  if (shown) {
    for (const held of cards) if (!shown.some((c) => held.card && same(c, held.card))) held.card = null;
    const unplaced = shown.filter((c) => !cards.some((held) => held.card && same(held.card, c)));
    for (const held of cards) held.card ??= unplaced.shift() ?? null;
  }
  return cards;
}

/**
 * How another player's seat is styled: where it is, and whether it is their turn.
 * With two players, an answer to the viewer's lead usually comes at once, and
 * marking whose turn it is would only flash: it waits, in case they take longer.
 * @param {Seat} seat
 * @param {View} view
 */
function seatClass(seat, view) {
  const turn = seat === toPlay(view);
  const answering = turn && view.players === 2 && view.trick.length > 0;
  return `seat ${position(seat, view)} ${turn ? 'turn' : ''} ${answering ? 'answering' : ''}`;
}

/**
 * Another player's name, over their hand.
 * @param {{ seat: Seat, view: View, names: Names }} props
 */
function Name({ seat, view, names }) {
  return (
    <div class={seatClass(seat, view)}>
      <p>{nameOf(seat, view, names)}</p>
    </div>
  );
}

/**
 * Another player's hand: one card per card they hold, face down but for the
 * viewer's partner while they show their hand.
 * @param {{ seat: Seat, view: View, memory: Memory }} props
 */
function Seat({ seat, view, memory }) {
  const shown = (seat + 2) % 4 === view.seat ? view.partnerHand : null;
  const cards = useHeld(seat, view, shown);
  const place = usePlaces(seat, view, memory);
  return (
    <section class={seatClass(seat, view)}>
      <div class="cards">
        {cards.map(({ id, card }, i) => (
          <DealtCard
            key={id}
            card={card}
            shown={shown !== null}
            seat={seat}
            index={i}
            place={place(i)}
            view={view}
            memory={memory}
          />
        ))}
      </div>
      <DealerTag seat={seat} view={view} />
    </section>
  );
}

/**
 * The trick in progress, stacked, next to the trump and the pile. A finished
 * trick stays until it is collected, with its winning card highlighted.
 * @param {{ view: View, memory: Memory, onExchange: () => void }} props
 */
function Center({ view, memory, onExchange }) {
  // Between tricks, the last one stays on the table until it is collected.
  const last = view.lastTrick;
  const collecting = view.trick.length === 0 && last !== null;
  // Every completed trick lies captured, so this counts them.
  const done = (view.wonCounts[0] + view.wonCounts[1]) / view.players;
  // Whoever leads at once does not cut short the collecting of the trick before.
  const collected = useRef(-1);
  if (collecting) collected.current = done - 1;
  const hurried = !collecting && last !== null && collected.current === done - 1 && !reducedMotion();
  return (
    <section class="center">
      {(collecting || hurried) && (
        <Trick key={done - 1} number={done - 1} plays={last} complete={true} hurried={hurried} view={view} memory={memory} />
      )}
      {!collecting && (
        <Trick key={done} number={done} plays={view.trick} complete={false} hurried={false} view={view} memory={memory} />
      )}
      <Stock view={view} memory={memory} onExchange={onExchange} />
    </section>
  );
}

/**
 * The cards of one trick, stacked as played. Keyed by its number, so every trick
 * is a new one. With its last card, the winning one stands out. Once complete, after
 * a pause, the winner gathers the trick and it flies, as one, to their team's pile, where its
 * cards leave the table.
 * @param {{ number: number, plays: readonly Play[], complete: boolean, hurried: boolean, view: View, memory: Memory }} props
 *   complete: its winner has taken it, and may gather it.
 *   hurried: the next trick has begun, so it is collected as soon as its last card has landed.
 */
function Trick({ number, plays, complete, hurried, view, memory }) {
  const ref = useRef(/** @type {HTMLDivElement | null} */ (null));
  const [collected, setCollected] = useState(false);
  // Once gathered, its winning card no longer stands out.
  const [gathered, setGathered] = useState(false);
  const winner = plays.length === view.players ? trickWinner(plays, view.trumpSuit).seat : null;

  useLayoutEffect(() => {
    if (!ref.current || !complete || winner === null) return;
    const flight = flyOut(ref.current, turnedOver(topOfPile(pileSide(winner % 2, view))), COLLECT_DELAY_MS);
    if (!flight) return;
    squareUp(ref.current, COLLECT_DELAY_MS);
    // Not when the flight ends, which may be hurried: when the pile grows by these cards.
    const timers = [
      setTimeout(() => setGathered(true), COLLECT_DELAY_MS),
      setTimeout(() => setCollected(true), COLLECTED_MS),
    ];
    return () => {
      timers.forEach(clearTimeout);
      flight.cancel();
    };
  }, [complete]);

  useLayoutEffect(() => {
    if (!ref.current || !hurried) return;
    const waiting = ref.current
      .getAnimations({ subtree: true })
      .filter((a) => a.effect?.getTiming().delay === COLLECT_DELAY_MS);
    for (const animation of waiting) {
      const now = Number(animation.currentTime);
      // Its last card has to land first.
      const landing = Math.max(0, FLIGHT_MS - now);
      animation.currentTime = Math.max(now, COLLECT_DELAY_MS - landing);
    }
  }, [hurried]);

  return (
    <div ref={ref} class="trick">
      {!collected &&
        plays.map((play, i) => (
          <Played
            key={i}
            play={play}
            trick={number}
            view={view}
            memory={memory}
            winner={play.seat === winner && !gathered && !hurried}
          />
        ))}
    </div>
  );
}

/**
 * A card in the trick. When first shown, it flies in from where it was in the
 * hand of whoever played it.
 * @param {{ play: Play, trick: number, view: View, memory: Memory, winner: boolean }} props
 */
function Played({ play, trick, view, memory, winner }) {
  const ref = useRef(/** @type {HTMLDivElement | null} */ (null));
  const side = position(play.seat, view);
  const { tilt, out, across } = thrown(play.card, trick);
  const style = { '--tilt': `${tilt}deg`, '--out': out, '--across': across };

  useLayoutEffect(() => {
    if (ref.current) flyIn(ref.current, memory.left.get(play.seat)?.from, { via: memory.left.get(play.seat)?.via });
  }, []);

  return (
    <div ref={ref} class={`play ${side} ${winner ? 'winner' : ''}`} style={style}>
      <Reverse />
      <Card card={play.card} />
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
  // Those there from the start are not arriving.
  const initial = useRef(count).current;
  return (
    <div class={`stack ${className}`}>
      {Array.from({ length: count }, (_, i) => (
        <Layer key={i} layer={i} appearDelay={i < initial ? 0 : appearDelay} />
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
 * @param {{ view: View, memory: Memory, onExchange: () => void }} props
 */
function Stock({ view, memory, onExchange }) {
  const suit = view.trumpSuit;
  // After a trick, each card stays on the pile until its turn to be drawn.
  const [left, setLeft] = useState(view.pileSize);
  useLayoutEffect(() => {
    const drawn = left - view.pileSize;
    if (drawn <= 0 || reducedMotion()) return setLeft(view.pileSize);
    const timers = Array.from({ length: drawn }, (_, i) =>
      setTimeout(() => setLeft(left - i - 1), COLLECTED_MS + i * DEAL_STEP_MS),
    );
    return () => timers.forEach(clearTimeout);
  }, [view.pileSize]);
  const lastTrump = useRef(view.trumpCard);
  lastTrump.current = view.trumpCard ?? lastTrump.current;
  if (left === 0) {
    return (
      <div class="stock">
        <div class="felt-mark" role="img" aria-label={t('trump', { suit })}>
          {suit}
        </div>
      </div>
    );
  }
  const trump = lastTrump.current;
  return (
    <div class="stock">
      <div class="pile">
        {trump ? (
          <TrumpCard key={trump.rank + trump.suit} card={trump} view={view} memory={memory} onExchange={onExchange} />
        ) : (
          <span class="felt-mark" role="img" aria-label={t('trump', { suit })}>
            {suit}
          </span>
        )}
        <Stack count={left - (trump ? 1 : 0)} />
      </div>
    </div>
  );
}

/**
 * The face-up trump card under the pile, where it goes from the top of the pile once
 * everyone has their cards. A player holding the 2 of trumps can
 * take it in exchange, by clicking it; after an exchange, the 2 flies in from
 * whoever made it.
 * @param {{ card: CardData, view: View, memory: Memory, onExchange: () => void }} props
 */
function TrumpCard({ card, view, memory, onExchange }) {
  const ref = useRef(/** @type {HTMLElement | null} */ (null));
  useLayoutEffect(() => {
    const by = view.exchangedBy;
    const dealt = view.version === 0;
    if (!ref.current || (by === null && !dealt)) return;
    const from = dealt ? turnedOver(poseOf('.pile .stack .card:last-child')) : memory.left.get(/** @type {Seat} */ (by))?.from;
    const delay = dealt ? (3 * view.players - 1) * DEAL_STEP_MS + FLIGHT_MS : 0;
    holdFor(ref.current, { opacity: 0 }, delay);
    const via = besidePile(poseOf(ref.current), ref.current);
    // It turns over high above the pile, and comes down flat beside it, not to cut into it.
    flyIn(ref.current, from, { delay, via, at: 0.5, arcs: [0, 0.8], lift: 2 });
  }, []);
  return (
    <span ref={ref} class="trump">
      <Reverse />
      {view.canExchange ? (
        <button class="exchange" title={t('exchange')} onClick={onExchange}>
          <Card card={card} />
        </button>
      ) : (
        <Card card={card} />
      )}
    </span>
  );
}

/**
 * The viewer's own cards, playable on their turn. One that they may not play then
 * still takes a click, to say why.
 * @param {{ view: View, onPlay: (card: CardData) => void, onTry: (card: CardData) => void, memory: Memory, hintFor?: HintFor }} props
 */
function Hand({ view, onPlay, onTry, memory, hintFor }) {
  const myTurn = toPlay(view) === view.seat;
  const place = usePlaces(view.seat, view, memory);
  return (
    <section class={`seat bottom ${myTurn ? 'turn' : ''}`}>
      <div class="cards">
        {view.hand.map((card, index) => (
          <HandCard
            key={card.rank + card.suit}
            card={card}
            index={index}
            place={place(index)}
            view={view}
            disabled={!myTurn || view.playable.length === 0}
            blocked={myTurn && view.playable.length > 0 && !view.playable.some((c) => c.equals(card))}
            onPlay={() => onPlay(card)}
            onTry={() => onTry(card)}
            memory={memory}
            hint={hintFor?.(card) ?? null}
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
  return <DealerChip />;
}

/** The chip that lies before the dealer. */
function DealerChip() {
  return (
    <span class="dealer" role="img" aria-label={t('dealer')} title={t('dealer')}>
      <span>{t('dealer')[0]}</span>
    </span>
  );
}

/**
 * One of the viewer's cards, dealt in from the pile.
 * @param {{ card: CardData, index: number, place: Place, view: View, disabled: boolean, blocked: boolean, onPlay: () => void, onTry: () => void, memory: Memory, hint: import('./coach.js').Hint | null }} props
 */
function HandCard({ card, index, place, view, disabled, blocked, onPlay, onTry, memory, hint }) {
  const ref = useDealt(view.seat, index, view, true, memory);
  return (
    <span ref={ref} class="dealt" style={place}>
      <Reverse />
      <button class="play-card" disabled={disabled} aria-disabled={blocked || undefined} onClick={blocked ? onTry : onPlay}>
        <Card card={card} />
        {hint && (
          <span
            class={`hint ${hint.wins ? 'wins' : ''}`}
            role="img"
            aria-label={t(hint.wins ? 'hintWins' : 'hintLoses', { points: hint.points })}
          >
            {hint.wins ? '✓' : '✗'} {hint.points}
          </span>
        )}
      </button>
    </span>
  );
}

/**
 * A card in another player's hand, dealt in from the pile: its back to the viewer,
 * unless they show it. It turns round when they start or stop showing it.
 * @param {{ card: CardData | null, shown: boolean, seat: Seat, index: number, place: Place, view: View, memory: Memory }} props
 */
function DealtCard({ card, shown, seat, index, place, view, memory }) {
  const faceUp = shown && card !== null;
  const ref = useDealt(seat, index, view, faceUp, memory);
  const wasFaceUp = useRef(faceUp);
  // While it turns away, its face is still on the other side.
  const [leaving, setLeaving] = useState(/** @type {CardData | null} */ (null));
  useLayoutEffect(() => {
    if (!ref.current || wasFaceUp.current === faceUp) return;
    wasFaceUp.current = faceUp;
    if (reducedMotion()) return;
    // Hands are shown again once the last cards are drawn.
    const delay = faceUp && drawing(view) ? COLLECTED_MS + (view.players - 1) * DEAL_STEP_MS + FLIGHT_MS : 0;
    const turning = ref.current.animate([{ transform: 'rotateY(180deg)' }, { transform: 'rotateY(0deg)' }], {
      duration: FLIGHT_MS,
      delay,
      easing: EASING,
      fill: 'backwards',
      composite: 'add',
    });
    // Up, for its edges to clear the table as it turns.
    ref.current.animate(
      arc((height) => `0px ${-0.35 * height}px`, ref.current.offsetWidth),
      {
        duration: FLIGHT_MS,
        delay,
        easing: EASING,
        composite: 'add',
      },
    );
    if (!faceUp) {
      setLeaving(card);
      turning.onfinish = () => setLeaving(null);
    }
  }, [faceUp]);
  return (
    <span ref={ref} class="dealt" style={place}>
      {faceUp ? (
        <>
          <Reverse />
          <Card card={card} />
        </>
      ) : (
        <span class="card back"></span>
      )}
      {!faceUp && leaving && (
        <span class="reverse" aria-hidden="true">
          <Card card={leaving} />
        </span>
      )}
    </span>
  );
}

/**
 * Where the trump card is clear of the pile that lies on it: slid out by its top edge.
 * @param {DOMMatrix | undefined} trump How it lies under the pile.
 * @param {HTMLElement} card
 */
const besidePile = (trump, card) => trump?.translate(0, -0.75 * card.offsetWidth);

/**
 * Who plays next: nobody once the game is over, or while a full trick has yet to be gathered.
 * @param {View} view
 * @returns {Seat | null}
 */
const toPlay = (view) => (view.result || view.trick.length === view.players ? null : view.turn);

/** Whether players are drawing in this view, as they do after a trick. @param {View} view */
const drawing = (view) => view.trick.length === 0 && view.lastTrick !== null;

/**
 * When a player's card leaves the pile, after a trick: once it is collected, the winner's first.
 * @param {Seat} seat
 * @param {View} view
 */
const drawDelay = (seat, view) => COLLECTED_MS + ((seat - view.turn + view.players) % view.players) * DEAL_STEP_MS;

/** @typedef {{ '--i': number, '--from-middle': number }} Place */

/**
 * Where the cards of a hand go, for the style sheet to fan them out: their order,
 * and how many cards they are from the middle. While the last one is yet to come
 * from the pile, the others stay together, and make room only as it does.
 * @param {Seat} seat
 * @param {View} view
 * @param {Memory} memory
 * @returns {(index: number) => Place}
 */
function usePlaces(seat, view, memory) {
  const count = view.handCounts[seat];
  const waits = drawing(view) && count === 3 && view.version !== memory.opened && !reducedMotion();
  // The latest version whose card has come.
  const [come, setCome] = useState(-1);
  useLayoutEffect(() => {
    if (!waits) return;
    const timer = setTimeout(() => setCome(view.version), drawDelay(seat, view));
    return () => clearTimeout(timer);
    // The same version may come first without the card drawn.
  }, [view.version, waits]);
  const together = waits && come !== view.version ? count - 1 : count;
  return (index) => ({ '--i': index, '--from-middle': index - ((index < together ? together : count) - 1) / 2 });
}

/**
 * Flies a card into a hand from the pile when it first appears. In the opening
 * deal, cards go out one at a time round the table from the first player; after
 * a trick, the draws wait for it to be collected, then go winner first.
 * A card leaves the pile face down, and turns to the viewer on its way if they may see it.
 * @param {Seat} seat
 * @param {number} index The card's place in the hand, which in the opening deal is its round.
 * @param {View} view
 * @param {boolean} faceUp Whether the viewer sees its face once in the hand.
 * @param {Memory} memory Is told how the card lay when it left the hand.
 */
function useDealt(seat, index, view, faceUp, memory) {
  const ref = useRef(/** @type {HTMLElement | null} */ (null));
  const showing = useRef(faceUp);
  showing.current = faceUp;
  useLayoutEffect(() => {
    const element = ref.current;
    return () => {
      const pose = poseOf(element);
      if (!element || !pose) return;
      const via = pose.translate(0, 0, element.offsetWidth * 0.2);
      memory.left.set(seat, showing.current ? { from: pose, via } : { from: turnedOver(pose), via: turnedOver(via) });
    };
  }, []);
  useLayoutEffect(() => {
    if (!ref.current || (view.version > 0 && view.version === memory.opened)) return;
    /** @param {DOMMatrix | undefined} pose Of a card lying face up. */
    const fromFaceUp = (pose) => (faceUp ? pose : turnedOver(pose));
    // A card joins a hand in the opening deal, in the draws after a trick, or as
    // the trump card, exchanged for the 2 of trumps.
    if (view.version > 0 && !drawing(view)) {
      const trump = restOf('.pile .trump');
      holdFor(ref.current, { opacity: 0 }, FLIGHT_MS, '::before');
      flyIn(ref.current, fromFaceUp(trump), { via: fromFaceUp(besidePile(trump, ref.current)), at: 0.3, arcs: [0.3, 1] });
      return;
    }
    // At the deal, the first player has the turn; after a trick, its winner does.
    const order = (seat - view.turn + view.players) % view.players;
    const delay = view.version === 0 ? (index * view.players + order) * DEAL_STEP_MS : drawDelay(seat, view);
    // Dealt from the top of the pile, face down; but the last card of all is the trump card, face up.
    const isTrump = view.version > 0 && view.pileSize === 0 && order === view.players - 1;
    const top = poseOf('.pile .stack .card:last-child') ?? poseOf('.stock');
    const from = (isTrump && restOf('.pile .trump')) || turnedOver(top);
    // Straight up at first, to turn clear of the pile.
    const up = isTrump ? undefined : turnedOver(top?.translate(0, 0, ref.current.offsetWidth * 0.8));
    // Until its turn to be dealt, the card is still, as far as anyone can see, in the pile.
    holdFor(ref.current, { opacity: 0 }, delay);
    // Nor does it glow before it is in the hand.
    holdFor(ref.current, { opacity: 0 }, delay + FLIGHT_MS, '::before');
    flyIn(ref.current, fromFaceUp(from), { delay, via: fromFaceUp(up) });
  }, []);
  return ref;
}

/**
 * Whose turn it is or, at the end, the result.
 * @param {{ view: View, names: Names }} props
 */
/** @param {{ view: View, names: Names, blocked: CardData | null }} props blocked: a card that the viewer tried to play, though they may not now. */
function Status({ view, names, blocked }) {
  if (view.match) return <MatchStatus view={view} names={names} match={view.match} blocked={blocked} />;
  if (view.result === null) {
    // Whose turn it is shows on the table, as that player's hand lifts; it is
    // spelled out only for screen readers.
    return (
      <p class="status">
        <span class="sr-only">{toPlay(view) !== null && turnOf(view, names)}</span>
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
 * In Bisca Mineira: the latest game points scored, and why a card that the viewer
 * tried to play may not be played now. The match score has its own board, and the
 * end of a deal its summary.
 * @param {{ view: View, names: Names, match: MatchView, blocked: CardData | null }} props
 */
function MatchStatus({ view, names, match, blocked }) {
  if (view.result) return <p class="status"></p>;
  const award = match.awards.at(-1);
  const scored =
    award &&
    t(award.team === view.seat % 2 ? 'awardMine' : 'awardTheirs', { award: t(award.kind), points: award.points });
  // The Ace or 7 of trumps may not be played now: say why.
  const why = blocked && t(blocked.rank === 'A' ? 'aceBlocked' : 'sevenBlocked');
  return (
    <p class="status">
      <span class="sr-only">{turnOf(view, names)}. </span>
      {[scored, why].filter(Boolean).join(' · ')}
    </p>
  );
}

/**
 * The match score in Bisca Mineira or, in Bisca for 2, the games won by each, always in view.
 * @param {{ view: Viewer, points: readonly [number, number] }} props
 */
function Scoreboard({ view, points }) {
  const teams = view.players === 4;
  const mine = view.seat % 2;
  return (
    <table class={`scoreboard ${teams ? '' : 'games'}`}>
      <caption>{teams ? t('upTo', { target: MATCH_TARGET }) : t('gamesWon')}</caption>
      <tbody>
        <tr>
          <th scope="row">{t(teams ? 'us' : 'you')}</th>
          <td>{points[mine]}</td>
        </tr>
        <tr>
          <th scope="row">{t(teams ? 'them' : 'opponent')}</th>
          <td>{points[1 - mine]}</td>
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
export function Card({ card }) {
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
const FLIGHT_MS = 550;
/** How long a finished trick stays in the middle before it is collected. */
const COLLECT_DELAY_MS = 900;
/** When a collected trick reaches its pile, and players then start drawing. */
const COLLECTED_MS = COLLECT_DELAY_MS + FLIGHT_MS;
/** Time between cards when dealing. */
const DEAL_STEP_MS = 120;
/** Slow at both ends: a card that turns over does so in the middle of its flight, where it can be followed. */
const EASING = 'cubic-bezier(0.45, 0.05, 0.3, 1)';
/** How high the arc of a flight goes, in card widths: more than half of a card, to turn over clear of the table. */
const LIFT = 0.8;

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
 * Has the shuffle end with the round of the cards it is in, and resolves once they are all back in the pile.
 * @returns {Promise<unknown>}
 */
export function shuffled() {
  const cards = [...document.querySelectorAll('.pile.shuffling .card')].flatMap((card) => card.getAnimations());
  // The first card to go out may be a round ahead of the last.
  const rounds = 1 + Math.max(0, ...cards.map((card) => card.effect?.getComputedTiming().currentIteration ?? 0));
  for (const card of cards) card.effect?.updateTiming({ iterations: rounds });
  return Promise.allSettled(cards.map((card) => card.finished));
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
 * @template {DOMMatrix | undefined} T
 * @param {T} pose
 * @returns {T}
 */
function turnedOver(pose) {
  return /** @type {T} */ (pose?.rotate(0, 180, 0));
}

/**
 * Where a trick lands on a team's captured cards: on top, counting its own, which
 * are there already but do not show yet. Turned over, its cards hang below it, so
 * it stops a little higher.
 * @param {'mine' | 'theirs'} side
 */
function topOfPile(side) {
  const top = document.querySelector(`.won.${side} .card:last-child`);
  return top instanceof HTMLElement ? poseOf(top)?.translate(0, 0, top.offsetWidth * 0.1) : undefined;
}

/** Where elements in flight will rest. @type {WeakMap<Element, DOMMatrix>} */
const rests = new WeakMap();

/**
 * As poseOf, but for an element flying in, how it will lie in the end.
 * @param {string} selector
 */
function restOf(selector) {
  const element = document.querySelector(selector);
  return (element && rests.get(element)) ?? poseOf(element);
}

/**
 * Keyframes for `translate`, up and down again along a sine, as the edge of
 * something turning over goes: a straight rise would lag behind it.
 * @param {(height: number) => string} translate
 * @param {number} highest
 */
const arc = (translate, highest) =>
  Array.from({ length: 13 }, (_, i) => ({ translate: translate(highest * Math.sin((Math.PI * i) / 12)) }));

/**
 * @typedef {object} Route How an element flies.
 * @property {number} [delay]
 * @property {number} [lift] How high the arc goes, in card widths.
 * @property {DOMMatrix} [via] Where it passes on its way.
 * @property {number} [at] When it does, as a share of the flight: by default, early on.
 * @property {[number, number]} [arcs] The part of the flight that is an arc; in the rest, it slides.
 */

/**
 * Flies an element from one pose to another, in an arc over the table, so that it
 * has room to turn over. Both movements are added to how the element rests
 * (`composite: 'add'`), so they never override its own placement: a trick card's
 * nudge and tilt, its place in the fan of a hand, or the flight of the trick it lies in.
 * @param {HTMLElement} element
 * @param {DOMMatrix} from Relative to how it rests, as are `to` and `via`.
 * @param {DOMMatrix} to
 * @param {FillMode} fill
 * @param {Route} route
 * @returns {Animation}
 */
function fly(element, from, to, fill, { delay = 0, lift = LIFT, via, at = 0.15, arcs: [start, end] = [0, 1] }) {
  /** @type {KeyframeAnimationOptions} */
  const timing = { duration: FLIGHT_MS, delay, easing: EASING, fill, composite: 'add' };
  const raised = arc((height) => `0px 0px ${height}px`, element.offsetWidth * lift).map((frame, i, { length }) => ({
    ...frame,
    offset: start + ((end - start) * i) / (length - 1),
  }));
  const flat = { translate: '0px 0px 0px' };
  element.animate([{ ...flat, offset: 0 }, ...raised, { ...flat, offset: 1 }], timing);
  const between = via ? [{ transform: via.toString(), offset: at }] : [];
  return element.animate([{ transform: from.toString() }, ...between, { transform: to.toString() }], timing);
}

/**
 * Flies an element in from `from` to where it rests. Call it when the element is
 * first placed, before anything animates it, so its measured pose is its resting one.
 * @param {HTMLElement} element
 * @param {DOMMatrix | undefined} from
 * @param {Route} [route]
 */
function flyIn(element, from, { via, ...route } = {}) {
  const rest = poseOf(element);
  if (!from || !rest || reducedMotion()) return;
  rests.set(element, rest);
  // Passing under a still pointer, it would stay as if pointed at.
  holdFor(element, { pointerEvents: 'none' }, (route.delay ?? 0) + FLIGHT_MS);
  const relative = rest.inverse();
  fly(element, relative.multiply(from), new DOMMatrix(), 'backwards', {
    ...route,
    via: via && relative.multiply(via),
  }).finished.then(
    () => rests.delete(element),
    () => rests.delete(element),
  );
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
  return fly(element, new DOMMatrix(), rest.inverse().multiply(to), 'forwards', { delay, lift: 1.2 });
}

/**
 * Gathers the cards of a trick into a neat pile while it flies, each keeping its height in it.
 * @param {HTMLElement} trick
 * @param {number} delay
 */
function squareUp(trick, delay) {
  // As in the style sheet, without the nudge and the tilt.
  const transform = 'translate3d(0, 0, calc(var(--card-w) * 0.02 * var(--z))) rotateZ(var(--facing))';
  for (const play of trick.children) {
    play.animate({ transform }, { duration: FLIGHT_MS, delay, easing: EASING, fill: 'forwards' });
  }
}

/**
 * Holds a style on an element for a while, then lets its own style return: such
 * as keeping a card hidden until it is dealt.
 * @param {Element} element
 * @param {Keyframe} style
 * @param {number} duration
 * @param {string} [pseudoElement] To hold it on, rather than on the element itself.
 */
function holdFor(element, style, duration, pseudoElement) {
  if (duration > 0 && !reducedMotion()) element.animate([style, style], { duration, pseudoElement });
}
