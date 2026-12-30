// @ts-check
/** @file Notifications of the browser, for a host who is looking elsewhere when a friend comes: a button for them, and showing them. */
import { useState } from 'preact/hooks';
import { t } from './i18n.js';

/** Kept in this browser while they are on. */
const NOTIFY_KEY = 'bisca:notify';

/** Some browsers have none, as Safari on an iPhone until the page is added to the home screen. */
const supported = 'Notification' in globalThis;

/** Whether the person turned them on, and the browser still allows them. */
const areOn = () => supported && Notification.permission === 'granted' && localStorage.getItem(NOTIFY_KEY) !== null;

/** Turns them on, asking to allow them the first time, which browsers only take from a click, or off. */
export function NotifyButton() {
  const [on, setOn] = useState(areOn);
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!supported) return null;

  const toggle = async () => {
    setFailed(false);
    if (on) {
      localStorage.removeItem(NOTIFY_KEY);
      return setOn(false);
    }
    setAsking(true);
    const allowed = (await Notification.requestPermission()) === 'granted';
    setAsking(false);
    if (allowed) localStorage.setItem(NOTIFY_KEY, 'on');
    setOn(allowed);
    setFailed(!allowed);
  };

  const label = t(on ? 'notifyOff' : 'notifyOn');
  return (
    <>
      <button class={`notify-button ${on ? 'on' : ''}`} disabled={asking} aria-label={label} title={label} onClick={toggle}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M5 17h14c-1.5-1.5-2-3-2-7a5 5 0 0 0-10 0c0 4-.5 5.5-2 7zM10 20.5h4" />
          {!on && <path d="M4 4l16 16" />}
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
 * Tells the host that someone came, if they turned it on and are not at the page to see it.
 * @param {string} id Whoever comes back replaces their last notification, without another sound.
 * @param {string} name
 */
export async function notifyArrival(id, name) {
  if (!areOn() || document.hasFocus()) return;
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
