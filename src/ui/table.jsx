// @ts-check
// Renders one player's View and reports the card they choose. It never sees the
// Game, so the same code serves the local game and, later, networked players.
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import {
  COLLECTED_MS,
  COLLECT_DELAY_MS,
  DEAL_STEP_MS,
  EASING,
  FLIGHT_MS,
  SEE_MS,
  arc,
  flyIn,
  flyOut,
  holdFor,
  poseOf,
  reducedMotion,
  restOf,
  settled,
  shuffled,
  squareUp,
  topOfPile,
  turnedOver,
} from './flight.js';
import { t } from './i18n.js';
import { gamesWon, trickWinner } from '../game/rules.js';
import { Result, Scoreboard, Status, Summary, isPartner, nameOf, toPlay } from './status.jsx';
import { thrown } from './throw.js';

/** @typedef {import('../game/rules.js').View} View */
/** @typedef {import('../game/rules.js').View & { waits?: boolean }} Paced A view, and whether whoever has the turn may not play yet. */
/** @typedef {import('../game/rules.js').Play} Play */
/** @typedef {import('../game/rules.js').CardData} CardData */
/** @typedef {import('../game/rules.js').Seat} Seat */
/** @typedef {import('../game/mineira.js').MatchView} MatchView */
/** @typedef {readonly (string | null)[]} Names By seat; null for a bot. */
/** @typedef {(card: import('../game/rules.js').Card) => import('../game/coach.js').Hint | null} HintFor */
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
  const view = useSeeing(useDrawing(useDealing(latest)));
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
      {view.result && (view.match ? <Summary view={view} match={view.match} next={next} /> : <Result view={view} names={names} next={next} />)}
    </main>
  );
}

/**
 * Holds a new deal as it began until its cards are out and the trump card is turned
 * up. Nobody can play before, and what others already did shows only then.
 * @param {View} view
 * @returns {Paced}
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
  return dealing ? { ...dealing, playable: [], canExchange: false, waits: true } : view;
}

/**
 * After a trick, lets the viewer play only once all have drawn, and their cards are in
 * their hands. Not even if the winner, whose table may be ahead, has led by then.
 * The others are taken to wait for the same.
 * @param {Paced} view
 * @returns {Paced}
 */
function useDrawing(view) {
  const tricks = Math.floor(view.played.length / view.players);
  // The latest trick after which the cards were drawn. What is there from the start does not fly in.
  const [drawn, setDrawn] = useState(tricks);
  // Whoever has the turn has not played since, so a full hand tells that they drew.
  const undrawn = view.handCounts[view.turn] < 3 && view.pileSize > 0;
  const waits = drawn !== tricks && view.handCounts[view.turn] === 3 && !reducedMotion();
  useLayoutEffect(() => {
    if (!waits) return;
    let left = false;
    settled().then(() => {
      if (!left) setDrawn(tricks);
    });
    return () => {
      left = true;
    };
  }, [tricks, waits]);
  return waits || undrawn ? { ...view, playable: [], waits: true } : view;
}

/**
 * Lets the viewer play only once they had time to see the card that another has just
 * played, so that a click meant for before it came does not answer it. The others
 * are taken to wait as long: their browsers have them do so.
 * @param {Paced} view
 * @returns {Paced}
 */
