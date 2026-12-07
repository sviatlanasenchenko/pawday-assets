'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const telemetry = fs.readFileSync(path.join(root, 'pwa/telemetry.js'), 'utf8');
const appSource = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const choiceFunctions = appSource.slice(appSource.indexOf('function questionByKey('), appSource.indexOf('function scores('));
const rhythm = fs.readFileSync(path.join(root, 'pwa/rhythm.js'), 'utf8');
const TAG = 'G-P89DCP7B5Q';

function fixture(options = {}) {
  const scripts = [], listeners = new Map(), windowListeners = new Map(), timers = new Map(), hostEvents = [];
  let timerId = 0;
  let sourceWindow;
  const app = {
    mode: 'home',
    contains: target => target.inApp !== false,
    querySelector(selector) {
      if (selector === '.shared-results') return this.mode === 'shared' ? {} : null;
      if (selector === '#question-title') return this.mode === 'question' ? {focus() {}} : null;
      if (selector === '.warm-results, .result-wrap') return this.mode === 'result' ? {} : null;
      return null;
    }
  };
  const document = {
    head: {appendChild(node) { scripts.push(node); }},
    querySelector(selector) { return selector.includes('googletagmanager.com') ? scripts.find(script => script.src?.includes('googletagmanager.com/gtag/js')) || null : null; },
    createElement() { return {setAttribute(key, value) { this[key] = value; }}; },
    addEventListener(name, fn, capture) {
      if (!listeners.has(name)) listeners.set(name, []);
      listeners.get(name).push({fn, capture});
    }
  };
  if (options.existingTag) scripts.push({src: 'https://www.googletagmanager.com/gtag/js?id=' + TAG});
  const page = new URL(options.url || 'https://sviatlanasenchenko.github.io/pawday-assets/');
  const sandbox = {
    document, URL, Date, Promise, Set, Map, WeakSet,
    location: page, __app: app,
    setTimeout(fn) { timers.set(++timerId, fn); return timerId; },
    clearTimeout(id) { timers.delete(id); },
    addEventListener(name, fn) { windowListeners.set(name, [...windowListeners.get(name) || [], fn]); },
    scrollTo() {},
    __renderValue: {preserved: true},
    __renderFailure: null,
    __PAWDAY_ANALYTICS_DISABLED__: options.disabled || false
  };
  if (options.appReady) sandbox.PawdayAppReady = true;
  if (options.embedded) sandbox.frameElement = {pawdayElapsed: () => 2345};
  if (options.startupReady !== undefined) sandbox.PawdayStartup = {
    failed: () => false,
    isReady: () => options.startupReady,
    elapsed: () => 1234,
    trackerReady() {
      sandbox.PawdayTelemetry.emit('quiz_load_start', {});
      if (options.earlyError) sandbox.PawdayTelemetry.error('timeout', 'startup_timeout');
    }
  };
  sandbox.window = sandbox;
  sandbox.parent = options.embedded ? {
    location: new URL(options.parentUrl || 'https://paw-day.com/'),
    PawdayTelemetry: options.missingHost ? undefined : {
      emit(name, params, source) {
        assert.equal(source, sourceWindow);
        hostEvents.push([name, JSON.parse(JSON.stringify(params))]);
        return true;
      }
    }
  } : sandbox;
  if (options.existingTag) sandbox.dataLayer = [['js', new Date()], ['config', TAG]];
  const context = vm.createContext(sandbox);
  const run = code => vm.runInContext(code, context);
  sourceWindow = run('window');
  // Exercise the real choice validation and the existing final rhythm pick wrapper.
  run(`
    let step = -1, answers = {}, lang = 'en', playfulPlaceTouched = false, playfulRhythmTouched = false;
    const app = window.__app;
    const field = (key, multi = false) => ({key, multi, options: [0, 1, 2, 3, 4].map(id => ({id}))});
    const qs = [field('size', true), {...field('alone'), parts: [field('alone'), field('training')]}, field('together', true), field('family', true), field('allergy')];
    function render() {
      if (window.__renderFailure) throw window.__renderFailure;
      app.mode = step < 0 ? 'home' : step === qs.length ? 'result' : 'question';
      return window.__renderValue;
    }
    function moveToQuestion(next) { step = next; return render(); }
    function v2Answers(source = answers) { return {...source}; }
    function playfulHome() {}
  `);
  run(choiceFunctions);
  run("const plainHasAnswer = hasAnswer; hasAnswer = function(Q) { return Q.parts ? Q.parts.every(plainHasAnswer) : plainHasAnswer(Q); };");
  run(rhythm);
  if (Number.isInteger(options.currentStep)) run(`step = ${options.currentStep}; render();`);
  run(telemetry);
  function capture(dataset, type = 'click', extra = {}) {
    const target = {dataset, disabled: false, inApp: true, closest() { return this; }, ...extra};
    const event = {target, isTrusted: true};
    for (const listener of listeners.get(type) || []) listener.fn(event);
    return target;
  }
  async function click(dataset, handler, extra) {
    capture(dataset, 'click', extra);
    const value = handler ? run(handler) : undefined;
    await Promise.resolve();
    return value;
  }
  const events = () => options.embedded ? hostEvents : Array.from(sandbox.dataLayer || [], item => Array.from(item)).filter(item => item[0] === 'event').map(item => [item[1], JSON.parse(JSON.stringify(item[2]))]);
  return {sandbox, run, click, capture, scripts, listeners, timers, windowListeners, hostEvents, events, app};
}
const count = (f, name) => f.events().filter(event => event[0] === name).length;
async function start(f) {
  assert.equal(f.sandbox.PawdayTelemetry.ready(), true);
  await f.click({playfulStart: ''}, 'moveToQuestion(0)');
}

