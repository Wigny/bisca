// @ts-check
/** @file Notifications of the browser, for who is looking elsewhere when a friend comes, or when the game starts: a button for them, and showing them. */
import { useState } from 'preact/hooks';
import { t } from './i18n.js';

/** Some browsers have none, as Safari on an iPhone until the page is added to the home screen. */
const supported = 'Notification' in globalThis;

const allowed = () => supported && Notification.permission === 'granted';

/**
 * Asks to allow them, which browsers only take from a click. Once allowed, it is gone: the browser's settings turn them off.
 * @param {{ label: string }} props label: what this person would be told of.
 */
export function NotifyButton({ label }) {
  const [done, setDone] = useState(allowed);
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!supported || done) return null;

  const ask = async () => {
    setAsking(true);
    setFailed(false);
    await Notification.requestPermission();
    setAsking(false);
    setDone(allowed());
    setFailed(!allowed());
  };

  return (
    <>
      <button class="notify-button" disabled={asking} aria-label={label} title={label} onClick={ask}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M5 17h14c-1.5-1.5-2-3-2-7a5 5 0 0 0-10 0c0 4-.5 5.5-2 7zM10 20.5h4" />
        </svg>
      </button>
      {failed && (
        <p class="notify-failed" role="alert">
          {t('notifyFailed')}
        </p>
      )}
    </>
  );
}

/**
 * Tells the host that someone came. If they come back, it replaces their last notification, without another sound.
 * @param {string} id
 * @param {string} name
 */
export const notifyArrival = (id, name) => notify(id, t('arrived', { name }));

/**
 * Tells a guest that the host started the game.
 * @param {string} name The host's.
 * @param {number} deal Tells one game from the next.
 */
export const notifyStart = (name, deal) => notify(`start-${deal}`, t('started', { name }));

/**
 * Shows a notification, if the person allowed it and is not at the page to see for themselves.
 * @param {string} tag It replaces another with the same.
 * @param {string} title
 */
async function notify(tag, title) {
  if (!allowed() || document.hasFocus()) return;
  const options = { tag: `bisca-${tag}`, icon: new URL('images/icon-192.png', document.baseURI).href };
  try {
    const notification = new Notification(title, options);
    notification.onclick = () => {
      window.focus();
      notification.close();
    };
  } catch {
    // Chrome on Android only lets the service worker show them, which then takes the click: sw.js.
    const worker = await navigator.serviceWorker?.getRegistration();
    await worker?.showNotification(title, { ...options, data: location.href }).catch(() => {});
  }
}
