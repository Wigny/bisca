// @ts-check
/**
 * @file Connects the people in a room to each other. The only module that knows
 * how: to change the provider, rewrite connect() with the same contract. That is
 * an id for each person which others cannot fake and which stays the same when
 * they reload the page, text sent from one to another, and voice sent to everyone.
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
 * @property {(id: string, stream: MediaStream) => void} onVoice Someone can be heard. Called again when they reconnect.
 * @property {() => void} onFail Someone could not be reached. They may still be, later.
 */

/**
 * @typedef {object} Connection
 * @property {string} id Our own.
 * @property {(to: string, text: string) => void} send Lost if they are not connected.
 * @property {(stream: MediaStream) => void} talk Sends our voice to everyone, now or once they join. Call it once.
 * @property {() => void} close
 */

/** Settles once we have left the last room: the same one cannot be joined before. */
let left = Promise.resolve();

/**
 * @param {string} room
 * @param {Events} events
 * @returns {Promise<Connection>}
 */
export async function connect(room, { onJoin, onLeave, onMessage, onVoice, onFail }) {
  /** @type {MediaStream | null} */
  let voice = null;
  const { joinRoom } = await import('@trystero-p2p/nostr');
  await left;
  const joined = joinRoom({ appId: APP_ID }, room);
  const messages = joined.makeAction('message');
  messages.onMessage((text, { userId }) => onMessage(userId, String(text)));
  joined.onPeerStream((stream, { userId }) => onVoice(userId, stream));
  joined.onPeerJoin(({ peerId, userId }) => {
    if (voice) joined.addStream(voice, { target: peerId }).catch(() => {});
    onJoin(userId);
  });
  joined.onUserLeave(({ userId }) => onLeave(userId));
  joined.onError(({ code }) => {
    if (code === 'peer-connect-failed' || code === 'relay-failed') onFail();
  });
  const { userId } = await joined.getSelf();
  return {
    id: userId,
    send: (to, text) => void messages.send(text, { target: to }).catch(() => {}),
    talk: (stream) => {
      voice = stream;
      joined.addStream(stream).catch(() => {});
    },
    close: () => {
      left = joined.leave().catch(() => {});
    },
  };
}
