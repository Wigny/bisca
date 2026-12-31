// @ts-check
/** @file Notifications of the browser, for who is looking elsewhere while they wait at a table: asking to allow them, and showing them. */
import { useEffect, useRef, useState } from 'preact/hooks';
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
 * @param {{ children: import('preact').ComponentChildren }} props children: what takes its place once they answered, as the browser does not ask again.
 */
export function NotifyButton({ children }) {
  const [answer, setAnswer] = useState(permission);
  if (answer !== 'default') return <>{children}</>;
  return (
    <button class="quiet notify" onClick={() => Notification.requestPermission().then(setAnswer)}>
      {t('notifyMe')}
    </button>
  );
}

/**
 * Notifies this person, while they are away, of who comes to their table, and of its game starting:
 * they said that they were ready, and may have gone elsewhere until the others were.
 * @param {import('../online/session.js').Table | null} table Null at none.
 */
export function useNotifications(table) {
  const before = useRef(/** @type {typeof table} */ (null));
  useEffect(() => {
    const last = before.current;
    // The host's own list of people changes in place.
    before.current = table && { ...table, people: [...table.people] };
    // Whoever just came, or reloaded the page, finds things as they are.
    if (!table || last?.id !== table.id || last.you === -1) return;
    if (table.started) {
      if (!last.started && table.seat !== null) notify(`start-${table.deal}`, t('started'));
      return;
    }
    // As a game ends, those who come back to the table were there. Whoever comes again replaces their last notification, without another sound.
    if (last.started) return;
    for (const { id, name } of table.people) if (!last.people.some((person) => person.id === id)) notify(id, t('arrived', { name }));
  });
}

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
