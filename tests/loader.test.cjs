'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../tilda/pawday-t123-loader.js'), 'utf8');

function eventTarget(object = {}) {
  const listeners = new Map();
  object.addEventListener = (type, fn) => {
    if (!listeners.has(type)) listeners.set(type, new Set());
    listeners.get(type).add(fn);
  };
  object.removeEventListener = (type, fn) => listeners.get(type)?.delete(fn);
  object.dispatch = (type, event = {}) => {
    for (const listener of [...(listeners.get(type) || [])]) listener(event);
  };
  object.listenerCount = type => listeners.get(type)?.size || 0;
  return object;
}

class Element {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.dataset = {};
    this.attributes = {};
    this.children = [];
    this.hidden = false;
    this.style = {};
    Object.defineProperty(this.style, 'cssText', {
      set(value) {
        for (const declaration of value.split(';')) {
          const [key, item] = declaration.split(':');
          if (key && item) this[key.trim()] = item.trim();
        }
      },
    });
  }
  append(...nodes) {
    for (const node of nodes) {
      node.remove?.();
      node.parentNode = this;
      this.children.push(node);
    }
  }
  remove() {
    if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(node => node !== this);
    this.parentNode = null;
    this.removed = true;
  }
  after(node) {
    if (!this.parentNode) return;
    node.remove?.();
    const siblings = this.parentNode.children;
    siblings.splice(siblings.indexOf(this) + 1, 0, node);
    node.parentNode = this.parentNode;
  }
  get previousElementSibling() {
    const siblings = this.parentNode?.children || [];
    return siblings[siblings.indexOf(this) - 1] || null;
  }
  setAttribute(name, value) { this.attributes[name] = value; }
  getBoundingClientRect() { return {height: Number.parseFloat(this.style.height) || 1, top: 100}; }
  querySelector(selector) {
    if (selector === '[data-pawday-retry]') return this.children.find(node => 'pawdayRetry' in node.dataset) || null;
    return this.selectors?.[selector] || null;
  }
}

function harness({gaConfigured = true, analyticsDisabled = false, assetsCommit} = {}) {
  let now = 0, timerId = 0;
  const timers = new Map(), frames = [], events = [], elements = {}, observers = [];
  const mount = new Element('div');
  mount.dataset.lang = 'en';
  if (assetsCommit !== undefined) mount.dataset.assetsCommit = assetsCommit;
  elements['pawday-t123-mount'] = mount;
  Object.defineProperty(mount, 'innerHTML', {set() {
    const root = new Element('div'), loading = new Element('p'), error = new Element('p'), direct = new Element('a');
    error.firstChild = {textContent: ''};
    error.append(direct);
    root.selectors = {'[data-pawday-loading]': loading, '[data-pawday-error]': error, '[data-pawday-direct]': direct};
    root.append(loading, error);
    elements['pawday-tilda'] = root;
    mount.append(root);
  }});
  const body = new Element('body'); body.append(mount);
  const document = {
    body,
    getElementById: id => elements[id] || null,
    createElement(tag) {
      const element = new Element(tag);
      if (tag === 'iframe') { element.contentWindow = {}; frames.push(element); }
      return element;
    },
  };
  const context = eventTarget({
    document, URL,
    MutationObserver: class { constructor(callback) { this.callback = callback; observers.push(this); } observe() {} disconnect() {} },
    dataLayer: gaConfigured ? [['config', 'G-P89DCP7B5Q']] : [],
    location: {href: 'https://paw-day.com/', pathname: '/', hash: '', search: ''},
    __PAWDAY_ANALYTICS_DISABLED__: analyticsDisabled,
    Date: class extends Date { static now() { return now; } },
    setTimeout(fn, delay) { const id = ++timerId; timers.set(id, {fn, at: now + delay}); return id; },
    clearTimeout(id) { timers.delete(id); },
    gtag: (...args) => events.push(args),
    scrollTo() {}, scrollY: 0,
  });
  context.window = context;
  vm.runInNewContext(source, context, {filename: 'pawday-t123-loader.js'});
  const root = elements['pawday-tilda'];
  return {
    context, frames, events, root, timers,
    insertBanner() {
      const banner = new Element('aside');
      banner.id = 'pawday-app-banner';
      banner.link = {href: 'https://app.paw-day.com/', onclick() {}};
      elements['pawday-app-banner'] = banner;
      body.append(banner);
      for (const observer of observers) observer.callback();
      return banner;
    },
    get frame() { return frames.at(-1); },
    get loading() { return root.querySelector('[data-pawday-loading]'); },
    get error() { return root.querySelector('[data-pawday-error]'); },
    advance(milliseconds) {
      now += milliseconds;
      for (const [id, timer] of [...timers]) {
        if (timer.at <= now) { timers.delete(id); timer.fn(); }
      }
    },
    event(name) { return events.filter(([command, event]) => command === 'event' && event === name); },
  };
}

