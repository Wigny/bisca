// @ts-check
/**
 * @file Connects the people in a room to each other. The only module that knows
 * how: to change the provider, rewrite connect() with the same contract. That is
 * an id for each person which others cannot fake and which stays the same when
 * they reload the page, and text sent from one to another.
 *
 * It uses Trystero, which introduces browsers to each other through public Nostr
 * relays; after that, they talk directly.
 */

/** Keeps our rooms apart from those of other apps on the same relays. */
const APP_ID = 'wigny.github.io/bisca';

/**
 * @typedef {object} Events
 * @property {(id: string) => void} onJoin Called again for the same person when they reconnect.
 * @property {(id: string) => void} onLeave
 * @property {(id: string, text: string) => void} onMessage
 * @property {() => void} onFail Someone could not be reached. They may still be, later.
 */

/**
 * @typedef {object} Connection
 * @property {string} id Our own.
 * @property {(to: string, text: string) => void} send Lost if they are not connected.
 * @property {() => void} close
 */

/**
 * @param {string} room
 * @param {Events} events
 * @returns {Promise<Connection>}
 */
export async function connect(room, { onJoin, onLeave, onMessage, onFail }) {
  const { joinRoom } = await import('@trystero-p2p/nostr');
  const joined = joinRoom({ appId: APP_ID }, room);
  const messages = joined.makeAction('message');
  messages.onMessage((text, { userId }) => onMessage(userId, String(text)));
  joined.onPeerJoin(({ userId }) => onJoin(userId));
  joined.onUserLeave(({ userId }) => onLeave(userId));
  joined.onError(({ code }) => {
    if (code === 'peer-connect-failed' || code === 'relay-failed') onFail();
  });
  const { userId } = await joined.getSelf();
  return {
    id: userId,
    send: (to, text) => void messages.send(text, { target: to }).catch(() => {}),
    close: () => void joined.leave(),
  };
}
