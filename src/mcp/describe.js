// @ts-check
/** @file Puts a table in words and plain values, for a language model to read. */
import { MATCH_TARGET } from '../mineira.js';
import { trickWinner } from '../rules.js';

/** @typedef {import('./table.js').Table} Table */
/** @typedef {import('../rules.js').Card} Card */
/** @typedef {import('../rules.js').Play} Play */
/** @typedef {import('../rules.js').Seat} Seat */

/**
 * @typedef {'none' | 'looking for the host' | 'lobby' | 'not playing' | 'host away' | 'paused' | 'dealing'
 *   | 'choosing trump' | 'your turn' | 'drawing' | 'waiting for others' | 'checking the deal' | 'deal over' | 'deal stopped' | 'ended'} Status
 */

/** @param {Card} card */
const nameOf = ({ rank, suit }) => rank + suit;

/** @param {import('../rules.js').View} view */
const isPlayed = (view) => view.result !== null || (view.match?.winner ?? null) !== null;

/**
 * @param {Table} table
 * @returns {string | null} Why the deal cannot go on, if so.
 */
function whyStopped({ state, distrust }) {
  if (distrust !== null) return `You do not play in this deal, which is not right: ${distrust}. Only the host can start another.`;
  if (!state) return null;
  if (state.refusedBy !== null) return `${state.refusedBy} does not agree with the score of this deal. The host can go back to the lobby.`;
  if (state.problem?.kind === 'version') {
    return 'Someone has another version of the game: people should reload the page, and this program be started again.';
  }
  return state.problem && 'Something went wrong with the cards. The host deals again by itself, unless it keeps failing.';
}

/**
 * @param {Table | null} table
 * @returns {Status}
 */
export function statusOf(table) {
  if (!table) return 'none';
  const { state, hostHere } = table;
  if (state?.ended) return 'ended';
  if (!state || (!hostHere && !state.started)) return 'looking for the host';
  if (!hostHere) return 'host away';
  if (!state.started) return 'lobby';
  if (state.seat === null) return 'not playing';
  // Only then does its result count.
  if (state.finished) return 'deal over';
  if (whyStopped(table) !== null) return 'deal stopped';
  if (state.missing.length > 0 || state.apart.length > 0) return 'paused';
  if (state.chooser !== null) return 'choosing trump';
  const { view, seat } = state;
  if (!view) return 'dealing';
  if (isPlayed(view)) return 'checking the deal';
  if (view.turn !== seat) return 'waiting for others';
  // We won the trick, but the card we drew has yet to come.
  return view.playable.length > 0 ? 'your turn' : 'drawing';
}

/** @param {Table | null} table Whether the game waits for us to play. */
export const mustAct = (table) =>
  statusOf(table) === 'your turn' || (statusOf(table) === 'choosing trump' && table?.state?.chooser === table?.state?.seat);

/** @param {Table | null} table What changes when there is news worth telling, besides having to play. */
export function newsOf(table) {
  const state = table?.state;
  const status = statusOf(table);
  const turns = ['dealing', 'your turn', 'drawing', 'waiting for others', 'checking the deal'].includes(status);
  return JSON.stringify([turns ? 'playing' : status, state?.people, state?.names, state?.missing, state?.apart, state?.deal, state?.chooser, table?.failed]);
}

/**
 * The tools that would do something now.
 * @param {Table | null} table
 * @returns {string[]}
 */
function toolsFor(table) {
  const status = statusOf(table);
  if (!table || status === 'none' || status === 'ended') return ['open_table', 'join_table'];
  const { state, role } = table;
  const host = role === 'host';
  const tools = [];
  if (mustAct(table)) tools.push(status === 'choosing trump' ? 'choose_trump' : 'play_card');
  if (state?.view?.canExchange && (status === 'your turn' || status === 'waiting for others')) tools.push('exchange_trump');
  if (host && status === 'lobby') tools.push('start_game');
  if (host && status === 'deal over') tools.push('next_deal', 'back_to_lobby');
  if (host && (status === 'paused' || status === 'deal stopped')) tools.push('back_to_lobby');
  if (!mustAct(table)) tools.push('wait_for_change');
  return [...tools, 'leave_table'];
}