function useSeeing(view) {
  const played = view.played.length;
  // How many cards had been played when there last was time to see them. What is there from the start does not fly in.
  const [seen, setSeen] = useState(played);
  const waits = seen !== played && view.played[played - 1]?.seat !== view.turn;
  useLayoutEffect(() => {
    if (!waits) return;
    const timer = setTimeout(() => setSeen(played), (reducedMotion() ? 0 : FLIGHT_MS) + SEE_MS);
    return () => clearTimeout(timer);
  }, [played, waits]);
  return waits ? { ...view, playable: [], waits: true } : view;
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
            <div key={seat} class={`seat ${position(seat, view)} ${isPartner(seat, view) ? 'partner' : ''} ${seat === chooser ? 'turn' : ''}`}>
              <Tag name={nameOf(seat, view, names)} deals={seat === dealer} />
            </div>
          ))}
      >
        {seats.map((seat) => (
          <section key={seat} class={`seat ${position(seat, view)} ${seat === chooser ? 'turn' : ''}`}>
            <div class="cards"></div>
            {seat === viewer && seat === dealer && <DealerChip />}
          </section>
        ))}
        <section class="center">
          <div class="trick"></div>
          <div class="stock">
            <div ref={pile} class={`pile ${knocked ? 'knocking' : shuffling ? 'shuffling' : mine ? 'choice' : ''}`}>
              <Stack count={40} />
            </div>
          </div>
        </section>
      </Scene>
      {mine && (
        <div class="trump-options" role="group" aria-label={t('turnUpOrKnock')}>
          <button aria-labelledby="turn-up" aria-describedby="turn-up-means" onClick={() => onChoose(false)}>
            <strong id="turn-up">{t('turnUp')}</strong>
            <small id="turn-up-means">{t('turnUpMeans')}</small>
          </button>
          <button aria-labelledby="knock" aria-describedby="knock-means" onClick={() => onChoose(true)}>
            <strong id="knock">{t('knock')}</strong>
            <small id="knock-means">{t('knockMeans')}</small>
          </button>
        </div>
      )}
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
 * How another player's seat is styled: where it is, and whether it is their turn, once they may play.
 * With two players, an answer to the viewer's lead usually comes at once, and
 * marking whose turn it is would only flash: it waits, in case they take longer.
 * @param {Seat} seat
 * @param {Paced} view
 */
function seatClass(seat, view) {
  const next = seat === toPlay(view);
  const answering = next && view.players === 2 && view.trick.length > 0;
  const turn = next && (answering || !view.waits);
  return `seat ${position(seat, view)} ${isPartner(seat, view) ? 'partner' : ''} ${turn ? 'turn' : ''} ${answering ? 'answering' : ''}`;
}

/**
 * Another player's name, on the table at the foot of their hand.
 * @param {{ seat: Seat, view: Paced, names: Names }} props
 */
function Name({ seat, view, names }) {
  return (
    <div class={seatClass(seat, view)}>
      <Tag name={nameOf(seat, view, names)} deals={seat === view.dealer} />
    </div>
  );
}

/**
 * It stays there with or without cards, which pass over it.
 * @param {{ name: string, deals: boolean }} props
 */
const Tag = ({ name, deals }) => (
  <div class="tag">
    <p>{name}</p>
    {deals && <DealerChip />}
  </div>
);

/**
 * Another player's hand: one card per card they hold, face down but for the
 * viewer's partner while they show their hand.
 * @param {{ seat: Seat, view: Paced, memory: Memory }} props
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
  // Only once they may play, not as soon as it is their turn: the hand lifts to say so.
  const mayPlay = toPlay(view) === view.seat && view.playable.length > 0;
  const place = usePlaces(view.seat, view, memory);
  return (
    <section class={`seat bottom ${mayPlay ? 'turn' : ''}`}>
      <div class="cards">
        {view.hand.map((card, index) => (
          <HandCard
            key={card.rank + card.suit}
            card={card}
            index={index}
            place={place(index)}
            view={view}
            disabled={!mayPlay}
            blocked={mayPlay && !view.playable.some((c) => c.equals(card))}
            onPlay={() => onPlay(card)}
            onTry={() => onTry(card)}
            memory={memory}
            hint={hintFor?.(card) ?? null}
          />
        ))}
      </div>
      {/* Without cards, a panel may take their place. */}
      {view.seat === view.dealer && view.handCounts[view.seat] > 0 && <DealerChip />}
    </section>
  );
}

/** The chip that lies by the dealer's name or, for the viewer, who sees none, by their hand. */
function DealerChip() {
  return (
    <span class="dealer" role="img" aria-label={t('dealer')} title={t('dealer')}>
      <span>{t('dealer')[0]}</span>
    </span>
  );
}

/**
 * One of the viewer's cards, dealt in from the pile.
 * @param {{ card: CardData, index: number, place: Place, view: View, disabled: boolean, blocked: boolean, onPlay: () => void, onTry: () => void, memory: Memory, hint: import('../game/coach.js').Hint | null }} props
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
