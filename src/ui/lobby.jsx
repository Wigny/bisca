// @ts-check
/** @file Before a game starts: who is there, how friends come in, and who plays with whom. */
import { useEffect, useState } from 'preact/hooks';
import { t } from './i18n.js';
import { NameForm } from './name.jsx';
import { askToNotify } from './notify.jsx';
import { MAX_PLAYERS } from '../online/session.js';

/** @typedef {import('../online/session.js').Person} Person */

/**
 * The people there, and the seats still empty at a table of 2 or, with a third person, of 4.
 * Who is on their own can also learn to play; with friends there, it is time to play with them.
 * @param {{ people: string[], you: number, onRename: (name: string) => void, invite?: import('preact').ComponentChildren, onLearn?: () => void, children?: unknown }} props
 *   you: which of them this person is, who can change their name.
 *   onRename: tells everyone the new name of this person, already saved.
 *   invite: takes the place of the empty seats, while anyone else can play.
 *   onLearn: starts the lesson, where this person can.
 *   children: what the host can do, or what a guest waits for.
 */
export function Lobby({ people, you, onRename, invite, onLearn, children }) {
  const [renaming, setRenaming] = useState(false);
  if (renaming) {
    const rename = (/** @type {string} */ name) => {
      onRename(name);
      setRenaming(false);
    };
    return <NameForm onDone={rename} onBack={() => setRenaming(false)} />;
  }
  const inviting = Boolean(invite) && people.length < MAX_PLAYERS;
  const empty = inviting ? 0 : Math.max(0, (people.length <= 2 ? 2 : MAX_PLAYERS) - people.length);
  return (
    <section class="setup lobby">
      <h1>Bisca</h1>
      <ul class="people">
        {people.map((name, i) => (
          <li class={i === you ? 'you' : ''}>
            {name} {i >= MAX_PLAYERS && <small>{t('leftOut')}</small>}
            {i === you && (
              <button class="rename" aria-label={t('changeName')} title={t('changeName')} onClick={() => setRenaming(true)}>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M4 20l1-5L16 4l4 4L9 19zM13.5 6.5l4 4" />
                </svg>
              </button>
            )}
          </li>
        ))}
        {Array.from({ length: empty }, () => (
          <li class="empty">{t('emptySeat')}</li>
        ))}
        {inviting && <li class="invite">{invite}</li>}
      </ul>
      {children}
      {onLearn && people.length === 1 && (
        <button class="secondary" onClick={onLearn}>
          {t('learn')}
        </button>
      )}
    </section>
  );
}

/**
 * Offers a link through the browser's share dialog or, without one, copies it. Whoever invites
 * may want to be notified of who joins, so this is when the browser asks.
 * @param {string} url
 * @returns {Promise<boolean>} Whether it was copied.
 */
async function share(url) {
  try {
    if (navigator.share) {
      // Before, as on a phone sharing leads to another app.
      await askToNotify();
      await navigator.share({ title: 'Bisca', url });
      return false;
    }
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return false;
  }
  const copied = await navigator.clipboard.writeText(url).then(() => true, () => false);
  // After, as the question takes the focus, without which nothing is copied.
  askToNotify();
  return copied;
}

/** How long the button says that the link was copied. */
const COPIED_MS = 2000;

/**
 * Invites friends in one click, even the first, when there is no link yet.
 * @param {{ link: string | null, onOpen: () => void }} props onOpen: asks for a link.
 */
export function Invite({ link, onOpen }) {
  const [waiting, setWaiting] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!waiting || link === null) return;
    setWaiting(false);
    share(link).then(setCopied);
  }, [waiting, link]);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);

  const invite = () => {
    setWaiting(true);
    if (link === null) onOpen();
  };
  return (
    <button disabled={waiting} onClick={invite}>
      {t(copied ? 'copied' : 'inviteFriends')}
    </button>
  );
}

/**
 * In Bisca Mineira, the host picks who plays with them: a friend or, when there
 * are only two, the computer.
 * @param {{ friends: Person[], onChoose: (partner: string | null) => void, onBack: () => void }} props
 */
export function PartnerChoice({ friends, onChoose, onBack }) {
  return (
    <section class="setup">
      <h1>{t('choosePartner')}</h1>
      {friends.map(({ id, name }) => (
        <button key={id} onClick={() => onChoose(id)}>
          {name}
        </button>
      ))}
      {friends.length === 2 && <button onClick={() => onChoose(null)}>{t('computer')}</button>}
      <button class="quiet" onClick={onBack}>
        {t('back')}
      </button>
    </section>
  );
}
