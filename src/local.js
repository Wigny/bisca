// @ts-check
// A local game: you against computer players, all in this browser.
import { h, render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import htm from 'htm';
import { chooseCard, chooseCut } from './bot.js';
import { Capixaba, MATCH_TARGET } from './capixaba.js';
import { Help } from './help.js';
import { t } from './i18n.js';
import { Game } from './rules.js';
import { Table, settled } from './ui.js';

/** @typedef {import('./rules.js').Seat} Seat */
/** @typedef {import('./rules.js').CardData} CardData */

const html = htm.bind(h);

/**
 * @typedef {{ name: 'setup' }
 *   | { name: 'cut', dealer: Seat, before: [number, number] }
 *   | { name: 'table', game: Game }} Screen
 */

function App() {
  const [screen, setScreen] = useState(/** @type {Screen} */ ({ name: 'setup' }));
  if (screen.name === 'setup') return html`<${Setup} onStart=${setScreen} />`;
  if (screen.name === 'cut') {
    const { dealer, before } = screen;
    return html`<${CutChoice} onChoose=${(/** @type {boolean} */ cut) => setScreen(table(Capixaba.deal(dealer, cut, before)))} />`;
  }
  const { game } = screen;
  return html`<${Local} key=${game} game=${game} onNext=${() => setScreen(next(game))} />`;
}

/**
 * @param {Game} game
 * @returns {Screen}
 */
const table = (game) => ({ name: 'table', game });

/**
 * A Bisca Capixaba deal. First, the player after the dealer chooses to cut the
 * deck or knock: you, on a screen of your own, or a bot.
 * @param {Seat} dealer
 * @param {[number, number]} before Game points by team from earlier deals.
 * @returns {Screen}
 */
function capixabaDeal(dealer, before) {
  if ((dealer + 1) % 4 === YOU) return { name: 'cut', dealer, before };
  return table(Capixaba.deal(dealer, chooseCut(dealer, before), before));
}

/**
 * After a game: another, with the deal passed to the next seat. In Bisca
 * Capixaba, the next deal of the match or, once it is won, a new match.
 * @param {Game} game
 * @returns {Screen}
 */
function next(game) {
  const dealer = /** @type {Seat} */ ((game.dealer + 1) % game.players);
  if (!(game instanceof Capixaba)) return table(new Game(game.players, dealer));
  return capixabaDeal(dealer, game.matchWinner === null ? game.matchPoints : [0, 0]);
}

/** @param {{ onStart: (screen: Screen) => void }} props */
function Setup({ onStart }) {
  return html`
    <section class="setup">
      <h1>Bisca</h1>
      <button onClick=${() => onStart(table(new Game(2)))}>${t('players2')}</button>
      <button onClick=${() => onStart(table(new Game(4)))}>${t('players4')}</button>
      <button onClick=${() => onStart(capixabaDeal(0, [0, 0]))}>${t('capixaba', { target: MATCH_TARGET })}</button>
    </section>
  `;
}

/**
 * In Bisca Capixaba, the player after the dealer cuts the deck, and the dealer
 * turns up the trump card; or knocks on it, and hearts are trumps, scoring more.
 * @param {{ onChoose: (cut: boolean) => void }} props
 */
function CutChoice({ onChoose }) {
  return html`
    <section class="setup">
      <h1>${t('cutOrKnock')}</h1>
      <p>${t('cutExplained')}</p>
      <button onClick=${() => onChoose(true)}>${t('cut')}</button>
      <button onClick=${() => onChoose(false)}>${t('knock')}</button>
    </section>
  `;
}

/** The human always sits at the bottom; the computer plays every other seat. */
const YOU = /** @type {Seat} */ (0);

/** How long a bot "thinks" once the table has settled, so its play can be followed. */
const BOT_THINK_MS = 350;

/**
 * @param {number} ms
 * @returns {Promise<void>}
 */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * @param {{ game: Game, onNext: () => void }} props
 */
function Local({ game, onNext }) {
  // The game changes in place, so its move count is what tells Preact to redraw.
  const [version, setVersion] = useState(game.moves.length);

  /**
   * @param {Seat} seat
   * @param {CardData} card
   */
  const play = (seat, card) => {
    game.play(seat, card);
    setVersion(game.moves.length);
  };

  /** @param {Seat} seat */
  const exchange = (seat) => {
    if (!(game instanceof Capixaba)) return;
    game.exchange(seat);
    setVersion(game.moves.length);
  };

  // After every move, if it is a bot's turn, let it move once the table is still:
  // exchange the 2 of trumps when it may (the trump card is always worth more),
  // then play. This runs after the render, so the move's animations have started.
  useEffect(() => {
    if (game.over || game.turn === YOU) return;
    const seat = game.turn;
    let left = false;
    settled()
      .then(() => wait(BOT_THINK_MS))
      .then(() => {
        if (left) return;
        const view = game.viewFor(seat);
        if (view.canExchange) exchange(seat);
        else play(seat, chooseCard(view));
      });
    return () => {
      left = true;
    };
  }, [version]);

  const label = !(game instanceof Capixaba) ? t('newGame') : game.matchWinner === null ? t('nextDeal') : t('newMatch');
  return html`
    <${Table}
      view=${game.viewFor(YOU)}
      onPlay=${(/** @type {CardData} */ card) => play(YOU, card)}
      onExchange=${() => exchange(YOU)}
      next=${html`<button class="new-game" onClick=${onNext}>${label}</button>`}
    />
  `;
}

render(html`<${App} /><${Help} />`, /** @type {HTMLElement} */ (document.getElementById('app')));
