// @ts-check
/**
 * @file Connects the people in a room to each other. The only module that knows
 * how: to change the provider, rewrite connect() with the same contract. That is
 * an id for each person which others cannot fake and which stays the same when
 * they reload the page, text sent from one to another, and words and voice sent to everyone.
 *
 * It uses Trystero, which introduces browsers to each other through public Nostr
 * relays; after that, they talk directly, or through a TURN server if their
 * networks do not let them.
 */

/** Keeps our rooms apart from those of other apps on the same relays. */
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
 * @property {(id: string, text: string) => void} onSaid Someone wrote to everyone in the room.
 * @property {(id: string, stream: MediaStream) => void} onVoice Someone can be heard. Called again when they reconnect.
 * @property {() => void} onFail Someone could not be reached. They may still be, later.
 */

/**
 * @typedef {object} Connection
 * @property {string} id Our own.
 * @property {(to: string, text: string) => void} send Lost if they are not connected.
 * @property {(text: string) => void} say Writes to everyone there now.
 * @property {(stream: MediaStream) => void} talk Sends our voice to everyone, now or once they join. Call it once.
 * @property {() => void} close
 */

/**
 * Tells the others that we start over: a guest who now hosts, or a host who is now
 * a guest. To them it is as if we had left and come back, but the connection stays,
 * as making it again could take a minute if they were still making the last one.
 */
const START_OVER = '';

/** How long to stay in a room once closed, for whoever starts over in it. */
const LINGER_MS = 1000;

/**
 * @typedef {object} Joined
 * @property {string} room
 * @property {Events | null} events Null while closed.
 * @property {import('@trystero-p2p/nostr').Room} network
 * @property {(to: string | string[], text: string) => void} send
 * @property {(text: string) => void} say
 * @property {Set<string>} people
 * @property {Map<string, MediaStream>} voices
 * @property {MediaStream | null} voice Our own.
 * @property {ReturnType<typeof setTimeout>} [leaving]
 */

/** @type {Joined | null} */
let current = null;

/** Settles once we have left the last room: the same one cannot be joined before. */
let left = Promise.resolve();

/**
 * @param {typeof import('@trystero-p2p/nostr').joinRoom} joinRoom
 * @param {string} room
 * @param {Events} events
 * @returns {Joined}
 */
function join(joinRoom, room, events) {
  const network = joinRoom({ appId: APP_ID, turnConfig: TURN }, room);
  const messages = network.makeAction('message');
  // Apart from the messages of the game, so that older versions of the page do not take one for the other.
  const words = network.makeAction('chat');
  /** @type {Joined} */
  const joined = {
    room,
    events,
    network,
    send: (to, text) => void messages.send(text, { target: to }).catch(() => {}),
    say: (text) => void words.send(text).catch(() => {}),
    people: new Set(),
    voices: new Map(),
    voice: null,
  };
  messages.onMessage((data, { userId }) => {
    const text = String(data);
    if (text !== START_OVER) return joined.events?.onMessage(userId, text);
    joined.events?.onLeave(userId);
    joined.events?.onJoin(userId);
  });
  words.onMessage((data, { userId }) => joined.events?.onSaid(userId, String(data)));
  network.onPeerStream((stream, { userId }) => {
    joined.voices.set(userId, stream);
    joined.events?.onVoice(userId, stream);
  });
  network.onPeerJoin(({ peerId, userId }) => {
    joined.people.add(userId);
    if (joined.voice) network.addStream(joined.voice, { target: peerId }).catch(() => {});
    joined.events?.onJoin(userId);
  });
  network.onUserLeave(({ userId }) => {
    joined.people.delete(userId);
    joined.voices.delete(userId);
    joined.events?.onLeave(userId);
  });
  network.onError(({ code }) => {
    if (code === 'peer-connect-failed' || code === 'relay-failed') joined.events?.onFail();
  });
  return joined;
}

/**
 * @param {string} room
 * @param {Events} events
 * @returns {Promise<Connection>}
 */
export async function connect(room, events) {
  const { joinRoom } = await import('@trystero-p2p/nostr');
  await left;
  const again = current?.room === room ? current : null;
  const joined = again ?? join(joinRoom, room, events);
  current = joined;
  if (again) {
    clearTimeout(again.leaving);
    again.events = events;
    if (again.people.size > 0) again.send([...again.people], START_OVER);
    for (const id of again.people) events.onJoin(id);
    for (const [id, stream] of again.voices) events.onVoice(id, stream);
  }
  const { userId } = await joined.network.getSelf();
  return {
    id: userId,
    send: joined.send,
    say: joined.say,
    talk: (stream) => {
      joined.voice = stream;
      joined.network.addStream(stream).catch(() => {});
    },
    close: () => {
      if (joined.events !== events) return;
      joined.events = null;
      if (joined.voice) joined.network.removeStream(joined.voice);
      joined.voice = null;
      joined.leaving = setTimeout(() => {
        if (current === joined) current = null;
        left = joined.network.leave().catch(() => {});
      }, LINGER_MS);
    },
  };
}
