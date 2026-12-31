// @ts-check
/** @file Time, as the screens need it. */
import { useEffect, useState } from 'preact/hooks';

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