test('standalone creates one async tag/config, never a second page_view, and ready is explicit', () => {
  const f = fixture();
  assert.equal(f.scripts.length, 1);
  assert.equal(f.scripts[0].async, true);
  assert.equal(count(f, 'quiz_ready'), 0);
  assert.equal(f.sandbox.PawdayTelemetry.ready(), true);
  f.sandbox.PawdayTelemetry.ready();
  f.run(telemetry);
  assert.equal(count(f, 'quiz_ready'), 1);
  assert.equal(f.scripts.length, 1);
  assert.equal(Array.from(f.sandbox.dataLayer).filter(item => item[0] === 'config' && item[1] === TAG).length, 1);
  assert.equal(count(f, 'page_view'), 0);
  assert.equal(f.sandbox.PawdayTelemetry.emit('page_view', {}), false);
  assert.equal(f.listeners.get('click').length, 1);
});

test('an existing GA config is preserved without creating a duplicate tag/config', () => {
  const f = fixture({existingTag: true});
  f.sandbox.PawdayTelemetry.ready();
  assert.equal(f.scripts.length, 1);
  assert.equal(Array.from(f.sandbox.dataLayer).filter(item => item[0] === 'config').length, 1);
});

test('standalone load_start is one-off and the embed leaves load_start to the host', () => {
  const f = fixture();
  assert.equal(f.sandbox.PawdayTelemetry.emit('quiz_load_start', {stage: 'bootstrap'}), true);
  assert.equal(f.sandbox.PawdayTelemetry.emit('quiz_load_start', {stage: 'bootstrap'}), false);
  assert.equal(count(f, 'quiz_load_start'), 1);
  const embedded = fixture({embedded: true});
  assert.equal(embedded.sandbox.PawdayTelemetry.emit('quiz_load_start', {}), false);
  assert.equal(embedded.hostEvents.length, 0);
});

test('standalone startup diagnostics are not duplicated by the runtime listener', () => {
  const f = fixture();
  f.sandbox.PawdayStartup = {failed: () => true};
  f.sandbox.PawdayTelemetry.error('bootstrap', 'runtime_error');
  for (const handler of f.windowListeners.get('error')) handler({target: f.run('window'), error: new Error('startup')});
  assert.equal(count(f, 'quiz_error'), 1);
  assert.equal(f.events().at(-1)[1].stage, 'bootstrap');
});

