// @ts-check
/** @file What is only to be read, flat on the screen: whose turn it is, the result, the match score and the summary of a deal. */
import { COLLECTED_MS } from './flight.js';
import { t } from './i18n.js';
import { MATCH_TARGET } from '../game/mineira.js';

/** @typedef {import('../game/rules.js').View} View */
/** @typedef {import('../game/rules.js').CardData} CardData */
/** @typedef {import('../game/rules.js').Seat} Seat */
/** @typedef {import('../game/mineira.js').MatchView} MatchView */
/** @typedef {import('./table.jsx').Names} Names */
/** @typedef {import('./table.jsx').Viewer} Viewer */

/**
 * Who plays next: nobody once the game is over, or while a full trick has yet to be gathered.
 * @param {View} view
 * @returns {Seat | null}
 */
export const toPlay = (view) => (view.result || view.trick.length === view.players ? null : view.turn);

/**
 * Whose turn it is.
 * @param {{ view: View, names: Names, blocked: CardData | null }} props blocked: a card that the viewer tried to play, though they may not now.
 */
export function Status({ view, names, blocked }) {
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
  // Which has a panel.
  return <p class="status"></p>;
}

/**
 * The end of a game of Bisca for 2: who won, over what to do next. The last trick stays in sight.
 * @param {{ view: View, names: Names, next: unknown }} props
 */
export function Result({ view, names, next }) {
  const { scores, winner } = /** @type {NonNullable<View['result']>} */ (view.result);
  const mine = view.seat % 2;
  const name = names[1 - mine];
  const outcome = winner === 'draw' ? 'draw' : winner === mine ? 'youWon' : name ? 'playerWon' : 'opponentWon';
  return (
    <section class="summary result" role="status">
      <h2>{t(outcome, { name: name ?? '', mine: scores[mine], theirs: scores[1 - mine] })}</h2>
      {next}
    </section>
  );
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
export function Scoreboard({ view, points }) {
  const teams = view.players === 4;
  const mine = view.seat % 2;
  return (
    <table class="scoreboard">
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
export function Summary({ view, match, next }) {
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
 * @param {Seat} seat Another player's.
 * @param {Viewer} view
 */
export const isPartner = (seat, view) => view.players === 4 && seat % 2 === view.seat % 2;

/**
 * A person's name or, for a bot, what it is: among more than 2, that it is one.
 * @param {Seat} seat Another player's.
 * @param {Viewer} view
 * @param {Names} names
 */
export const nameOf = (seat, view, names) => names[seat] ?? t(view.players === 4 ? 'computer' : 'opponent');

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
