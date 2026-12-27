// @ts-check
/** @file A guest's copy of each deal that the host tells of: got, kept, and sent to the others. */
import { useEffect, useRef, useState } from 'preact/hooks';
import { SharedDeal } from './deal.js';
import { Post } from './post.js';
import { forgetDeal, saveDeal, savedDeal } from './saved.js';
import { HOST } from './session.js';

/** @typedef {import('./session.js').State} State */
/** @typedef {import('./net.js').Connection} Connection */

export function useFollowedDeal() {
  const post = useRef(/** @type {Post | null} */ (null));
  const [, setVersion] = useState(0);

  // Once we leave, a deal may still be working, and is no longer ours to save.
  useEffect(() => () => void (post.current = null), []);

  /** Saves the deal before sending any of it: what the others have must not be lost here. */
  const changed = () => {
    if (!post.current) return;
    saveDeal(post.current.deal);
    post.current.tell();
    setVersion((v) => v + 1);
  };

  return {
    /** @returns {SharedDeal | null} */
    get deal() {
      return post.current?.deal ?? null;
    },

    /**
     * Has our copy of the deal that the host tells of, if they do.
     * @param {Connection} connection
     * @param {string} hostId
     * @param {State} table
     */
    follow: (connection, hostId, { terms, seat }) => {
      const last = post.current?.deal;
      if (last && last.terms.id === terms?.id) return;
      if (last) forgetDeal(last.terms.id);
      post.current = null;
      if (!terms || seat === null) return;
      const ids = terms.ids.map((id) => (id === HOST ? hostId : id));
      if (ids[seat] !== connection.id) throw new Error('not our seat');
      const onChange = () => {
        if (post.current?.deal === deal) changed();
      };
      const deal = savedDeal(terms.id, onChange) ?? new SharedDeal({ ...terms, ids }, seat, onChange);
      post.current = new Post(deal, connection.send);
      saveDeal(deal);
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
