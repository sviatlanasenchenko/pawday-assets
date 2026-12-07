'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {JSDOM} = require('jsdom');
const project = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(project, 'sw.js'), 'utf8');
const tick = () => new Promise(resolve => setImmediate(resolve));

function fixture(options = {}) {
  const base = options.base || 'https://sviatlanasenchenko.github.io/pawday-assets/';
  const listeners = new Map(), stores = new Map(), requests = [], timers = new Map();
  let nextTimer = 0, claimed = 0, offline = false;
  const key = request => typeof request === 'string' ? request : request.url;
  const relative = request => new URL(key(request)).href.slice(base.length);
  const response = (address, status = 200) => ({
    ok: status >= 200 && status < 300, type: 'basic', status, address,
    async text() { return address; },
    clone() { return response(address, status); }
  });
  async function fetch(request, settings) {
    const address = key(request), name = relative(request);
    requests.push({address, settings});
    if (offline || name === options.failCore) throw Error('network unavailable');
    if (['scenes/park.webp', 'mascot-sprites.webp'].includes(name)) {
      if (options.hangMedia) return new Promise(() => {}); // Deliberately ignore AbortSignal as a worst case.
      if (options.failMedia) throw Error('optional media unavailable');
    }
    return response(address);
  }
  const caches = {
    async open(name) {
      if (!stores.has(name)) {
        const items = new Map();
        stores.set(name, {
          items,
          async addAll(addresses) {
            const downloaded = await Promise.all(addresses.map(fetch));
            if (downloaded.some(item => !item.ok)) throw Error('precache failed');
            addresses.forEach((address, index) => items.set(key(address), downloaded[index]));
          },
          async match(request) { return items.get(key(request)); },
          async put(request, value) { items.set(key(request), value); },
          async keys() { return [...items.keys()]; },
          async delete(request) { return items.delete(key(request)); }
        });
      }
      return stores.get(name);
    },
    async keys() { return [...stores.keys()]; },
    async delete(name) { return stores.delete(name); }
  };
  const self = {
    location: new URL('sw.js', base),
    clients: {async claim() { claimed += 1; }},
    addEventListener(name, handler) { listeners.set(name, handler); }
    // Deliberately no skipWaiting: an update must not replace a live quiz worker.
  };
  const context = vm.createContext({
    self, caches, fetch, URL, Response, AbortController,
    setTimeout(fn, delay) { const id = ++nextTimer; timers.set(id, {fn, delay}); return id; },
    clearTimeout(id) { timers.delete(id); }
  });
  vm.runInContext(source, context);
  const read = expression => vm.runInContext(expression, context);
  function dispatch(type, request) {
    const event = {
      request, waits: [], response: null,
      waitUntil(promise) { const tracked = Promise.resolve(promise); tracked.catch(() => {}); this.waits.push(tracked); },
      respondWith(promise) { this.response = Promise.resolve(promise); }
    };
    listeners.get(type)(event);
    return event;
  }
  const request = (relativeURL, mode = 'navigate', method = 'GET') => ({url: new URL(relativeURL, base).href, mode, method});
  const finish = event => Promise.all(event.waits);
  async function installed() { await finish(dispatch('install')); }
  function runTimers() { for (const [id, timer] of [...timers]) { timers.delete(id); timer.fn(); } }
  return {base, caches, stores, requests, timers, dispatch, request, finish, installed, runTimers, read, response, claimed: () => claimed, offline: () => { offline = true; }};
}

