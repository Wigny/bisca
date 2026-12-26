// @ts-check
/** @file Asking people their name, before they come to a table. */
import { h } from 'preact';
import { useState } from 'preact/hooks';
import htm from 'htm';
import { t } from './i18n.js';
import { MAX_NAME_LENGTH } from './session.js';

const html = htm.bind(h);

const NAME_KEY = 'bisca:name';

/** @returns {string | null} The name last used in this browser, to suggest it. */
export const lastName = () => localStorage.getItem(NAME_KEY);

/** @returns {string | null} The name given in this tab, which a reload does not ask again. */
export const currentName = () => sessionStorage.getItem(NAME_KEY);

/** @param {{ onDone: (name: string) => void }} props */
export function NameForm({ onDone }) {
  const [name, setName] = useState(lastName() ?? '');

  /** @param {Event} event */
  const submit = (event) => {
    event.preventDefault();
    localStorage.setItem(NAME_KEY, name.trim());
    sessionStorage.setItem(NAME_KEY, name.trim());
    onDone(name.trim());
  };

  return html`
    <form class="setup" onSubmit=${submit}>
      <h1>Bisca</h1>
      <label for="name">${t('yourName')}</label>
      <input
        id="name"
        autofocus
        autocomplete="nickname"
        maxlength=${MAX_NAME_LENGTH}
        value=${name}
        onInput=${(/** @type {{ currentTarget: HTMLInputElement }} */ event) => setName(event.currentTarget.value)}
      />
      <button disabled=${!name.trim()}>${t('continue')}</button>
    </form>
  `;
}
