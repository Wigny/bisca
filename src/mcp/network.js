// @ts-check
/** @file What connecting takes outside a browser: WebRTC, and an identity kept in a file. */
import { createUserIdentity, exportUserIdentity, importUserIdentity } from '@trystero-p2p/nostr';
import { RTCPeerConnection } from 'werift';

/** @typedef {import('./storage.js').Storage} Storage */

/** The private key that proves who we are. */
const FILE = 'identity.json';

/** @param {Storage} storage */
async function identity(storage) {
  // If it is another server's, ours is new, and only for now.
  const kept = storage.claim() ? storage.read(FILE) : null;
  if (kept) return importUserIdentity(kept);
  const created = await createUserIdentity();
  storage.write(FILE, exportUserIdentity(created));
  return created;
}

/**
 * @param {Storage} storage
 * @returns {Promise<import('../net.js').Options>}
 */
export async function networkOptions(storage) {
  const relays = process.env.BISCA_RELAYS?.split(',').filter(Boolean);
  return {
    identity: await identity(storage),
    // The part of the browser's that Trystero uses.
    rtcPolyfill: /** @type {any} */ (RTCPeerConnection),
    ...(relays?.length && { relayConfig: { urls: relays } }),
  };
}
