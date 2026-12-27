// @ts-check
/**
 * @file A guest's copy of each deal that the host tells of: got, kept, and sent to the
 * others. With a bot for a partner, its copy is here too, as it plays here.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { dealsOf, isBot, isFair } from './deal.js';
import { Post } from './post.js';
import { forgetDeals, saveDeals, savedDeals } from './saved.js';
import { HOST } from './session.js';

/** @typedef {import('./deal.js').SharedDeal} SharedDeal */
/** @typedef {import('./session.js').State} State */
/** @typedef {import('./net.js').Connection} Connection */

export function useFollowedDeal() {
  const post = useRef(/** @type {Post | null} */ (null));
  const [version, setVersion] = useState(0);

  // Once we leave, a deal may still be working, and is no longer ours to save.
  useEffect(() => () => void (post.current = null), []);

  /** Saves the deal before sending any of it: what the others have must not be lost here. */
  const changed = () => {
    if (!post.current) return;
    saveDeals(post.current.deals);
    post.current.tell();
    setVersion((v) => v + 1);
  };

  return {
    version,

    /** @returns {readonly SharedDeal[]} Our own first, and then our bot's. Empty without a deal. */
    get deals() {
      return post.current?.deals ?? [];
    },

    /**
     * Has our copy of the deal that the host tells of, if they do.
     * @param {Connection} connection
     * @param {string} hostId
     * @param {State} table
     */
    follow: (connection, hostId, { terms, seat }) => {
      const last = post.current?.deals[0];
      if (last && last.terms.id === terms?.id) return;
      if (last) forgetDeals(last.terms.id);
      post.current = null;
      if (!terms || seat === null) return;
      const ids = terms.ids.map((id) => (id === HOST ? hostId : id));
      if (ids[seat] !== connection.id || isBot(ids, seat)) throw new Error('not our seat');
      if (!isFair(ids)) throw new Error('someone would have the cards of an opponent');
      const onChange = () => {
        if (post.current?.deals === deals) changed();
      };
      const deals = savedDeals(terms.id, onChange) ?? dealsOf({ ...terms, ids }, connection.id, onChange);
      post.current = new Post(deals, connection.send);
      saveDeals(deals);
      post.current.greet();
      changed();
    },

    /**
     * @param {string} from
     * @param {any} delivery
     */
    receive: (from, delivery) => {
      post.current?.receive(from, delivery);
      changed();
    },

    /** @param {string} id Someone who came back. */
    resend: (id) => {
      post.current?.forget(id);
      changed();
    },
  };
}
