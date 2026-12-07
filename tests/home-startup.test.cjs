const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');

function element(tag, attributes = {}) {
  const attrs = {...attributes};
  const classes = new Set((attrs.class || '').split(/\s+/).filter(Boolean));
  const node = {
    tagName: tag.toUpperCase(),
    dataset: Object.fromEntries(Object.entries(attrs).filter(([key]) => key.startsWith('data-')).map(([key, value]) => [key.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase()), value])),
    style: {setProperty() {}},
    classList: {
      add(...names) {names.forEach(name => classes.add(name));},
      remove(...names) {names.forEach(name => classes.delete(name));},
      contains(name) {return classes.has(name);},
      toggle(name, value) {if (value) classes.add(name); else classes.delete(name);}
    },
    getAttribute(name) {return Object.hasOwn(attrs, name) ? attrs[name] : null;},
    hasAttribute(name) {return Object.hasOwn(attrs, name);},
    setAttribute(name, value) {attrs[name] = String(value);},
    removeAttribute(name) {delete attrs[name];},
    value: attrs.value || '',
    complete: false,
    naturalWidth: 0,
    offsetWidth: 100
  };
  Object.defineProperty(node, 'src', {
    get() {return attrs.src;},
    set(value) {attrs.src = value; node.complete = false; node.naturalWidth = 0;}
  });
  return node;
}

function home({booting = false} = {}) {
  let markup = '', nodes = [];
  function matches(node, selector) {
    if (selector.startsWith('.')) return node.classList.contains(selector.slice(1));
    if (selector.startsWith('#')) return node.getAttribute('id') === selector.slice(1);
    const attr = selector.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
    if (!attr) throw new Error('Unexpected test selector: ' + selector);
    return attr[2] === undefined ? node.hasAttribute(attr[1]) : node.getAttribute(attr[1]) === attr[2];
  }
  const app = {
    get innerHTML() {return markup;},
    set innerHTML(value) {
      markup = value;
      nodes = [...value.matchAll(/<([a-z][\w-]*)(\s[^<>]*?)?>/gi)].map(([, tag, raw = '']) => {
        const attrs = Object.fromEntries([...raw.matchAll(/([^\s=/>]+)(?:="([^"]*)")?/g)].map(([, name, value = '']) => [name, value]));
        return element(tag, attrs);
      });
    },
    querySelector(selector) {return nodes.find(node => matches(node, selector)) || null;},
    querySelectorAll(selector) {return nodes.filter(node => matches(node, selector));}
  };
  const ids = {language: element('select'), prototype: element('span')};
  const context = {
    app, answers: {}, step: -1, lang: 'en', compactStarted: false,
    PawdayBooting: booting,
    qs: ['family', 'home', 'size', 'experience', 'alone', 'walk', 'leash', 'care', 'budget', 'noise', 'adoption', 'together', 'allergy'].map(key => ({key})),
    ui: {tag: 'Life with your dog'},
    L: (ru, en, zh) => ({ru, en, zh}),
    t: value => typeof value === 'string' ? value : value.en,
    render() {},
    moveToQuestion(next) {context.step = next;},
    hasAnswer(question) {const value = context.answers[question.key]; return Array.isArray(value) ? value.length > 0 : value !== undefined;},
    pick(key, value) {context.answers[key] = value;},
    v2Answers() {return {activity: ['from-quiz']};},
    document: {documentElement: {}, getElementById: id => ids[id], createElement: tag => element(tag)}
  };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(root, 'playful.js'), 'utf8'), context, {filename: 'playful.js'});
  vm.runInContext(fs.readFileSync(path.join(root, 'pwa/rhythm.js'), 'utf8'), context, {filename: 'pwa/rhythm.js'});
  return {
    context, app,
    start() {app.querySelector('[data-playful-start]').onclick();},
    choosePlace(place) {app.querySelector(`[data-place="${place}"]`).onclick();},
    chooseRhythm(value, event = 'oninput') {const slider = app.querySelector('#home-rhythm'); slider.value = String(value); slider[event]();},
    answers() {return JSON.parse(JSON.stringify(context.answers));},
    engineActivity() {return JSON.parse(JSON.stringify(context.v2Answers().activity));}
  };
}

