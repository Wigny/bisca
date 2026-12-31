// @ts-check
/** @file Time, as the screens need it: whether some has passed, and how long until something happens by itself. The clock that counts is that of whoever runs the table. */
import { useEffect, useState } from 'preact/hooks';
import { CLOCK_MS } from '../online/session.js';

/**
 * @param {boolean} on
 * @param {number} ms
 * @returns {boolean} Whether it has been on for that long.
 */
export function useAfter(on, ms) {
  const [after, setAfter] = useState(false);
  useEffect(() => {
    setAfter(false);
    if (!on) return;
    const timer = setTimeout(() => setAfter(true), ms);
    return () => clearTimeout(timer);
  }, [on]);
  return on && after;
}

/**
 * @param {import('../online/session.js').Clock | null} clock
 * @returns {number | null} The seconds left, since it was first seen here.
 */
export function useSecondsLeft(clock) {
  const [left, setLeft] = useState(/** @type {{ key: string, seconds: number } | null} */ (null));
  useEffect(() => {
    if (!clock) return setLeft(null);
    const end = performance.now() + CLOCK_MS[clock.kind];
    const show = () => setLeft({ key: clock.key, seconds: Math.max(0, Math.ceil((end - performance.now()) / 1000)) });
    show();
    const timer = setInterval(show, 250);
    return () => clearInterval(timer);
  }, [clock?.key]);
  return clock && left?.key === clock.key ? left.seconds : null;
}
