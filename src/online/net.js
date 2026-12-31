// @ts-check
/**
 * @file Connects the people in a room to each other. The only module that knows
 * how: to change the provider, rewrite connect() with the same contract. That is
 * an id for each person which others cannot fake and which stays the same when
 * they reload the page, text sent from one to another, and words
 * and voice sent to those of them at our table.
 *
 * It uses Trystero, which introduces browsers to each other through public Nostr
 * relays; after that, they talk directly, or through a TURN server if their
 * networks do not let them.
 */

/** Keeps our room apart from those of other apps on the same relays. */
const APP_ID = 'wigny.github.io/bisca';

/**
 * The TURN server of Metered, if the site was built with an account there. Anyone can
 * read these in the page, so they must be of a free plan, which stops at its limit.
 * The second address looks like any secure site, for networks that let nothing else out.
 */
const username = import.meta.env.VITE_TURN_USERNAME;
const credential = import.meta.env.VITE_TURN_CREDENTIAL;
const TURN = username && credential
  ? [{ urls: ['turn:standard.relay.metered.ca:80', 'turns:standard.relay.metered.ca:443?transport=tcp'], username, credential }]
  : [];

/**
 * @typedef {object} Events
 * @property {(id: string) => void} onJoin Called again for the same person when they reconnect.
 * @property {(id: string) => void} onLeave
 * @property {(id: string, text: string) => void} onMessage
 * @property {(id: string, text: string) => void} onSaid Someone wrote to us.
 * @property {(id: string, stream: MediaStream) => void} onVoice Someone can be heard. Called again when they reconnect.
 * @property {() => void} onFail Someone could not be reached. They may still be, later.
 */

/**
 * @typedef {object} Connection
 * @property {string} id Our own.
 * @property {(to: string, text: string) => void} send Lost if they are not connected.
 * @property {(ids: readonly string[]) => void} setCompany Whom our words and voice are for, from now on: nobody until called.
 * @property {(text: string) => void} say Writes to those of them there now.
 * @property {(stream: MediaStream | null) => void} talk Sends them our voice, now or once they come, or no longer.
 * @property {() => void} close
 */

/** How long to stay in the room once closed, for the last we sent to get to the others. */
const LINGER_MS = 1000;

/** Settles once we have left the room: it cannot be joined again before. */
let left = Promise.resolve();

/**
 * @param {string} room
 * @param {Events} events
 * @returns {Promise<Connection>}
 */
export async function connect(room, events) {
  const { joinRoom } = await import('@trystero-p2p/nostr');
  await left;
  const network = joinRoom({ appId: APP_ID, turnConfig: TURN }, room);
  const messages = network.makeAction('message');
  // Apart from the messages of the game, so that older versions of the page do not take one for the other.
  const words = network.makeAction('chat');
  /** @type {Map<string, string>} By the id of each connection, that of the person. */
  const peers = new Map();
  /** @type {readonly string[]} */
  let company = [];
  /** Ids of the connections that have our voice. */
  const hearing = new Set();
  /** @type {MediaStream | null} Our own. */
  let voice = null;
  let closed = false;
  /** @param {() => void} tell Once closed, nothing is told any more. */
  const unlessClosed = (tell) => {
    if (!closed) tell();
  };
  /** Nobody but our company is to hear us. */
  const share = () => {
    for (const [peer, person] of peers) {
      const hears = voice !== null && company.includes(person);
      if (!voice || hears === hearing.has(peer)) continue;
      if (hears) {
        hearing.add(peer);
        network.addStream(voice, { target: peer }).catch(() => {});
      } else {
        hearing.delete(peer);
        network.removeStream(voice, { target: peer });
      }
    }
  };
  const talk = (/** @type {MediaStream | null} */ stream) => {
    if (voice) for (const peer of hearing) network.removeStream(voice, { target: peer });
    hearing.clear();
    voice = stream;
    share();
  };
  const send = (/** @type {string} */ to, /** @type {string} */ text) => void messages.send(text, { target: to }).catch(() => {});

  messages.onMessage((data, { userId }) => unlessClosed(() => events.onMessage(userId, String(data))));
  words.onMessage((data, { userId }) => unlessClosed(() => events.onSaid(userId, String(data))));
  network.onPeerStream((stream, { userId }) => unlessClosed(() => events.onVoice(userId, stream)));
  network.onPeerJoin(({ peerId, userId }) => {
    peers.set(peerId, userId);
    share();
    unlessClosed(() => events.onJoin(userId));
  });
  network.onPeerLeave(({ peerId }) => {
    peers.delete(peerId);
    hearing.delete(peerId);
  });
  network.onUserLeave(({ userId }) => unlessClosed(() => events.onLeave(userId)));
  network.onError(({ code }) => {
    if (code === 'peer-connect-failed' || code === 'relay-failed') unlessClosed(() => events.onFail());
  });

  const { userId } = await network.getSelf();
  return {
    id: userId,
    send,
    setCompany: (ids) => {
      company = ids;
      share();
    },
    say: (text) => {
      const here = company.filter((id) => [...peers.values()].includes(id));
      if (here.length > 0) void words.send(text, { target: here }).catch(() => {});
    },
    talk,
    close: () => {
      if (closed) return;
      closed = true;
      talk(null);
      left = new Promise((done) => setTimeout(done, LINGER_MS)).then(() => network.leave()).catch(() => {});
    },
  };
}
