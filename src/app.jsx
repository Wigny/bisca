// @ts-check
/** @file The page. */
import { render } from 'preact';
import { Home } from './ui/home.jsx';
import { tidyGames } from './online/saved.js';

/** Where all who play with friends meet. The preview of a pull request, under a path of its own, has its own too. */
const ROOM = new URL('.', location.href).pathname;

tidyGames();

// Lets the page open without internet from then on. Without it, as in a private window, all else works.
if (import.meta.env.PROD) navigator.serviceWorker?.register('./sw.js').catch(() => {});

render(<Home room={ROOM} />, /** @type {HTMLElement} */ (document.getElementById('app')));
