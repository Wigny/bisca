// @ts-check
/** @file Which screen the address of the page leads to, for the browser's Back to work, and for each table to have a link. */
import { useEffect, useState } from 'preact/hooks';
import { TABLE_ID } from '../online/session.js';

/** Where the page opens. */
export const HOME = '';

/** The list of tables. */
export const TABLES = 'tables';

/** A game against the computer, or the lesson: only here for Back to lead out of it, as neither has a link. */
export const ALONE = 'alone';

/** @returns {string} HOME, TABLES, ALONE, or the id of a table. */
const current = () => {
  const at = location.hash.slice(1);
  return at === TABLES || at === ALONE || TABLE_ID.test(at) ? at : HOME;
};

/** @param {string} at */
export const linkTo = (at) => new URL(at === HOME ? location.pathname : `#${at}`, location.href).href;

/** @returns {{ at: string, go: (at: string, instead?: boolean) => void }} go, instead: for Back not to lead here again. */
export function useAddress() {
  const [at, setAt] = useState(current);
  useEffect(() => {
    const follow = () => setAt(current());
    addEventListener('popstate', follow);
    return () => removeEventListener('popstate', follow);
  }, []);
  return {
    at,
    go: (to, instead = false) => {
      history[instead ? 'replaceState' : 'pushState'](null, '', linkTo(to));
      setAt(to);
    },
  };
}