test('the initial home loads one scene and does not select a preference', () => {
  const page = home();
  const scenes = page.app.querySelectorAll('[data-backdrop]');
  assert.equal(scenes.length, 3);
  assert.deepEqual(scenes.filter(node => node.hasAttribute('src')).map(node => node.getAttribute('src')), ['scenes/park.webp']);
  assert.ok(page.app.querySelectorAll('[data-place]').every(node => node.getAttribute('aria-pressed') === 'false'));
  page.start();
  assert.deepEqual(page.answers(), {});
  assert.equal(page.context.step, 0);
  assert.equal(page.context.qs.filter(page.context.hasAnswer).length, 0);
  assert.deepEqual(page.engineActivity(), ['from-quiz']);
});

test('selecting a place does not silently choose the untouched rhythm', () => {
  const page = home();
  page.choosePlace('hike');
  page.start();
  assert.deepEqual(page.answers(), {goal: [1], together: [2]});
  assert.deepEqual(page.engineActivity(), ['from-quiz']);
});

test('tapping the preview park is an explicit place choice', () => {
  const page = home();
  page.choosePlace('park');
  page.start();
  assert.deepEqual(page.answers(), {goal: [0, 1], together: [1]});
});

test('a rhythm choice keeps its meaning without inventing a place answer', () => {
  for (const [rhythm, activity] of [[0, 'slow_walks'], [1, 'park_play'], [2, 'sport']]) {
    const page = home();
    page.chooseRhythm(rhythm, 'onpointerup');
    page.start();
    const together = rhythm === 2 ? [3] : [];
    assert.deepEqual(page.answers(), {activity: [rhythm], together, homeRhythm: rhythm, homeRhythmChoices: together});
    assert.deepEqual(page.engineActivity(), [activity]);
    assert.equal(page.context.hasAnswer({key: 'together'}), rhythm === 2);
  }
});

test('explicit place and rhythm preserve the established combined mapping', () => {
  const page = home();
  page.choosePlace('hike');
  page.chooseRhythm(2);
  page.start();
  assert.deepEqual(page.answers(), {goal: [1], activity: [2], together: [2, 3], homeRhythm: 2, homeRhythmChoices: [2, 3]});
  assert.deepEqual(page.engineActivity(), ['sport']);
});

test('returning home without a new choice preserves later quiz answers', () => {
  const page = home();
  page.choosePlace('park');
  page.chooseRhythm(2);
  page.start();
  page.context.pick('together', [0]);
  page.context.playfulHome();
  page.start();
  assert.deepEqual(page.answers().together, [0]);
  assert.equal(page.answers().homeRhythm, undefined);
  assert.deepEqual(page.engineActivity(), ['from-quiz']);
});

test('scene transitions wait for the selected image and ignore a late previous load', () => {
  const page = home();
  const park = page.app.querySelector('[data-backdrop="park"]');
  const house = page.app.querySelector('[data-backdrop="home"]');
  const hike = page.app.querySelector('[data-backdrop="hike"]');
  page.choosePlace('home');
  assert.equal(house.src, 'scenes/home.webp');
  assert.equal(hike.hasAttribute('src'), false);
  assert.equal(park.classList.contains('is-visible'), true);
  page.choosePlace('hike');
  house.onload();
  assert.equal(house.classList.contains('is-visible'), false);
  hike.complete = true; hike.naturalWidth = 1200; hike.onload();
  assert.equal(hike.classList.contains('is-visible'), true);
  assert.equal(park.classList.contains('is-visible'), false);
});

test('a failed decorative image can retry without blocking quiz start', () => {
  const page = home();
  const house = page.app.querySelector('[data-backdrop="home"]');
  page.choosePlace('home');
  house.onerror();
  assert.equal(house.hasAttribute('src'), false);
  page.choosePlace('home');
  assert.equal(house.src, 'scenes/home.webp');
  page.start();
  assert.equal(page.context.step, 0);
});

test('an old image load cannot hide a freshly rendered home scene', () => {
  const page = home();
  page.choosePlace('home');
  const oldImage = page.app.querySelector('[data-backdrop="home"]');
  page.context.playfulHome();
  const currentImage = page.app.querySelector('[data-backdrop="home"]');
  assert.notEqual(oldImage, currentImage);
  oldImage.onload();
  assert.equal(currentImage.classList.contains('is-visible'), true);
});

test('the shared bootstrap can delay rendering until its final ready step', () => {
  const page = home({booting: true});
  assert.equal(page.app.innerHTML, '');
  page.context.PawdayBooting = false;
  page.context.render();
  assert.ok(page.app.querySelector('[data-playful-start]'));
});
