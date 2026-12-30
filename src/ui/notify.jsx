// @ts-check
/** @file Notifications of the browser, for a host who is looking elsewhere when a friend comes. */
import { useState } from 'preact/hooks';
import { t } from './i18n.js';

/** Some browsers have none, as Safari on an iPhone until the page is added to the home screen. */
const permission = () => ('Notification' in globalThis ? Notification.permission : 'denied');

/** Asks to allow them, which browsers only take from a click. Gone once the person has answered. */
export function NotifyButton() {
  const [answer, setAnswer] = useState(permission);
  if (answer !== 'default') return null;
  return (
    <button class="quiet" onClick={() => Notification.requestPermission().then(setAnswer)}>
      {t('notifyMe')}
    </button>
  );
}

/**
 * Tells the host that someone came, if they allowed it and are not at the page to see it.
 * @param {string} id Whoever comes back replaces their last notification, without another sound.
 * @param {string} name
 */
export async function notifyArrival(id, name) {
  if (permission() !== 'granted' || document.hasFocus()) return;
  const title = t('arrived', { name });
  const options = { tag: `bisca-${id}`, icon: new URL('images/icon-192.png', document.baseURI).href };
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
