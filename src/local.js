// @ts-check
// A local game: you against computer players, all in this browser.
import { h, render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import htm from 'htm';
import { chooseCard } from './bot.js';
import { Game } from './rules.js';
import { Table, settled } from './ui.js';

/** @typedef {import('./rules.js').Seat} Seat */
/** @typedef {import('./rules.js').CardData} CardData */

const html = htm.bind(h);

function App() {
  const [game, setGame] = useState(/** @type {Game | null} */ (null));
  if (game === null) return html`<${Setup} onStart=${(/** @type {2 | 4} */ players) => setGame(new Game(players))} />`;
  return html`<${Local} key=${game} game=${game} onNewGame=${() => setGame(nextGame(game))} />`;
}

/**
 * @param {Game} game
 * @returns {Game} A new game, with the deal passed to the next seat.
 */
function nextGame(game) {
  return new Game(game.players, /** @type {Seat} */ ((game.dealer + 1) % game.players));
}

/** @param {{ onStart: (players: 2 | 4) => void }} props */
function Setup({ onStart }) {
  return html`
    <section class="setup">
      <h1>Bisca</h1>
      <button onClick=${() => onStart(2)}>2 players</button>
      <button onClick=${() => onStart(4)}>4 players (teams)</button>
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
 * @param {{ game: Game, onNewGame: () => void }} props
 */
function Local({ game, onNewGame }) {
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

  // After every move, if it is a bot's turn, let it play once the table is still.
  // This runs after the render, so the new move's animations have already started.
  useEffect(() => {
    if (game.over || game.turn === YOU) return;
    const seat = game.turn;
    let left = false;
    settled()
      .then(() => wait(BOT_THINK_MS))
      .then(() => left || play(seat, chooseCard(game.viewFor(seat))));
    return () => {
      left = true;
    };
  }, [version]);

  return html`
    <${Table} view=${game.viewFor(YOU)} onPlay=${(/** @type {CardData} */ card) => play(YOU, card)} />
    ${game.over && html`<button class="new-game" onClick=${onNewGame}>New game</button>`}
  `;
}

render(html`<${App} />`, /** @type {HTMLElement} */ (document.getElementById('app')));