test('same-origin srcdoc only uses the parent adapter with the actual source window', async () => {
  const f = fixture({embedded: true, url: 'about:srcdoc'});
  await start(f);
  assert.equal(f.scripts.length, 0);
  assert.equal(f.sandbox.gtag, undefined);
  assert.deepEqual(f.events().map(event => event[0]), ['quiz_ready', 'quiz_start', 'quiz_question_view']);
  assert(f.events().every(event => event[1].entry_point === 'embed'));
  assert.equal(f.windowListeners.has('error'), false);
  assert.equal(f.windowListeners.has('unhandledrejection'), false);
});

test('early embedded events queue until the host accepts them, with no duplicate delivery', () => {
  const f = fixture({embedded: true, missingHost: true});
  f.sandbox.PawdayTelemetry.ready();
  assert.equal(f.hostEvents.length, 0);
  f.sandbox.parent.PawdayTelemetry = {emit(name, params) { f.hostEvents.push([name, params]); return true; }};
  for (const [id, fn] of [...f.timers]) { f.timers.delete(id); fn(); }
  assert.equal(f.hostEvents.length, 1);
  f.sandbox.PawdayTelemetry.ready();
  assert.equal(f.hostEvents.length, 1);
});

test('localhost, unrecognised origins, preview URLs and explicit opt-outs never load or send analytics', async () => {
  for (const options of [
    {url: 'http://localhost:3000/'}, {url: 'https://example.com/'},
    {url: 'https://paw-day.com/?preview=1'}, {url: 'https://paw-day.com/?pawday_analytics=off'},
    {url: 'https://paw-day.com/?analytics=0'}, {disabled: true},
    {embedded: true, parentUrl: 'https://paw-day.com/?preview=1'},
    {embedded: true, parentUrl: 'http://localhost:8080/'}
  ]) {
    const f = fixture(options);
    await start(f);
    assert.equal(f.scripts.length, 0, JSON.stringify(options));
    assert.equal(f.events().length, 0, JSON.stringify(options));
    assert.equal(f.timers.size, 0, JSON.stringify(options));
  }
});

test('answers require successful explicit Continue; setting defaults and re-renders alone are not answers', async () => {
  const f = fixture();
  await start(f);
  f.run('render(); render();');
  assert.equal(count(f, 'quiz_question_view'), 1);
  await f.click({choice: '0', answerKey: 'size'}, "pick('size', 0)");
  assert.equal(count(f, 'quiz_answer'), 0);
  await f.click({next: ''}, 'moveToQuestion(1)');
  assert.equal(count(f, 'quiz_answer'), 1);
  assert.deepEqual(f.events().slice(-2).map(event => event[0]), ['quiz_answer', 'quiz_question_view']);
  assert.equal(f.events().find(event => event[0] === 'quiz_answer')[1].question_id, 'size');
  // Partial grouped selection is not accepted, even if a faulty handler moves ahead.
  await f.click({choice: '0', answerKey: 'alone'}, "pick('alone', 0)");
  await f.click({next: ''}, 'moveToQuestion(2)');
  assert.equal(count(f, 'quiz_answer'), 1);
  // Programmatic home defaults have no explicit question interaction.
  f.run('answers.together = [0]; render();');
  assert.equal(count(f, 'quiz_answer'), 1);
  // Continue is an explicit confirmation; reselecting a valid answer is unnecessary.
  await f.click({next: ''}, 'moveToQuestion(3)');
  assert.equal(count(f, 'quiz_answer'), 2);
});

