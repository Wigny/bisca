// @ts-check
/** @file The name of the person, which they give, or change, on the first screen, and must give before they play with friends. */
import { useEffect, useRef, useState } from 'preact/hooks';
import { Icon } from './icons.jsx';
import { t } from './i18n.js';
import { useHeading } from './title.js';
import { MAX_NAME_LENGTH } from '../online/session.js';

const NAME_KEY = 'bisca:name';

/** @returns {string | null} The name given in this browser, which is not asked again. */
export const savedName = () => localStorage.getItem(NAME_KEY);

/** @param {string} name To be there the next time. */
const saveName = (name) => localStorage.setItem(NAME_KEY, name);

/** Of the field. Not a name of any other place, nor of an address: browsers are to offer nothing over it, and those of passwords neither. */
const FIELD = /** @type {const} */ ({ id: 'player', autocomplete: 'off', maxlength: MAX_NAME_LENGTH, 'data-1p-ignore': true, 'data-lpignore': 'true' });

/** @param {{ name: string | null, onRename: (name: string) => void }} props name: null until they give one. */
export function Name({ name, onRename }) {
  /** What was typed so far, while typing. */
  const [draft, setDraft] = useState(name === null ? '' : null);
  const cancelled = useRef(false);
  const input = useRef(/** @type {HTMLInputElement | null} */ (null));
  const editing = draft !== null || name === null;
  useEffect(() => {
    if (editing) input.current?.focus();
  }, [editing]);

  const done = () => {
    const given = cancelled.current ? '' : (draft ?? '').trim();
    cancelled.current = false;
    setDraft(null);
    if (!given || given === name) return;
    saveName(given);
    onRename(given);
  };
  if (!editing) {
    return (
      <div class="name">
        <small>{t('yourName')}</small>
        <span class="who">{name}</span>
        <button class="side" aria-label={t('changeName')} title={t('changeName')} onClick={() => setDraft(name)}>
          <Icon name="edit" />
        </button>
      </div>
    );
  }
  return (
    <form
      class="name"
      onSubmit={(event) => {
        event.preventDefault();
        input.current?.blur();
      }}
    >
      <label for={FIELD.id}>{t('yourName')}</label>
      <input
        ref={input}
        {...FIELD}
        enterkeyhint="done"
        value={draft ?? ''}
        onInput={(/** @type {{ currentTarget: HTMLInputElement }} */ event) => setDraft(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return;
          cancelled.current = true;
          input.current?.blur();
        }}
        onBlur={done}
      />
    </form>
  );
}

/**
 * Asks whoever is to play with friends for their name, before they come to any table, for the others to know them.
 * @param {{ onName: (name: string) => void, onBack: () => void }} props
 */
export function AskName({ onName, onBack }) {
  const [draft, setDraft] = useState('');
  const heading = useHeading();
  const input = useRef(/** @type {HTMLInputElement | null} */ (null));
  useEffect(() => input.current?.focus(), []);
  const given = draft.trim();
  /** @param {Event} event */
  const submit = (event) => {
    event.preventDefault();
    if (!given) return;
    saveName(given);
    onName(given);
  };
  return (
    <form class="setup menu" onSubmit={submit}>
      <h1 ref={heading} tabIndex={-1}>
        {t('playFriends')}
      </h1>
      <p>{t('whyName')}</p>
      <div class="name">
        <label for={FIELD.id}>{t('yourName')}</label>
        <input
          ref={input}
          {...FIELD}
          enterkeyhint="go"
          value={draft}
          onInput={(/** @type {{ currentTarget: HTMLInputElement }} */ event) => setDraft(event.currentTarget.value)}
        />
      </div>
      <button disabled={!given}>{t('continue')}</button>
      <button type="button" class="quiet with-icon" onClick={onBack}>
        <Icon name="back" />
        {t('back')}
      </button>
    </form>
  );
}
