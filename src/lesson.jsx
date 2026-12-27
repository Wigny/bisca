// @ts-check
/**
 * @file A first game for who has never played: Bisca for 2 against the computer, at
 * the same table as any other, with a coach beside it. It is played only here, so
 * a host or a guest can learn while others arrive.
 */
import { useEffect, useState } from 'preact/hooks';
import { quickCard } from './bot.js';
import { Coach, LEARNER, firstGame, hintFor } from './coach.js';
import { t } from './i18n.js';
import { botThinks } from './pace.js';
import { QuitButton } from './play.jsx';
import { cardFromJSON, layDown } from './rules.js';
import { Table } from './ui.jsx';

/**
 * @param {{ onClose: () => void, onStart?: () => void }} props
 *   onStart: starts a game of their own at the end, where this person can.
 */
export function Lesson({ onClose, onStart }) {
  const [{ game, coach }] = useState(() => ({ game: firstGame(), coach: new Coach() }));
  // The coach is asked once for each view, as it remembers what it has said.
  const look = () => {
    const view = game.viewFor(LEARNER);
    return { view, comment: coach.see(view) };
  };
  const [{ view, comment }, setSeen] = useState(look);

  /**
   * Plays a card, and stops at a trick it completes, if there is something to say of it.
   * @param {import('./rules.js').Card} card
   */
  const play = (card) => {
    const laid = layDown(view, { seat: game.turn, card });
    game.play(game.turn, card);
    const verdict = laid.trick.length === laid.players ? coach.judge(laid) : null;
    setSeen(verdict ? { view: laid, comment: verdict } : look());
  };
  const goOn = () => {
    const stopped = view.trick.length === view.players;
    setSeen(stopped ? look() : { view, comment: { ...comment, wait: false } });
  };

  useEffect(() => {
    if (view.result || view.turn === LEARNER || comment.wait) return;
    let left = false;
    botThinks().then(() => {
      if (!left) play(quickCard(game.viewFor(game.turn)));
    });
    return () => {
      left = true;
    };
  }, [view, comment]);

  /** @param {import('./rules.js').CardData} data */
  const choose = (data) => {
    const card = cardFromJSON(data);
    coach.chose(view, card);
    play(card);
  };

  const next = (
    <div class="next">
      {onStart && (
        <button class="new-game" onClick={onStart}>
          {t('newGame')}
        </button>
      )}
      <button class={onStart ? 'secondary' : ''} onClick={onClose}>
        {t('backToLobby')}
      </button>
    </div>
  );
  return (
    <div class="lesson">
      <Table
        view={view}
        names={[null, null]}
        onPlay={choose}
        onExchange={() => {}}
        next={next}
        hintFor={coach.hinting ? (card) => hintFor(view, card) : undefined}
      />
      <aside class="coach" aria-label={t('learn')}>
        <div>
          <p role="status">{t(comment.key, comment.params)}</p>{' '}
          {comment.wait && (
            <button autofocus onClick={goOn}>
              {t('continue')}
            </button>
          )}
        </div>
      </aside>
      <QuitButton text={t('quitLesson')} onQuit={onClose} />
    </div>
  );
}