function child(h, {validUI = true, dependencies = true, telemetry = true, renderThrows = false, view = 'home'} = {}) {
  const frame = h.frame, animationFrames = [];
  let renderCount = 0, disconnectCount = 0;
  const start = {onclick() {}}, skip = {};
  const main = {
    querySelector(selector) {
      if (!validUI || !renderCount) return null;
      if (selector === '[data-playful-start], [data-start], [data-own-quiz]') return view === 'home' ? start : null;
      if (selector === '#question-title, .warm-results, .shared-results, .result-wrap') return view !== 'home' ? {} : null;
      return null;
    },
    setAttribute() {}, focus() {}, scrollIntoView() {},
  };
  const document = eventTarget({
    documentElement: {lang: 'en'},
    body: {getBoundingClientRect: () => ({height: 700})},
    getElementById: id => id === 'app' ? main : null,
    querySelector: selector => selector === '.skip-link' ? skip : null,
  });
  class Observer { observe() {} disconnect() { disconnectCount++; } }
  const context = eventTarget({
    document, URL, parent: h.context, frameElement: frame,
    app: main, answers: {}, step: -1, pick() {},
    ResizeObserver: Observer, MutationObserver: Observer,
    requestAnimationFrame: fn => { animationFrames.push(fn); return animationFrames.length; },
    render() { if (renderThrows) throw Error('Do not transmit this message'); renderCount++; },
    matchOutcome() {}, qs: dependencies ? [{}] : [], breeds: [{}],
  });
  context.window = context;
  frame.contentWindow = context;
  frame.contentDocument = document;
  if (telemetry) context.PawdayTelemetry = {
    ready() { h.context.PawdayTelemetry.emit('quiz_ready', {app_version: 'ignored', load_ms: -1}, context); },
  };
  const scripts = [...frame.srcdoc.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].filter(match => !/\bsrc=/.test(match[1]));
  assert.ok(scripts[0][2].includes('window.PawdayBooting=true'), 'startup watcher must be first');
  const state = vm.createContext(context);
  vm.runInContext(scripts[0][2], state);
  function flushAnimationFrames() {
    while (animationFrames.length) animationFrames.shift()();
  }
  return {
    frame, context, scripts, flushAnimationFrames,
    get renderCount() { return renderCount; },
    get disconnectCount() { return disconnectCount; },
    load(code) { vm.runInContext(code, state); },
    finish() {
      vm.runInContext(scripts.at(-1)[2], state, {filename: 'final-startup-bridge.js'});
      flushAnimationFrames();
    },
    error(target, filename = '') { context.dispatch('error', {target, filename, message: 'Private error text'}); },
  };
}

function errorCodes(h) { return h.event('quiz_error').map(event => event[2].error_code); }

test('font stylesheet failure stays nonfatal, and readiness follows the final render', () => {
  const h = harness(), app = child(h);
  app.error({tagName: 'LINK', dataset: {pawdayOptional: 'font'}});
  assert.equal(h.frame.pawdayCanReady(), true);
  assert.equal(h.event('quiz_ready').length, 0);
  app.finish();
  assert.equal(app.renderCount, 1);
  assert.equal(app.context.PawdayBooting, false);
  assert.equal(h.frame.style.visibility, 'visible');
  assert.equal(h.error.hidden, true);
  assert.deepEqual(errorCodes(h), ['optional_stylesheet']);
  assert.equal(h.event('quiz_ready').length, 1);
  assert.equal(h.timers.size, 0);
});

test('a critical script failure cannot be overwritten by a later ready callback', () => {
  const h = harness(), app = child(h);
  app.error({tagName: 'SCRIPT', dataset: {}});
  app.finish();
  assert.equal(h.frame.style.display, 'none');
  assert.equal(h.error.hidden, false);
  assert.equal(h.frame.pawdayReady(), false);
  assert.equal(app.renderCount, 0);
  assert.equal(h.event('quiz_ready').length, 0);
  assert.deepEqual(errorCodes(h), ['critical_script']);
});