test('Continue survives a microtask checkpoint between native capture and the target handler', async () => {
  const f = fixture();
  await start(f);
  f.run("pick('size', 0)");
  f.capture({next: ''});
  // Native input may drain microtasks after the capture listener returns,
  // before the target's onclick runs; a synchronous dispatch does not model this.
  await Promise.resolve();
  f.run('moveToQuestion(1)');
  assert.equal(count(f, 'quiz_answer'), 1);
  assert.deepEqual(f.events().slice(-2).map(event => event[0]), ['quiz_answer', 'quiz_question_view']);
  assert.equal(f.events().find(event => event[0] === 'quiz_answer')[1].question_id, 'size');

  // A previous input's deferred cleanup must not erase a newer pending action.
  const previousCleanup = Array.from(f.timers.values()).at(-1);
  assert.equal(typeof previousCleanup, 'function');
  f.run('answers.alone = 0; answers.training = 1;');
  f.capture({next: ''});
  previousCleanup();
  await Promise.resolve();
  f.run('moveToQuestion(2)');
  assert.equal(count(f, 'quiz_answer'), 2);
});

test('Resume then Continue confirms the restored pending answer once without reselecting it', async () => {
  const f = fixture();
  f.sandbox.PawdayTelemetry.ready();
  await f.click({playfulStart: '', resumeQuiz: ''}, 'answers.size = [0]; moveToQuestion(0)');
  assert.equal(count(f, 'quiz_start'), 0);
  assert.equal(count(f, 'quiz_answer'), 0);
  await f.click({next: ''}, 'moveToQuestion(1)');
  assert.equal(count(f, 'quiz_answer'), 1);
  f.run('moveToQuestion(0)');
  await f.click({next: ''}, 'moveToQuestion(1)');
  assert.equal(count(f, 'quiz_answer'), 1);
});

test('Start confirms explicitly chosen home preferences, while decorative defaults and Resume do not', async () => {
  const f = fixture();
  f.run('qs.unshift(qs.splice(2, 1)[0]); playfulPlaceTouched = true;');
  f.sandbox.PawdayTelemetry.ready();
  await f.click({playfulStart: ''}, 'answers.together = [2]; playfulPlaceTouched = false; moveToQuestion(1)');
  assert.deepEqual(f.events().map(event => event[0]), ['quiz_ready', 'quiz_start', 'quiz_answer', 'quiz_question_view']);
  assert.equal(f.events()[2][1].question_id, 'together');
  const defaults = fixture();
  defaults.sandbox.PawdayTelemetry.ready();
  await defaults.click({playfulStart: ''}, 'answers.together = [0]; moveToQuestion(0)');
  assert.equal(count(defaults, 'quiz_answer'), 0);
  const resumed = fixture();
  resumed.run('playfulPlaceTouched = true');
  resumed.sandbox.PawdayTelemetry.ready();
  await resumed.click({playfulStart: '', resumeQuiz: ''}, 'answers.together = [0]; moveToQuestion(0)');
  assert.equal(count(resumed, 'quiz_answer'), 0);
});

test('late standalone telemetry flushes startup events before ready and installs hooks on the current screen', async () => {
  const f = fixture({startupReady: true, earlyError: true, currentStep: 1});
  assert.deepEqual(f.events().map(event => event[0]), ['quiz_load_start', 'quiz_error', 'quiz_ready', 'quiz_question_view']);
  assert.equal(f.events().find(event => event[0] === 'quiz_ready')[1].load_ms, 1234);
  assert.equal(f.events().at(-1)[1].question_id, 'alone');
  f.sandbox.PawdayTelemetry.ready();
  f.sandbox.PawdayStartup.trackerReady();
  assert.equal(count(f, 'quiz_ready'), 1);
  assert.equal(count(f, 'quiz_load_start'), 1);
  f.run('answers.alone = 0; answers.training = 1;');
  await f.click({next: ''}, 'moveToQuestion(2)');
  assert.equal(count(f, 'quiz_answer'), 1);
});

test('late embedded telemetry observes the checked-ready flag without a second Google tag', () => {
  const f = fixture({embedded: true, appReady: true, currentStep: 0});
  assert.deepEqual(f.events().map(event => event[0]), ['quiz_ready', 'quiz_question_view']);
  assert.equal(f.events()[0][1].load_ms, 2345);
  assert.equal(f.scripts.length, 0);
  f.sandbox.PawdayTelemetry.ready();
  assert.equal(count(f, 'quiz_ready'), 1);
});

