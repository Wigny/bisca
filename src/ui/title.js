// @ts-check
/** @file The heading of a screen, and the title of the page. */
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';

/** What the page is called. */
const TITLE = 'Bisca';

/**
 * Moves the focus to the heading of a screen that takes the place of another, for the keyboard,
 * and screen readers, to go on from there.
 */
export function useHeading() {
  const heading = useRef(/** @type {HTMLHeadingElement | null} */ (null));
  // Before the effects, for a name that is asked for to take it.
  useLayoutEffect(() => heading.current?.focus(), []);
  return heading;
}

/** @param {string | null} news What to tell, before the name of the page, whoever waits in another tab. */
export function useTitle(news) {
  useEffect(() => {
    if (news === null) return;
    document.title = `${news} · ${TITLE}`;
    return () => void (document.title = TITLE);
  }, [news]);
}
