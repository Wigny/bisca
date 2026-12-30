// @ts-check
/** @file Notifications of the browser, for who is looking elsewhere when a friend comes, or when a game starts or ends: a button to allow them, and showing them. */
import { useState } from 'preact/hooks';
import { t } from './i18n.js';

/** @returns {NotificationPermission} Some browsers have none, as Safari on an iPhone until the page is added to the home screen. */
const permission = () => ('Notification' in globalThis ? Notification.permission : 'denied');

/**
 * How long to wait for an answer: some ignore the question, and browsers may not even show it.
 * Not longer, as browsers only let a page share within some 5 seconds of a click.
 */
const PATIENCE_MS = 3000;

/** Asks to allow them, unless the person has answered before. Call it soon after a click, or some browsers do not ask. */
export const askToNotify = () =>
  permission() === 'default'
    ? Promise.race([Notification.requestPermission(), new Promise((resolve) => setTimeout(resolve, PATIENCE_MS))])
    : Promise.resolve();

/**
 * Offers them where the person waits for something, for the reason to be clear before the browser asks.
 * Gone once they answer, as the browser does not ask again.
 */
export function NotifyButton() {
  const [answer, setAnswer] = useState(permission);
  if (answer !== 'default') return null;
  return (
    <button class="quiet notify" onClick={() => Notification.requestPermission().then(setAnswer)}>
      {t('notifyMe')}
    </button>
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
 * @param {number} deal Tells one game from the next.
 */
export const notifyStart = (deal) => notify(`start-${deal}`, t('started'));

/**
 * Tells a guest without a seat that the game ended.
 * @param {number} deal
 */
export const notifyEnd = (deal) => notify(`end-${deal}`, t('gameEnded'));

/**
 * Shows a notification, if the person allowed it and is not at the page to see for themselves.
 * @param {string} tag It replaces another with the same.
 * @param {string} title
 */
async function notify(tag, title) {
  if (permission() !== 'granted' || document.hasFocus()) return;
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