test('a complete grouped question records one screen key; Back and unchanged Continue do not repeat an answer', async () => {
  const f = fixture();
  await start(f);
  f.run('moveToQuestion(1)');
  await f.click({choice: '0', answerKey: 'alone'}, "pick('alone', 0)");
  await f.click({choice: '1', answerKey: 'training'}, "pick('training', 1)");
  await f.click({next: ''}, 'moveToQuestion(2)');
  assert.equal(count(f, 'quiz_answer'), 1);
  assert.equal(f.events().find(event => event[0] === 'quiz_answer')[1].question_id, 'alone');
  f.run('moveToQuestion(1); render(); render();');
  assert.equal(f.events().at(-1)[1].direction, 'back');
  await f.click({next: ''}, 'moveToQuestion(2)');
  assert.equal(count(f, 'quiz_answer'), 1);
  assert.equal(f.events().at(-1)[1].direction, 'forward');
  f.run('moveToQuestion(1)');
  await f.click({choice: '2', answerKey: 'training'}, "pick('training', 2)");
  await f.click({next: ''}, 'moveToQuestion(2)');
  assert.equal(count(f, 'quiz_answer'), 2);
});

test('Resume does not create a start; Restart waits for the next Start; results count once per attempt', async () => {
  const f = fixture();
  f.sandbox.PawdayTelemetry.ready();
  await f.click({playfulStart: '', resumeQuiz: ''}, 'answers.size = [0]; moveToQuestion(1)');
  assert.equal(count(f, 'quiz_start'), 0);
  assert.equal(count(f, 'quiz_resume'), 1);
  f.run('answers = {size:[0],alone:0,training:0,together:[0],family:[0],allergy:0}; moveToQuestion(qs.length); render();');
  assert.equal(count(f, 'quiz_result_view'), 1);
  f.run('moveToQuestion(0)');
  assert.equal(f.events().at(-1)[1].direction, 'edit');
  f.run('moveToQuestion(qs.length)');
  assert.equal(count(f, 'quiz_result_view'), 1);
  await f.click({restartQuiz: ''}, 'answers = {}; step = -1; render();');
  assert.equal(count(f, 'quiz_start'), 0);
  await f.click({playfulStart: ''}, 'moveToQuestion(0)');
  assert.equal(count(f, 'quiz_start'), 1);
  f.run('answers = {size:[0],alone:0,training:0,together:[0],family:[0],allergy:0}; moveToQuestion(qs.length)');
  assert.equal(count(f, 'quiz_result_view'), 2);
});

test('a shared or incomplete result is not a completed quiz, and ready tracks only the current screen', () => {
  const f = fixture();
  f.run('step = 1; render()');
  f.sandbox.PawdayTelemetry.ready();
  assert.equal(count(f, 'quiz_start'), 0);
  assert.equal(count(f, 'quiz_question_view'), 1);
  assert.equal(f.events().at(-1)[1].question_id, 'alone');
  f.run('step = qs.length; render()');
  assert.equal(count(f, 'quiz_result_view'), 0);
  const shared = fixture();
  shared.app.mode = 'shared';
  shared.run('step = qs.length');
  shared.sandbox.PawdayTelemetry.ready();
  assert.deepEqual(shared.events().map(event => event[0]), ['quiz_ready']);
});

