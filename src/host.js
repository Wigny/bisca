// @ts-check
/** @file Runs a session in this browser: the host plays in it, and the bots are given their turns. */
import { h } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import htm from 'htm';
import { Play } from './play.js';
import { HOST } from './session.js';
import { settled } from './ui.js';

/** @typedef {import('./session.js').Action} Action */
/** @typedef {import('./session.js').Session} Session */

const html = htm.bind(h);

/** How long a bot "thinks" once the table has settled, so its play can be followed. */
const BOT_THINK_MS = 350;

/**
 * @param {number} ms
 * @returns {Promise<void>}
 */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** @param {{ session: Session }} props */
export function Host({ session }) {
  const [version, setVersion] = useState(0);

  /** @param {() => void} change A change to the session, which happens in place. */
  const update = (change) => {
    change();
    setVersion((v) => v + 1);
  };

  useEffect(() => {
    if (!session.botTurn) return;
    let left = false;
    settled()
      .then(() => wait(BOT_THINK_MS))
      .then(() => {
        if (!left) update(() => session.moveBot());
      });
    return () => {
      left = true;
    };
  }, [version]);

  return html`
    <${Play}
      state=${session.stateFor(HOST)}
      onAct=${(/** @type {Action} */ action) => update(() => session.act(HOST, action))}
      onNext=${() => update(() => session.next())}
    />
  `;
}