/**
 * @param {import('../rules.js').View} view
 * @returns {Play[][]} The tricks completed so far, each in the order played.
 */
const tricksOf = ({ played, players, trick }) =>
  Array.from({ length: (played.length - trick.length) / players }, (_, i) => played.slice(i * players, (i + 1) * players));

/**
 * @param {Table | null} table
 * @returns {object}
 */
export function describe(table) {
  const status = statusOf(table);
  const shared = { status, tools: toolsFor(table) };
  if (!table) return shared;
  const { state, role, link, failed } = table;
  const common = {
    ...shared,
    role,
    link,
    ...(failed && { connection: 'Someone could not be reached. It may still work; if not, a network may be blocking direct connections.' }),
    people: state?.people ?? [],
  };
  if (!state?.started || state.seat === null) return common;

  const { seat, view, names, missing, apart } = state;
  const exchangedBy = view?.match?.exchangedBy ?? null;
  const why = status === 'deal stopped' ? whyStopped(table) : null;
  const team = (/** @type {number} */ of) => (of % 2 === seat % 2 ? 'yours' : 'theirs');
  /** @template T @param {readonly [T, T]} byTeam */
  const teams = (byTeam) => ({ yours: byTeam[seat % 2], theirs: byTeam[1 - (seat % 2)] });
  const who = (/** @type {Seat} */ at) => (at === seat ? 'you' : `${names[at] ?? 'computer'} (seat ${at})`);
  const plays = (/** @type {readonly Play[]} */ list) => list.map(({ seat: by, card }) => ({ by: who(by), card: nameOf(card) }));
  const match = names.length === 4 ? { target: MATCH_TARGET, points: teams(view?.match?.points ?? state.points) } : null;

  return {
    ...common,
    game: names.length === 4 ? 'Bisca Mineira' : 'Bisca',
    players: names.map((_, at) => ({ player: who(/** @type {Seat} */ (at)), team: team(at) })),
    dealer: who(state.dealer),
    ...(why !== null && { problem: why }),
    ...(status === 'paused' && missing.length > 0 && { waitingFor: missing }),
    ...(status === 'paused' && apart.length > 0 && { cannotReachEachOther: apart }),
    ...(state.chooser !== null && { choosingTrump: who(state.chooser) }),
    ...(view && {
      turn: isPlayed(view) ? null : who(view.turn),
      hand: view.hand.map(nameOf),
      playable: status === 'your turn' ? view.playable.map(nameOf) : [],
      ...(view.partnerHand && { partnerHand: view.partnerHand.map(nameOf) }),
      ...(state.awaitsPartnerHand && { partnerHand: 'on its way: get_table shows it once it is here' }),
      trick: plays(view.trick),
      lastTrick: view.lastTrick && plays(view.lastTrick),
      trumpSuit: view.trumpSuit,
      trumpCardUnderPile: view.trumpCard && nameOf(view.trumpCard),
      ...(exchangedBy !== null && { exchangedTheTwoOfTrumps: who(exchangedBy) }),
      cardsInPile: view.pileSize,
      cardsWon: teams(view.wonCounts),
      tricksPlayed: tricksOf(view).map((trick) => ({
        cards: trick.map(({ seat: by, card }) => `${who(by)}: ${nameOf(card)}`),
        wonBy: who(trickWinner(trick, view.trumpSuit).seat),
      })),
    }),
    ...(match && {
      match: {
        ...match,
        ...(view?.match && {
          scoredThisDeal: view.match.awards.map((award) => ({ team: team(award.team), kind: award.kind, points: award.points })),
          winner: view.match.winner === null ? null : team(view.match.winner),
        }),
      },
    }),
    ...(view?.result && {
      result: {
        cardPoints: teams(view.result.scores),
        winner: typeof view.result.winner === 'number' ? team(view.result.winner) : view.result.winner,
      },
    }),
  };
}