test('payloads contain no raw answers, personal data, error text, URLs, stacks or arbitrary parameters', async () => {
  const f = fixture();
  await start(f);
  f.run('moveToQuestion(3)');
  await f.click({choice: '1', answerKey: 'family'}, "pick('family', 1)");
  await f.click({next: ''}, 'moveToQuestion(4)');
  await f.click({choice: '2', answerKey: 'allergy'}, "pick('allergy', 2)");
  f.sandbox.PawdayTelemetry.emit('quiz_answer', {
    question_id: 'allergy', question_index: 5, answer: 'has allergy', children: ['Lana'],
    answers: {family: [1], allergy: 2}, email: 'private@example.com', url: 'https://secret.example/?name=Lana'
  });
  f.sandbox.PawdayTelemetry.emit('quiz_error', {
    stage: 'runtime', error_code: 'runtime_error', error_message: 'Lana private@example.com',
    url: 'https://secret.example/', stack: 'sensitive stack'
  });
  f.sandbox.PawdayTelemetry.error('runtime', 'runtime_error');
  f.sandbox.PawdayTelemetry.error('runtime', 'https://secret.example/');
  assert.equal(count(f, 'quiz_error'), 1);
  const text = JSON.stringify(f.events());
  for (const sensitive of ['has allergy', 'Lana', 'private@example.com', 'https://secret.example/', 'sensitive stack', '"answers"', '"answer"', '"children"']) assert.equal(text.includes(sensitive), false, sensitive);
  const diagnostic = f.events().find(event => event[0] === 'quiz_error')[1];
  assert.deepEqual(Object.keys(diagnostic).sort(), ['app_version', 'entry_point', 'error_code', 'send_to', 'stage']);
  assert.equal(diagnostic.send_to, TAG);
});

test('render wrapper and unchanged pick preserve returns, this/arguments and exceptions without duplicate errors', async () => {
  const f = fixture();
  await start(f);
  assert.equal(f.run('render()'), f.sandbox.__renderValue);
  // The real rhythm + app pick returns undefined; the wrapper must preserve it.
  assert.equal(await f.click({choice: '0', answerKey: 'size'}, "pick('size', 0)"), undefined);
  const failure = new Error('private@example.com https://secret.example/');
  f.sandbox.__renderFailure = failure;
  assert.throws(() => f.run('render()'), value => value === failure);
  for (const handler of f.windowListeners.get('error')) handler({target: f.run('window'), error: failure, message: failure.message});
  assert.equal(count(f, 'quiz_error'), 1);
  assert.equal(JSON.stringify(f.events()).includes(failure.message), false);
  const receiver = fixture();
  receiver.run('render = function () { return {receiver: this, args: Array.from(arguments)}; };');
  receiver.sandbox.PawdayTelemetry.ready();
  const call = receiver.run('render.call({label: "preserve"}, 3, 4)');
  assert.equal(call.receiver.label, 'preserve');
  assert.deepEqual(Array.from(call.args), [3, 4]);
});

test('repeated Start clicks in one pending attempt emit one start and error listeners never send diagnostics text', async () => {
  const f = fixture();
  f.sandbox.PawdayTelemetry.ready();
  await f.click({playfulStart: ''});
  await f.click({playfulStart: ''}, 'moveToQuestion(0)');
  assert.equal(count(f, 'quiz_start'), 1);
  for (const handler of f.windowListeners.get('unhandledrejection')) handler({reason: new Error('sensitive-user@example.com')});
  assert.equal(count(f, 'quiz_error'), 1);
  assert.equal(f.events().at(-1)[1].error_code, 'unhandled_rejection');
  assert.equal(JSON.stringify(f.events()).includes('sensitive-user@example.com'), false);
});

test('disabled/outside-app clicks do not create starts and programmatic choices wait for explicit confirmation', async () => {
  const f = fixture();
  f.sandbox.PawdayTelemetry.ready();
  await f.click({playfulStart: ''}, null, {disabled: true});
  await f.click({playfulStart: ''}, null, {inApp: false});
  assert.equal(count(f, 'quiz_start'), 0);
  await f.click({playfulStart: ''}, 'moveToQuestion(0)');
  f.run("pick('size', 0)");
  assert.equal(count(f, 'quiz_answer'), 0);
  await f.click({next: ''}, 'moveToQuestion(1)');
  assert.equal(count(f, 'quiz_answer'), 1);
});

test('ready reports false if an earlier failed script left app bindings uninitialised', () => {
  const window = {location: new URL('http://localhost:3000/'), addEventListener() {}};
  window.parent = window;
  const context = vm.createContext({window, URL});
  vm.runInContext(telemetry, context);
  assert.throws(() => vm.runInContext('throw new Error("core failed"); const qs = [];', context));
  assert.equal(window.PawdayTelemetry.ready(), false);
});
