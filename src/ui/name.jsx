// @ts-check
/** @file Asking people their name, before they come to a table, or to change it in the lobby. */
import { useState } from 'preact/hooks';
import { t } from './i18n.js';
import { MAX_NAME_LENGTH } from '../online/session.js';

const NAME_KEY = 'bisca:name';

/** @returns {string | null} The name given in this browser, which is not asked again. */
export const savedName = () => localStorage.getItem(NAME_KEY);

/** @param {{ onDone: (name: string) => void, onBack?: () => void }} props onBack: leaves the name as it was, if there is one. */
export function NameForm({ onDone, onBack }) {
  const [name, setName] = useState(savedName() ?? '');

  /** @param {Event} event */
  const submit = (event) => {
    event.preventDefault();
    localStorage.setItem(NAME_KEY, name.trim());
    onDone(name.trim());
  };

  return (
    <form class="setup" onSubmit={submit}>
      <h1>Bisca</h1>
      <label for="name">{t('yourName')}</label>
      <input
        id="name"
        autofocus
        autocomplete="nickname"
        maxlength={MAX_NAME_LENGTH}
        value={name}
        onInput={(/** @type {{ currentTarget: HTMLInputElement }} */ event) => setName(event.currentTarget.value)}
      />
      <button disabled={!name.trim()}>{t('continue')}</button>
      {onBack && (
        <button type="button" class="quiet" onClick={onBack}>
          {t('back')}
        </button>
      )}
    </form>
  );
}
