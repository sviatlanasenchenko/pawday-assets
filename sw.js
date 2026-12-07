/* Pawday: versioned core, bounded photo cache, no forced mid-quiz update. */
const VERSION = '20261207-startup1';
const ROOT = new URL('./', self.location.href);
const CORE = 'pawday-core-' + VERSION;
const MEDIA = 'pawday-media-' + VERSION;
const FILES = ["adult-puppy-photos.js?v=20261207-startup1", "app.js?v=20261207-startup1", "assets/icons/apple-touch-icon.png", "assets/icons/icon-192.png", "assets/icons/icon-512.png", "breed-coats.js?v=20261207-startup1", "breed-evidence.js?v=20261207-startup1", "breed-photos.js?v=20261207-startup1", "breed-ratings.js?v=20261207-startup1", "breeds.js?v=20261207-startup1", "coat-preferences.js?v=20261207-startup1", "database-v6-adapter.js?v=20261207-startup1", "database-v6.js?v=20261207-startup1", "en/index.html", "index.html", "live-counter.css?v=20261207-startup1", "live-counter.js?v=20261207-startup1", "manifest.json", "matcher-v2-ui.js?v=20261207-startup1", "matching.js?v=20261207-startup1", "playful.css?v=20261207-startup1", "playful.js?v=20261207-startup1", "pwa/adult-puppy-credits.js?v=20261207-startup1", "pwa/cat-guidance-ui.js?v=20261207-startup1", "pwa/cat-review.js?v=20261207-startup1", "pwa/locales.js?v=20261207-startup1", "pwa/matcher-v6.js?v=20261207-startup1", "pwa/ownership-guidance-ui.js?v=20261207-startup1", "pwa/photo-offline.svg", "pwa/register.js?v=20261207-startup1", "pwa/rhythm.js?v=20261207-startup1", "pwa/session.js?v=20261207-startup1", "pwa/startup-finish.js?v=20261207-startup1", "pwa/theme.css?v=20261207-startup1", "quiz-groups.css?v=20261207-startup1", "quiz-groups.js?v=20261207-startup1", "redesign.css?v=20261207-startup1", "redesign.js?v=20261207-startup1", "result-sharing.css?v=20261207-startup1", "result-sharing.js?v=20261207-startup1", "results-design.css?v=20261207-startup1", "results-design.js?v=20261207-startup1", "ru/index.html", "share-core.js?v=20261207-startup1", "style.css?v=20261207-startup1", "youth-ui.css?v=20261207-startup1", "youth-ui.js?v=20261207-startup1", "zh/index.html"];
const OPTIONAL_MEDIA = ["scenes/park.webp", "mascot-sprites.webp"];
const OPTIONAL_MEDIA_TIMEOUT_MS = 5000;
const url = path => new URL(path, ROOT).href;
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const core = await caches.open(CORE);
    await core.addAll(FILES.map(url));
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if ((key.startsWith('pawday-core-') || key.startsWith('pawday-media-')) && key !== CORE && key !== MEDIA) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
let mediaWrites = Promise.resolve();
let optionalWarmStarted = false;
function storeMedia(cache, request, response) {
  const copy = response.clone();
  mediaWrites = mediaWrites.catch(() => {}).then(async () => {
    await cache.put(request, copy);
    const keys = await cache.keys();
    for (const key of keys.slice(0, Math.max(0, keys.length - 80))) await cache.delete(key);
  });
  return mediaWrites;
}
function warmOptionalMedia(event) {
  if (optionalWarmStarted) return;
  optionalWarmStarted = true;
  // Decorative downloads belong to an active navigation, never install/activate.
  // The cached page is returned independently. A stalled fetch has a hard bound.
  event.waitUntil((async () => {
    const cache = await caches.open(MEDIA);
    await Promise.allSettled(OPTIONAL_MEDIA.map(async path => {
      const controller = new AbortController();
      let timer;
      const work = (async () => {
        if (await cache.match(url(path))) return;
        const response = await fetch(url(path), {signal: controller.signal});
        if (!controller.signal.aborted && response.ok && response.type === 'basic') await storeMedia(cache, url(path), response);
      })().catch(() => {});
      const timeout = new Promise(resolve => {
        timer = setTimeout(() => { controller.abort(); resolve(); }, OPTIONAL_MEDIA_TIMEOUT_MS);
      });
      try { await Promise.race([work, timeout]); }
      finally { clearTimeout(timer); }
    }));
  })().catch(() => {}));
}
self.addEventListener('fetch', event => {
  const req = event.request, u = new URL(req.url);
  if (req.method !== 'GET' || u.origin !== ROOT.origin || !u.pathname.startsWith(ROOT.pathname)) return;
  const relative = u.pathname.slice(ROOT.pathname.length);
  if (req.mode === 'navigate') {
    if (/^(ru|zh|en)$/.test(relative)) {
      u.pathname += '/';
      event.respondWith(Promise.resolve(Response.redirect(u.href, 302)));
      return;
    }
    const page = /^(ru|zh|en)\/index\.html$/.test(relative) ? relative : /^(ru|zh|en)\/?$/.test(relative) ? relative.replace(/\/?$/, '/') + 'index.html' : /^(index.html)?$/.test(relative) ? 'index.html' : null;
    if (page) {
      warmOptionalMedia(event);
      event.respondWith(caches.open(CORE).then(async cache => (await cache.match(url(page))) || fetch(req)));
    }
    return;
  }
  if (FILES.some(f => url(f) === u.href)) {
    event.respondWith(caches.open(CORE).then(async cache => (await cache.match(req)) || fetch(req)));
  } else if (relative.startsWith('photos/') || relative.startsWith('scenes/') || relative === 'mascot-sprites.webp') {
    event.respondWith((async () => {
      const cache = await caches.open(MEDIA), saved = await cache.match(req);
      if (saved) return saved;
      try {
        const response = await fetch(req);
        if (response.ok && response.type === 'basic') {
          event.waitUntil(storeMedia(cache, req, response));
        }
        return response;
      } catch {
        return (await caches.open(CORE)).match(url('pwa/photo-offline.svg'));
      }
    })());
  }
});
