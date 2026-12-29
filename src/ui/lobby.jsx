// @ts-check
/** @file Before a game starts: who is there, how friends come in, and who plays with whom. */
import { useEffect, useState } from 'preact/hooks';
import { t } from './i18n.js';
import { Lesson } from './lesson.jsx';
import { NameForm } from './name.jsx';
import { MAX_PLAYERS } from '../online/session.js';

/** @typedef {import('../online/session.js').Person} Person */

/**
 * The people there, and the seats still empty at a table of 2 or, with a third person, of 4.
 * Who is on their own can also learn to play; with friends there, it is time to play with them.
 * @param {{ people: string[], onRename: (name: string) => void, invite?: import('preact').ComponentChildren, onStart?: () => void, children?: unknown }} props
 *   onRename: tells everyone the new name of this person, already saved.
 *   invite: takes the place of the empty seats, while anyone else can play.
 *   onStart: starts a game after the lesson, for a host on their own.
 *   children: what the host can do, or what a guest waits for.
 */
export function Lobby({ people, onRename, invite, onStart, children }) {
  const [learning, setLearning] = useState(false);
  const [renaming, setRenaming] = useState(false);
  if (learning) return <Lesson onClose={() => setLearning(false)} onStart={onStart} />;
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
          <li>
            {name} {i >= MAX_PLAYERS && <small>{t('leftOut')}</small>}
          </li>
        ))}
        {Array.from({ length: empty }, () => (
          <li class="empty">{t('emptySeat')}</li>
        ))}
        {inviting && <li class="invite">{invite}</li>}
      </ul>
      {children}
      {people.length === 1 && (
        <button class="secondary" onClick={() => setLearning(true)}>
          {t('learn')}
        </button>
      )}
      <button class="quiet" onClick={() => setRenaming(true)}>
        {t('changeName')}
      </button>
    </section>
  );
}

/**
 * Offers a link through the browser's share dialog or, without one, copies it.
 * @param {string} url
 * @returns {Promise<boolean>} Whether it was copied.
 */
async function share(url) {
  try {
    if (navigator.share) {
      await navigator.share({ title: 'Bisca', url });
      return false;
    }
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return false;
  }
  return navigator.clipboard.writeText(url).then(() => true, () => false);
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