test('all four HTML entries resolve their local scripts/styles to precached release URLs, except optional telemetry', () => {
  const f = fixture();
  const cached = new Set(Array.from(f.read('FILES'), file => new URL(file, f.base).href));
  for (const file of ['index.html', 'en/index.html', 'ru/index.html', 'zh/index.html']) {
    const dom = new JSDOM(fs.readFileSync(path.join(project, file), 'utf8'), {url: new URL(file, f.base).href});
    const document = dom.window.document;
    const resources = [...document.querySelectorAll('script[src], link[rel="stylesheet"][href]')];
    const local = resources.map(node => node.src || node.href).filter(address => address.startsWith(f.base));
    assert(local.length > 30, file);
    for (const address of local) {
      const name = new URL(address).pathname.slice(new URL(f.base).pathname.length);
      assert(fs.existsSync(path.join(project, name)), `${file}: missing local file ${name}`);
      if (name === 'pwa/telemetry.js') {
        assert.equal(cached.has(address), false, 'analytics must not be an offline-install dependency');
      } else {
        assert(cached.has(address), `${file}: local resource absent from FILES: ${address}`);
      }
    }
    assert.equal(document.querySelector('script[src*="pwa/startup.js"]'), null);
    assert([...document.scripts].some(script => !script.src && script.textContent.includes('window.PawdayStartup =')), `${file}: startup must be inline`);
    dom.window.close();
  }
  assert.equal(Array.from(f.read('FILES')).some(file => /^pwa\/startup\.js\b/.test(file)), false);
  for (const file of f.read('FILES')) assert(fs.existsSync(path.join(project, file.split('?')[0])), `stale FILES entry: ${file}`);
});

test('only the initial scene and mascot are optional warm-up media; none is an atomic core dependency', () => {
  const f = fixture();
  assert.deepEqual(Array.from(f.read('OPTIONAL_MEDIA')).sort(), ['mascot-sprites.webp', 'scenes/park.webp']);
  assert.equal(Array.from(f.read('FILES')).some(file => file.startsWith('scenes/') || file === 'mascot-sprites.webp'), false);
  for (const file of f.read('OPTIONAL_MEDIA')) assert(fs.existsSync(path.join(project, file)));
});

test('a required script failure rejects install and leaves the previous core cache untouched', async () => {
  const f = fixture({failCore: 'app.js?v=20261207-startup1'});
  const previous = await f.caches.open('pawday-core-previous');
  await previous.put('previous-app', f.response('old app'));
  await assert.rejects(f.finish(f.dispatch('install')), /network unavailable/);
  assert.equal(f.claimed(), 0);
  assert(f.stores.has('pawday-core-previous'));
  assert.equal((await previous.match('previous-app')).address, 'old app');
  assert.equal(f.requests.some(item => item.address.endsWith('.webp')), false);
});

test('never-resolving optional media cannot delay installation, activation, or the cached navigation response', async () => {
  const f = fixture({hangMedia: true});
  const installing = f.finish(f.dispatch('install')).then(() => 'installed');
  assert.equal(await Promise.race([installing, tick().then(() => 'blocked')]), 'installed');
  assert.equal(f.requests.some(item => item.address.endsWith('.webp')), false);
  const activating = f.finish(f.dispatch('activate')).then(() => 'activated');
  assert.equal(await Promise.race([activating, tick().then(() => 'blocked')]), 'activated');
  assert.equal(f.claimed(), 1);
  const navigation = f.dispatch('fetch', f.request(''));
  const page = await Promise.race([navigation.response, tick().then(() => null)]);
  assert(page, 'cached HTML should be available independently of decorative downloads');
  assert.equal(page.address, new URL('index.html', f.base).href);
  await tick();
  const optionalRequests = f.requests.filter(item => item.address.endsWith('.webp'));
  assert.equal(optionalRequests.length, 2);
  assert.equal(await Promise.race([f.finish(navigation).then(() => 'done'), tick().then(() => 'pending')]), 'pending');
  assert([...f.timers.values()].every(timer => timer.delay === 5000));
  f.runTimers();
  await f.finish(navigation);
  assert(optionalRequests.every(item => item.settings.signal.aborted));
  assert.equal(f.timers.size, 0);
});

test('decorative network failures are nonfatal, and warm-up is attempted only once per worker lifetime', async () => {
  const f = fixture({failMedia: true});
  await f.installed();
  await f.finish(f.dispatch('activate'));
  const first = f.dispatch('fetch', f.request('ru/'));
  assert.equal((await first.response).address, new URL('ru/index.html', f.base).href);
  await f.finish(first);
  const second = f.dispatch('fetch', f.request('zh/'));
  assert.equal((await second.response).address, new URL('zh/index.html', f.base).href);
  await f.finish(second);
  assert.equal(f.requests.filter(item => item.address.endsWith('.webp')).length, 2);
  assert.equal(f.claimed(), 1);
});