test('the nine-second timeout offers recovery but accepts late successful readiness', () => {
  const h = harness(), app = child(h);
  h.advance(9000);
  assert.equal(h.error.dataset.pawdayState, 'slow');
  assert.equal(h.error.hidden, false);
  assert.equal(h.frame.pawdayCanReady(), true);
  assert.ok(h.error.querySelector('[data-pawday-retry]'));
  app.finish();
  assert.equal(h.frame.style.visibility, 'visible');
  assert.equal(h.error.hidden, true);
  assert.equal(h.event('quiz_ready')[0][2].load_ms, 9000);
  assert.deepEqual(errorCodes(h), ['startup_timeout']);
});

test('retry replaces the iframe, removes parent listeners, and ignores stale events', () => {
  const h = harness(), first = child(h);
  first.finish();
  first.context.document.documentElement.lang = 'ru';
  let oldListenerCalls = 0;
  first.frame.pawdayListenParent('hashchange', () => oldListenerCalls++);
  first.frame.pawdayListenParent('popstate', () => oldListenerCalls++);
  assert.equal(h.context.listenerCount('hashchange'), 1);
  h.error.querySelector('[data-pawday-retry]').onclick();
  assert.equal(h.frames.length, 2);
  assert.equal(first.frame.removed, true);
  assert.equal(first.disconnectCount, 2);
  assert.equal(h.context.listenerCount('hashchange'), 0);
  assert.equal(h.context.listenerCount('popstate'), 0);
  assert.equal(h.frame.dataset.pawdayInitialLanguage, 'ru');
  h.context.dispatch('hashchange');
  assert.equal(oldListenerCalls, 0);
  assert.equal(first.frame.pawdayReport('runtime', 'runtime_error', true), false);
  assert.equal(h.context.PawdayTelemetry.emit('quiz_start', {}, first.context), false);
  const second = child(h); second.finish();
  assert.equal(h.frame.style.visibility, 'visible');
  assert.equal(h.root.children.filter(node => node.tagName === 'IFRAME').length, 1);
  assert.equal(h.event('quiz_load_start').length, 2);
  assert.equal(h.event('quiz_ready').length, 2);
});

test('explicit navigation scrolls once after the iframe height update, using the latest request and fresh position', () => {
  const h = harness(), app = child(h); app.finish();
  const operations = [];
  let height = app.frame.style.height;
  Object.defineProperty(app.frame.style, 'height', {
    get: () => height,
    set(value) { height = value; operations.push(['height', value]); },
  });
  app.context.document.body.getBoundingClientRect = () => ({height: 900});
  app.frame.getBoundingClientRect = () => ({height: Number.parseFloat(height), top: height === '902px' ? -330 : 50});
  h.context.scrollY = 500;
  h.context.scrollTo = request => operations.push(['scroll', request.top, request.behavior, height]);
  app.context.scrollTo({top: 125, behavior: 'smooth'});
  app.context.scrollTo(0, 0);
  assert.deepEqual(operations, [], 'navigation waits for the pending height update');
  app.flushAnimationFrames();
  assert.deepEqual(operations, [['height', '902px'], ['scroll', 170, 'auto', '902px']]);
  app.context.dispatch('resize');
  app.flushAnimationFrames();
  assert.equal(operations.filter(([operation]) => operation === 'scroll').length, 1, 'the request is consumed once');
});

test('ordinary iframe resizing preserves the parent scroll position', () => {
  const h = harness(), app = child(h); app.finish();
  let scrollCalls = 0;
  h.context.scrollTo = () => scrollCalls++;
  h.context.scrollY = 1068;
  app.context.document.body.getBoundingClientRect = () => ({height: 2980});
  app.context.dispatch('resize');
  app.flushAnimationFrames();
  assert.equal(app.frame.style.height, '2982px');
  assert.equal(scrollCalls, 0);
  assert.equal(h.context.scrollY, 1068);
});

test('retry discards pending navigation scrolls and ignores further requests from the disposed iframe', () => {
  const h = harness(), first = child(h); first.finish();
  const scrolls = [];
  h.context.scrollTo = request => scrolls.push(request.top);
  first.context.scrollTo({top: 77});
  h.error.querySelector('[data-pawday-retry]').onclick();
  first.flushAnimationFrames();
  first.context.scrollTo({top: 99});
  first.flushAnimationFrames();
  assert.deepEqual(scrolls, []);
  const second = child(h); second.finish();
  second.context.scrollTo({top: 0});
  second.flushAnimationFrames();
  assert.deepEqual(scrolls, [100], 'the replacement iframe retains working navigation');
});

