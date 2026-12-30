/**
 * @file The service worker: keeps a copy of the site, so that it opens without
 * internet. vite.config.js puts it into the built site, filling in what is there.
 */

/** The addresses of the files that the page needs. */
const FILES = __FILES__;
/**
 * Changes whenever a file does. The prefix tells our caches from those of other sites under the
 * same domain, and of the previews of pull requests, under our own address.
 */
const PREFIX = `bisca-${new URL(registration.scope).pathname}-`;
const CACHE = PREFIX + __VERSION__;
/** Named as before previews: only a version. */
const OLD = /^bisca-[0-9a-f]+$/;

/** How long to wait for the page on a network that does not answer, before opening the copy. */
const PATIENCE_MS = 3000;

/** @param {RequestInfo} request */
const copyOf = async (request) => (await caches.open(CACHE)).match(request, { ignoreVary: true });

/** The page as it is now or, without internet, the copy: friends playing online should have the same version. */
async function page(request) {
  const online = fetch(request);
  const patience = new Promise((_, reject) => setTimeout(reject, PATIENCE_MS));
  try {
    return await Promise.race([online, patience]);
  } catch {
    return (await copyOf('./')) ?? online;
  }
}

// A new version waits until no page uses the old one, whose files stay until then.
addEventListener('install', (event) => {
  const files = FILES.map((file) => new Request(file, { cache: 'reload' }));
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(files)));
});

addEventListener('activate', (event) => {
  const clean = async () => {
    const old = (await caches.keys()).filter((name) => (name.startsWith(PREFIX) && name !== CACHE) || OLD.test(name));
    await Promise.all(old.map((name) => caches.delete(name)));
  };
  event.waitUntil(clean());
});

addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  event.respondWith(request.mode === 'navigate' ? page(request) : copyOf(request).then((copy) => copy ?? fetch(request)));
});

// Of someone who came to the table, or of a game that started or ended: leads back to the page that showed it.
addEventListener('notificationclick', (event) => {
  const { notification } = event;
  notification.close();
  const back = async () => {
    const all = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    // The page last used comes first. Its address cannot tell it from others: browsers give the
    // one it was loaded with, before its room was opened.
    const page = all.find(({ url }) => url.startsWith(registration.scope));
    await (page ? page.focus() : clients.openWindow(notification.data));
  };
  event.waitUntil(back());
});
