// @ts-check
/** @file A guide for who has never played: Bisca for 2, step by step, with cards to try it on. */
import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from './i18n.js';
import { EXERCISES, answer } from './lesson.js';
import { Card as CardOf, RANKS } from './rules.js';
import { Card } from './ui.jsx';

/** @typedef {import('./i18n.js').Key} Key */
/** @typedef {import('./lesson.js').Exercise} Exercise */

/** @type {{ title: Key, text: Key, Example?: () => import('preact').JSX.Element, exercise?: Exercise }[]} */
const STEPS = [
  { title: 'guideGoal', text: 'guideGoalText', Example: Trick },
  { title: 'guideCards', text: 'guideCardsText', Example: Ranks },
  { title: 'guideFollow', text: 'guideFollowText', exercise: EXERCISES.follow },
  { title: 'guideTrump', text: 'guideTrumpText', exercise: EXERCISES.trump },
  { title: 'guideDiscard', text: 'guideDiscardText', exercise: EXERCISES.discard },
  { title: 'guideDraw', text: 'guideDrawText', Example: Pile },
  { title: 'guideReady', text: 'guideReadyText' },
];

/**
 * @param {{ onClose: () => void, onStart?: () => void }} props
 *   onStart: starts a game at the end, where this person can.
 */
export function Guide({ onClose, onStart }) {
  const dialog = useRef(/** @type {HTMLDialogElement | null} */ (null));
  const next = useRef(/** @type {HTMLButtonElement | null} */ (null));
  const [number, setNumber] = useState(0);
  const { title, text, Example, exercise } = STEPS[number];
  const last = number === STEPS.length - 1;

  useEffect(() => dialog.current?.showModal(), []);
  // Closing it, rather than only removing it, gives the focus back to the button that opened it.
  const close = () => dialog.current?.close();

  return (
    <dialog ref={dialog} class="guide" aria-label={t('learn')} onClose={onClose}>
      <header>
        <span>{t('guideStep', { number: number + 1, total: STEPS.length })}</span>
        <button class="secondary" onClick={close}>
          {t('close')}
        </button>
      </header>
      <div class="guide-body" aria-live="polite">
        <div key={number} class="guide-step">
          <div class="guide-part">
            <h1>{t(title)}</h1>
            <p>{t(text)}</p>
          </div>
          {Example && <Example />}
          {exercise && <Try exercise={exercise} onSolved={() => next.current?.focus()} />}
        </div>
      </div>
      <footer>
        {number > 0 && (
          <button class="secondary" onClick={() => setNumber(number - 1)}>
            {t('back')}
          </button>
        )}
        <button ref={next} class="guide-next" autofocus onClick={last ? (onStart ?? close) : () => setNumber(number + 1)}>
          {t(!last ? 'next' : onStart ? 'start' : 'close')}
        </button>
      </footer>
    </dialog>
  );
}

/** A trick, and what it is worth. */
function Trick() {
  const cards = [new CardOf('A', '♣'), new CardOf('4', '♣')];
  return (
    <figure class="guide-cards">
      {cards.map((card) => (
        <Card card={card} />
      ))}
      <figcaption>{t('guidePoints', { points: cards.reduce((sum, card) => sum + card.points(), 0) })}</figcaption>
    </figure>
  );
}

/** Every rank, from the strongest, over its points. */
function Ranks() {
  return (
    <ol class="guide-ranks">
      {[...RANKS].map(([rank, points]) => (
        <li class={points >= 10 ? 'high' : points === 0 ? 'none' : ''}>
          <Card card={new CardOf(rank, '♠')} />
          {points}
        </li>
      ))}
    </ol>
  );
}

/** The pile, with the trump card under it. */
function Pile() {
  return (
    <figure class="guide-cards">
      <div class="guide-pile">
        <Card card={new CardOf('K', '♥')} />
        <span class="card back"></span>
      </div>
      <figcaption>{t('trump', { suit: '♥' })}</figcaption>
    </figure>
  );
}

/** @param {{ exercise: Exercise, onSolved: () => void }} props */
function Try({ exercise, onSolved }) {
  const { goal, trump, led, hand } = exercise;
  const [tried, setTried] = useState(/** @type {CardOf | null} */ (null));
  const result = tried && answer(exercise, tried);
  const solved = result?.right === true;

  /** @param {CardOf} card */
  const choose = (card) => {
    setTried(card);
    if (answer(exercise, card).right) onSolved();
  };

  /** @returns {string} */
  const comment = () => {
    if (!tried || !result) return '';
    const params = { card: `${tried.rank}${tried.suit}`, led: `${led.rank}${led.suit}`, points: result.points };
    if (goal === 'save') return t(solved ? 'guideSaved' : 'guideWasted', { ...params, points: solved ? result.points : tried.points() });
    if (solved) return t('guideWon', params);
    return t(tried.suit === led.suit ? 'guideLower' : 'guideOtherSuit', params);
  };

  return (
    <div class="guide-part">
      <div class="guide-cards guide-trick">
        <div class={solved && !result.wins ? 'winner' : ''}>
          <Card card={led} />
          {t('opponent')}
        </div>
        <div class={solved && result.wins ? 'winner' : ''}>
          {solved && tried ? <Card card={tried} /> : <span class="guide-slot">?</span>}
          {t('guideYou')}
        </div>
        {exercise !== EXERCISES.follow && <p class="guide-trump">{t('trump', { suit: trump })}</p>}
      </div>
      <p class={`guide-comment ${solved ? 'right' : ''}`}>{comment() || t('guideChoose')}</p>
      <div class="guide-cards">
        {hand.map((card) => (
          <button class={`guide-card ${solved && card === tried ? 'played' : ''}`} disabled={solved} onClick={() => choose(card)}>
            <Card card={card} />
          </button>
        ))}
      </div>
    </div>
  );
}
