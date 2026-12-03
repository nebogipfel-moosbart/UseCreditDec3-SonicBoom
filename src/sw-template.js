/*
 * Datenrolle service worker (generated at build time from src/sw-template.js).
 * Stores every file of the app on the first visit and answers from that store first,
 * so the app, its sound sets, and its encoders work without a network afterwards.
 * Data files never pass through here: they are read on the user's computer and never sent anywhere.
 */
const CACHE = 'datenrolle-__VERSION__';
const FILES = __FILES__;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(FILES))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('datenrolle-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      // ignoreVary: module scripts send an Origin header that the stored copies were fetched without.
      const hit = await cache.match(req, { ignoreSearch: true, ignoreVary: true });
      if (hit) return hit;
      try {
        const res = await fetch(req);
        if (res.ok && res.type === 'basic') cache.put(req, res.clone());
        return res;
      } catch (err) {
        // Offline and not stored: a page request still gets the app.
        const shell = req.mode === 'navigate' ? await cache.match('./', { ignoreVary: true }) : undefined;
        if (shell) return shell;
        throw err;
      }
    }),
  );
});