test('runtime startup errors fail safely; runtime errors after ready keep the quiz visible', () => {
  const before = harness(), broken = child(before);
  broken.error(broken.context, 'https://example.com/app.js');
  broken.finish();
  assert.equal(before.frame.style.display, 'none');
  assert.equal(before.event('quiz_ready').length, 0);
  const after = harness(), working = child(after); working.finish();
  working.error(working.context, 'https://example.com/app.js');
  working.error(working.context, 'https://example.com/app.js');
  assert.equal(after.frame.style.visibility, 'visible');
  assert.equal(after.frame.style.display, 'block');
  assert.deepEqual(errorCodes(after), ['runtime_error']);
  assert.equal(JSON.stringify(after.events).includes('Private error text'), false);
});

test('unhandled rejections before ready are diagnosed and prevent a false success', () => {
  const h = harness(), app = child(h);
  app.context.dispatch('unhandledrejection', {reason: 'Private rejection value'});
  app.finish();
  assert.equal(h.event('quiz_ready').length, 0);
  assert.deepEqual(errorCodes(h), ['unhandled_rejection']);
  assert.equal(JSON.stringify(h.events).includes('Private rejection value'), false);
});

test('empty UI, missing dependencies and a throwing final render never emit quiz_ready', () => {
  for (const [options, expectedCode] of [
    [{validUI: false}, 'invalid_ui'],
    [{dependencies: false}, 'missing_dependency'],
    [{renderThrows: true}, 'runtime_error'],
  ]) {
    const h = harness(), app = child(h, options); app.finish();
    assert.equal(h.event('quiz_ready').length, 0);
    assert.ok(errorCodes(h).includes(expectedCode));
    assert.equal(h.frame.style.display, 'none');
  }
});

test('session and telemetry failures do not prevent a fresh quiz', () => {
  const h = harness(), app = child(h, {telemetry: false});
  app.error({tagName: 'SCRIPT', dataset: {pawdayOptional: 'session'}});
  app.error(app.context, 'https://sviatlanasenchenko.github.io/pawday-assets/pwa/telemetry.js?v=20261207-startup1');
  app.finish();
  assert.equal(h.frame.style.visibility, 'visible');
  assert.equal(h.event('quiz_ready').length, 1, 'parent can still measure verified readiness');
  assert.ok(errorCodes(h).includes('missing_dependency'));
  assert.ok(errorCodes(h).includes('telemetry_unavailable'));
});

test('host telemetry accepts only the active iframe and strips arbitrary payloads', () => {
  const h = harness(), app = child(h); app.finish();
  assert.equal(h.context.PawdayTelemetry.emit('quiz_resume', {question_id: 'family', email: 'private@example.com'}, app.context), true);
  assert.equal(h.context.PawdayTelemetry.emit('unknown_event', {}, app.context), false);
  assert.equal(h.context.PawdayTelemetry.emit('quiz_load_start', {}, app.context), false);
  assert.equal(h.context.PawdayTelemetry.emit('quiz_start', {}, {}), false);
  h.context.PawdayTelemetry.emit('quiz_ready', {}, app.context);
  assert.equal(h.event('quiz_ready').length, 1);
  assert.equal(h.event('quiz_resume')[0][2].question_id, 'family');
  assert.equal(JSON.stringify(h.events).includes('private@example.com'), false);
});

