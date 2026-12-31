// @ts-check
/** @file The tables of friends: join one, or open another. */
import { Icon } from './icons.jsx';
import { t } from './i18n.js';
import { useAfter } from './clock.js';
import { useHeading } from './title.js';
import { MAX_PEOPLE } from '../online/session.js';

/** @typedef {import('../online/session.js').Table} Table */

/** How long to look for tables before saying that there are none. */
const LOOK_MS = 6000;

/** @param {Table} table */
const isFull = ({ people }) => people.length >= MAX_PEOPLE;

/** @param {Table} table */
const canJoin = (table) => !table.started && !isFull(table);

/**
 * @param {object} props
 * @param {string | null} props.away Why this person cannot play others here, if so.
 * @param {string | null} [props.notice] What became of the table they were at, or wanted.
 * @param {readonly Table[]} [props.tables]
 * @param {(id: string) => void} [props.onJoin]
 * @param {() => void} [props.onOpen] Nothing can be done before it is there.
 * @param {(() => void) | null} [props.onRetry] Connects again, if the network did not let us.
 * @param {() => void} props.onBack
 */
export function Tables({ away, notice = null, tables = [], onJoin, onOpen, onRetry = null, onBack }) {
  const looked = useAfter(true, LOOK_MS);
  const heading = useHeading();
  // Those to join first, as there may be more than fit.
  const listed = [...tables].sort((a, b) => Number(canJoin(b)) - Number(canJoin(a)));
  const list = () => {
    if (away !== null) return <Searching done>{away}</Searching>;
    if (listed.length > 0) {
      return (
        <ul class="tables">
          {listed.map((table) => (
            <Listed key={table.id} table={table} onJoin={() => onJoin?.(table.id)} />
          ))}
        </ul>
      );
    }
    if (onRetry) return <Failed onRetry={onRetry} />;
    return <Searching done={looked}>{t(looked ? 'noTables' : 'looking')}</Searching>;
  };
  return (
    <section class="setup menu">
      <h1 ref={heading} tabIndex={-1}>
        {t('playFriends')}
      </h1>
      {notice && (
        <p class="notice" role="status">
          {notice}
        </p>
      )}
      {list()}
      {away === null && (
        <button class={`with-icon ${listed.some(canJoin) ? 'secondary' : ''}`} disabled={!onOpen} onClick={onOpen}>
          <Icon name="open" />
          {t('openTable')}
        </button>
      )}
      <button class="quiet with-icon" onClick={onBack}>
        <Icon name="back" />
        {t('back')}
      </button>
    </section>
  );
}

/** @param {{ done: boolean, children: import('preact').ComponentChildren }} props done: it still looks, but said what there is. */
export function Searching({ done, children }) {
  return (
    <div class="searching">
      {!done && <span class="spinner" aria-hidden="true" />}
      <p role="status">{children}</p>
    </div>
  );
}

/** @param {{ onRetry: () => void }} props */
export function Failed({ onRetry }) {
  return (
    <div class="searching">
      <p role="alert">{t('connectionFailed')}</p>
      <button class="secondary" onClick={onRetry}>
        {t('tryAgain')}
      </button>
    </div>
  );
}

/** @param {{ table: Table, onJoin: () => void }} props */
function Listed({ table, onJoin }) {
  const { people, started } = table;
  const [{ name }, ...others] = people;
  const about = (
    <>
      <span class="about">
        <strong>{t('tableOf', { name })}</strong>
        <small>
          {t('countOf', { count: people.length, most: MAX_PEOPLE })}
          {others.length > 0 && <> · {others.map((person) => person.name).join(', ')}</>}
        </small>
      </span>
      <span class="join">{t(started ? 'playing' : isFull(table) ? 'full' : 'join')}</span>
    </>
  );
  if (!canJoin(table)) return <li>{about}</li>;
  return (
    <li>
      <button aria-label={t('joinTableOf', { name })} onClick={onJoin}>
        {about}
      </button>
    </li>
  );
}
