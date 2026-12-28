// @ts-check
/** @file Runs a deal in the browser of anyone who plays in it, the host or a guest: keeps it, and passes it on to the others. */
import { useEffect, useRef, useState } from 'preact/hooks';
import { Post } from './post.js';

/** @typedef {import('./deal.js').SharedDeal} SharedDeal */
/** @typedef {import('./net.js').Connection} Connection */

/**
 * @param {Connection | null} connection Null until there is one.
 * @param {(deals: readonly SharedDeal[]) => boolean} keep Saves them, if there is room. It is always called
 *   before anything is sent: what the others have must not be lost here.
 */
export function useDeals(connection, keep) {
  const post = useRef(/** @type {Post | null} */ (null));
  const [version, setVersion] = useState(0);
  const [saved, setSaved] = useState(true);
  const latest = useRef({ connection, keep });
  latest.current = { connection, keep };

  // Once we leave, a deal may still be working, and is no longer ours to save.
  const here = useRef(true);
  useEffect(() => () => void (here.current = false), []);

  const run = {
    /** Changes whenever anything does. */
    version,

    /** Whether there was room to save the last change. If not, a reload loses the deal. */
    saved,

    /** @returns {readonly SharedDeal[]} The same deal, as each seat here has it: our own first, and then our bot's. Empty without one. */
    get deals() {
      return post.current?.deals ?? [];
    },

    /** @param {readonly SharedDeal[]} deals To go on with from now on, instead of any others. */
    begin: (deals) => {
      post.current = deals.length > 0 ? new Post(deals, (to, text) => latest.current.connection?.send(to, text)) : null;
      latest.current.keep(deals);
      post.current?.greet();
      run.changed();
    },

    /** To be called after any change. */
    changed: () => {
      if (!here.current) return;
      setSaved(latest.current.keep(run.deals));
      post.current?.tell();
      setVersion((v) => v + 1);
    },

    /**
     * @param {string} from
     * @param {any} delivery
     */
    receive: (from, delivery) => {
      post.current?.receive(from, delivery);
      run.changed();
    },

    /** @param {string} id Someone who came back, and may not have what was last sent. */
    resend: (id) => {
      post.current?.forget(id);
      run.changed();
    },
  };

  useEffect(() => {
    if (!connection) return;
    post.current?.greet();
    run.changed();
  }, [connection]);

  return run;
}