test('slashless locale redirects preserve the full query string under both deployment roots', async () => {
  for (const base of ['https://sviatlanasenchenko.github.io/pawday-assets/', 'https://app.paw-day.com/']) {
    const f = fixture({base});
    for (const language of ['ru', 'zh', 'en']) {
      const event = f.dispatch('fetch', f.request(language + '?utm_source=test&pawday_analytics=off'));
      const response = await event.response;
      assert.equal(response.status, 302);
      assert.equal(response.headers.get('location'), base + language + '/?utm_source=test&pawday_analytics=off');
      assert.equal(event.waits.length, 0);
    }
    assert.equal(f.requests.length, 0);
  }
});

test('offline locale directories and explicit index.html URLs use their own cached HTML, not the English page', async () => {
  for (const base of ['https://sviatlanasenchenko.github.io/pawday-assets/', 'https://app.paw-day.com/']) {
    const f = fixture({base});
    await f.installed();
    f.offline();
    for (const [address, page] of [
      ['ru/', 'ru/index.html'], ['ru/index.html?from=offline', 'ru/index.html'],
      ['zh/', 'zh/index.html'], ['en/index.html', 'en/index.html'], ['', 'index.html'], ['index.html?preview=1', 'index.html']
    ]) {
      const event = f.dispatch('fetch', f.request(address));
      assert.equal((await event.response).address, new URL(page, base).href);
      await f.finish(event);
    }
    assert.equal(f.requests.filter(item => /index\.html/.test(item.address)).length, 4, 'offline navigation must not fetch HTML again');
  }
});

test('exact versioned core URLs are served offline and unavailable media gets the cached placeholder', async () => {
  const f = fixture();
  await f.installed();
  f.offline();
  const before = f.requests.length;
  const script = f.dispatch('fetch', f.request('app.js?v=20261207-startup1', 'cors'));
  assert.equal((await script.response).address, new URL('app.js?v=20261207-startup1', f.base).href);
  assert.equal(f.requests.length, before);
  for (const name of ['photos/unseen.webp', 'scenes/hike.webp']) {
    const photo = f.dispatch('fetch', f.request(name, 'no-cors'));
    assert.equal((await photo.response).address, new URL('pwa/photo-offline.svg', f.base).href);
  }
});

test('warm-up uses the same 80-entry media bound as normal image caching', async () => {
  const f = fixture();
  await f.installed();
  const media = await f.caches.open(f.read('MEDIA'));
  for (let index = 0; index < 80; index += 1) {
    const address = new URL('photos/old-' + index + '.webp', f.base).href;
    await media.put(address, f.response(address));
  }
  const event = f.dispatch('fetch', f.request(''));
  await event.response;
  await f.finish(event);
  assert.equal((await media.keys()).length, 80);
  assert(await media.match(new URL('scenes/park.webp', f.base).href));
  assert(await media.match(new URL('mascot-sprites.webp', f.base).href));
});

test('activation only removes obsolete Pawday caches and never forces a waiting update mid-quiz', async () => {
  const f = fixture();
  for (const name of ['pawday-core-old', 'pawday-media-old', 'unrelated-cache', f.read('CORE'), f.read('MEDIA')]) await f.caches.open(name);
  await f.finish(f.dispatch('activate'));
  assert.deepEqual((await f.caches.keys()).sort(), [f.read('CORE'), f.read('MEDIA'), 'unrelated-cache'].sort());
  assert.equal(f.claimed(), 1);
  assert.equal(source.includes('skipWaiting('), false);
});

test('the worker leaves analytics, cross-origin requests, POST and unknown routes to the browser', () => {
  const f = fixture();
  for (const request of [
    {url: 'https://www.google-analytics.com/g/collect', method: 'GET', mode: 'no-cors'},
    {url: 'https://fonts.googleapis.com/css2?family=Nunito', method: 'GET', mode: 'cors'},
    f.request('pwa/telemetry.js?v=20261207-startup1', 'cors'),
    f.request('app.js?v=20261207-startup1', 'cors', 'POST'),
    f.request('unknown-page/'),
    {url: 'https://sviatlanasenchenko.github.io/another-project/', method: 'GET', mode: 'navigate'}
  ]) assert.equal(f.dispatch('fetch', request).response, null);
  assert.equal(f.requests.length, 0);
});