test('generated srcdoc preserves adapters and shares one release across runtime files', () => {
  const h = harness(), html = h.frame.srcdoc;
  const scriptURLs = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/gi)].map(match => match[1]);
  assert.ok(scriptURLs.every(url => url.endsWith('?v=20261207-startup1')));
  assert.ok([...html.matchAll(/<script\b([^>]*)\bsrc="/gi)].every(match => match[1].includes('crossorigin="anonymous"')));
  const rhythm = html.indexOf('src="https://sviatlanasenchenko.github.io/pawday-assets/pwa/rhythm.js');
  const locale = html.indexOf('function syncLanguage(updatePath)');
  const session = html.indexOf('src="https://sviatlanasenchenko.github.io/pawday-assets/pwa/session.js');
  const telemetry = html.indexOf('src="https://sviatlanasenchenko.github.io/pawday-assets/pwa/telemetry.js');
  const final = html.lastIndexOf('frame.pawdayReady();');
  assert.ok(telemetry < rhythm && rhythm < locale && locale < session && session < final);
  assert.ok(/<script async crossorigin="anonymous" data-pawday-optional="telemetry"/.test(html));
  assert.ok(html.includes('data-pawday-optional="font" media="print"'));
  assert.ok(html.includes("window.frameElement.pawdayListenParent('hashchange'"));
  assert.ok(html.includes("window.frameElement.pawdayListenParent('popstate'"));
  assert.ok(html.includes('parent.scrollTo('));
  assert.ok(html.includes('frame.style.height=h+'));
  assert.ok(html.includes('PawdayShare'));
});


test('telemetry waits for the existing parent GA config without delaying ready or duplicating config', () => {
  const h = harness({gaConfigured: false}), app = child(h); app.finish();
  assert.equal(h.frame.style.visibility, 'visible');
  assert.equal(h.events.length, 0);
  h.context.dataLayer.push(['config', 'G-OTHER']);
  h.advance(250);
  assert.equal(h.events.length, 0);
  h.context.dataLayer.push(['config', 'G-P89DCP7B5Q']);
  h.advance(250);
  assert.equal(h.event('quiz_load_start').length, 1);
  assert.equal(h.event('quiz_ready').length, 1);
  assert.ok(h.events.every(event => event[0] === 'event'));
  assert.ok(h.events.every(event => event[2].send_to === 'G-P89DCP7B5Q'));
});


test('preview opt-out prevents parent loader telemetry as well as quiz telemetry', () => {
  const h = harness({analyticsDisabled: true}), app = child(h); app.finish();
  app.error(app.context, 'https://example.com/app.js');
  assert.equal(h.frame.style.visibility, 'visible');
  assert.equal(h.events.length, 0);
  assert.equal(h.timers.size, 0);
});


test('a pending asynchronous telemetry file never delays verified UI or causes a false error', () => {
  const h = harness(), app = child(h, {telemetry: false});
  app.finish();
  assert.equal(app.context.PawdayAppReady, true);
  assert.equal(h.frame.style.visibility, 'visible');
  assert.deepEqual(errorCodes(h), []);
  assert.equal(h.event('quiz_ready').length, 1);
});

test('the actual telemetry module attaches after async late arrival and does not duplicate parent readiness', () => {
  const h = harness(), app = child(h, {telemetry: false});
  app.finish();
  assert.equal(app.context.PawdayAppReady, true);
  assert.equal(app.context.document.listenerCount('click'), 0);
  app.load(fs.readFileSync(path.join(__dirname, '../pwa/telemetry.js'), 'utf8'));
  assert.equal(app.context.PawdayTelemetry.appTelemetryVersion, 1);
  assert.equal(app.context.document.listenerCount('click'), 1);
  assert.equal(app.context.document.listenerCount('change'), 1);
  assert.equal(h.frame.style.visibility, 'visible');
  assert.equal(h.event('quiz_ready').length, 1);
  assert.equal(app.context.PawdayTelemetry.ready(), true);
  assert.equal(app.context.document.listenerCount('click'), 1);
  assert.equal(h.event('quiz_ready').length, 1);
});


test('an exact lowercase commit pins the srcdoc base and runtime assets, but not the public fallback', () => {
  const commit = '0123456789abcdef0123456789abcdef01234567';
  const h = harness({assetsCommit: commit});
  const base = 'https://cdn.jsdelivr.net/gh/sviatlanasenchenko/pawday-assets@' + commit + '/';
  assert.ok(h.frame.srcdoc.includes('<base href="' + base + '">'));
  const scripts = [...h.frame.srcdoc.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/gi)].map(match => match[1]);
  assert.ok(scripts.length > 15);
  assert.ok(scripts.every(url => url.startsWith(base) && url.endsWith('?v=20261207-startup1')));
  const styles = [...h.frame.srcdoc.matchAll(/<link\b[^>]*href="([^"]+)"/gi)].map(match => match[1]);
  assert.ok(styles.filter(url => !url.startsWith('https://fonts.googleapis.com/')).every(url => url.startsWith(base)));
  assert.equal(h.root.querySelector('[data-pawday-direct]').href, 'https://sviatlanasenchenko.github.io/pawday-assets/');
  assert.equal(new URL('scenes/park.webp', base).href, base + 'scenes/park.webp');
});

