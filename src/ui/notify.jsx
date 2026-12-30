// @ts-check
/** @file Notifications of the browser, for a host who is looking elsewhere when a friend comes: a button for them, and showing them. */
import { useState } from 'preact/hooks';
import { t } from './i18n.js';

/** Some browsers have none, as Safari on an iPhone until the page is added to the home screen. */
const supported = 'Notification' in globalThis;

const allowed = () => supported && Notification.permission === 'granted';

/** Asks to allow them, which browsers only take from a click. Once allowed, it is gone: the browser's settings turn them off. */
export function NotifyButton() {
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
      <button class="notify-button" disabled={asking} aria-label={t('notifyMe')} title={t('notifyMe')} onClick={ask}>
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
 * Tells the host that someone came, if they allowed it and are not at the page to see it.
 * @param {string} id Whoever comes back replaces their last notification, without another sound.
 * @param {string} name
 */
export async function notifyArrival(id, name) {
  if (!allowed() || document.hasFocus()) return;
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
