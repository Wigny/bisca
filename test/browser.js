// What the tests of the built page share.
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, firefox } from 'playwright-core';

export const SITE = 'http://localhost/';
export const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

/** @param {string[]} [args] */
export const launch = (args = []) => {
  // As with Chromium's flags in online.test.js: so that browsers find each other on one machine,
  // and have a microphone that plays a tone, allowed without asking.
  if (process.env.BROWSER === 'firefox') {
    return firefox.launch({
      firefoxUserPrefs: {
        'media.peerconnection.ice.obfuscate_host_addresses': false,
        'media.navigator.streams.fake': true,
        'media.navigator.permission.disabled': true,
      },
    });
  }
  const executablePath = process.env.CHROMIUM_PATH;
  return chromium.launch(executablePath ? { executablePath, args } : { channel: 'chrome', args });
};

/** Answers with a file of the built site. */
export const serve = async (route) => {
  const path = new URL(route.request().url()).pathname.slice(1) || 'index.html';
  const file = fileURLToPath(new URL(`../dist/${path}`, import.meta.url));
  await route.fulfill({ body: await readFile(file), contentType: TYPES[extname(file)] });
};

export const button = (page, name) => page.getByRole('button', { name, exact: true });

/**
 * Stands in for the Nostr relays through which browsers find each other: passes
 * each event on to whoever subscribed to its topic. The browsers then connect directly.
 * @param {(from: string, to: string) => boolean} [passes] Whether what someone sends gets to another.
 * @returns {(socket: import('playwright-core').WebSocketRoute, who?: string) => void} Takes the connections of all of them.
 */
export const relay = (passes = () => true) => {
  const subscriptions = new Set();
  return (socket, who = '') => {
    const own = new Map();
    const drop = (id) => subscriptions.delete(own.get(id));
    socket.onMessage((text) => {
      const [type, first, filter] = JSON.parse(String(text));
      if (type === 'CLOSE') drop(first);
      if (type === 'REQ') {
        drop(first);
        own.set(first, { socket, id: first, filter, who });
        subscriptions.add(own.get(first));
        socket.send(JSON.stringify(['EOSE', first]));
      }
      if (type !== 'EVENT') return;
      socket.send(JSON.stringify(['OK', first.id, true, '']));
      const topics = first.tags.filter(([name]) => name === 'x').map(([, topic]) => topic);
      for (const { socket: to, id, filter, who: other } of subscriptions) {
        if (!passes(who, other)) continue;
        if (filter.kinds.includes(first.kind) && filter['#x'].some((topic) => topics.includes(topic))) to.send(JSON.stringify(['EVENT', id, first]));
      }
    });
    socket.onClose(() => own.forEach((_, id) => drop(id)));
  };
};