test('invalid commit attributes cannot redirect assets away from the normal Pages base', () => {
  for (const assetsCommit of [undefined, '', 'main', 'ABCDEF0123456789ABCDEF0123456789ABCDEF0123', 'a'.repeat(39), 'a'.repeat(41), 'a'.repeat(40) + '/../../other', 'https://example.com/']) {
    const h = harness({assetsCommit});
    assert.ok(h.frame.srcdoc.includes('<base href="https://sviatlanasenchenko.github.io/pawday-assets/">'));
    assert.equal(h.root.querySelector('[data-pawday-direct]').href, 'https://sviatlanasenchenko.github.io/pawday-assets/');
  }
});

test('the actual adult-puppy adapter resolves every active image through the pinned srcdoc base', () => {
  const commit = '0123456789abcdef0123456789abcdef01234567', h = harness({assetsCommit: commit});
  const base = 'https://cdn.jsdelivr.net/gh/sviatlanasenchenko/pawday-assets@' + commit + '/';
  const adapter = [...h.frame.srcdoc.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)]
    .map(match => match[1]).find(code => code.includes('Pawday image manifest does not match'));
  assert.ok(adapter);
  const ids = JSON.parse(adapter.match(/const ids = (\[[^\]]*\]);/)[1]);
  const context = {
    URL, document: {baseURI: base},
    pawdayPhotos: Object.fromEntries(ids.map(id => [id, {id}])),
    pawdayV6Rows: ids.map(id => ({id})),
    breedPhoto() { return ''; }, photoEscape: String,
    L: (ru, en, zh) => ({ru, en, zh}), t: value => value.en,
  };
  context.window = context;
  vm.runInNewContext(adapter, context);
  assert.equal(Object.keys(context.pawdayPhotos).length, 142);
  for (const photo of Object.values(context.pawdayPhotos)) {
    assert.equal(photo.src, base + 'photos/adult-puppy/' + photo.id + '-adult-puppy.webp');
  }
});


test('an existing installation banner is deferred, moved intact, and shown only for personal results', () => {
  const h = harness(), app = child(h);
  const banner = h.insertBanner(), link = banner.link;
  assert.equal(banner.hidden, true);
  assert.equal(banner.dataset.pawdayResultVisible, 'false');
  assert.equal(banner.previousElementSibling, h.root);
  assert.equal(banner.parentNode, h.root.parentNode);
  app.finish();
  assert.equal(banner.hidden, true);
  h.frame.pawdayResultState(true);
  assert.equal(banner.hidden, false);
  assert.equal(banner.dataset.pawdayResultVisible, 'true');
  assert.equal(banner.link, link, 'reuse the original banner, links and handlers');
  h.frame.pawdayResultState(false);
  assert.equal(banner.hidden, true);
  h.frame.pawdayResultState(true);
  h.error.querySelector('[data-pawday-retry]').onclick();
  assert.equal(banner.hidden, true);
  app.frame.pawdayResultState(true);
  assert.equal(banner.hidden, true, 'detached frames cannot expose the banner');
});

test('a banner inserted after completion inherits the current result state', () => {
  const h = harness(), app = child(h); app.finish();
  h.frame.pawdayResultState(true);
  const banner = h.insertBanner();
  assert.equal(banner.hidden, false);
  assert.equal(banner.previousElementSibling, h.root);
  h.frame.pawdayResultState(false);
  assert.equal(banner.hidden, true);
});

test('the preserved locale renderer excludes quiz, home, shared and incomplete results from banner eligibility', () => {
  const h = harness();
  const adapter = [...h.frame.srcdoc.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)]
    .map(match => match[1]).find(code => code.includes('function syncInstallBanner()'));
  assert.ok(adapter);
  const syncBody = adapter.match(/function syncInstallBanner\(\)\{([\s\S]*?)\n \}/)[1];
  const seen = [];
  const context = {
    step: -1, qs: [{}], hasAnswer: () => true,
    app: {querySelector: () => null},
    window: {frameElement: {pawdayResultState: completed => seen.push(completed)}},
  };
  const state = vm.createContext(context);
  const run = () => vm.runInContext('(function(){' + syncBody + '})()', state);
  run(); assert.equal(seen.at(-1), false);
  context.step = 0; run(); assert.equal(seen.at(-1), false);
  context.step = 1;
  context.app.querySelector = selector => selector === '.warm-results, .result-wrap' ? {} : null;
  run(); assert.equal(seen.at(-1), true);
  context.app.querySelector = () => ({});
  run(); assert.equal(seen.at(-1), false, 'shared results never qualify');
  context.app.querySelector = selector => selector === '.warm-results, .result-wrap' ? {} : null;
  context.hasAnswer = () => false;
  run(); assert.equal(seen.at(-1), false, 'incomplete personal results never qualify');
});
