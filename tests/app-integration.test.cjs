const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {root, openApp, waitFor} = require('./helpers/app-dom.cjs');

async function finishQuiz(app) {
  const visited = [];
  app.click('[data-playful-start]');
  for (let guard = 0; guard < 15 && app.value('step < qs.length'); guard++) {
    const question = app.json('qs[step]');
    visited.push(question.key);
    for (const field of question.parts || [question]) {
      app.click('[data-answer-key="' + field.key + '"][data-choice="' + field.options[0].id + '"]');
    }
    const next = app.document.querySelector('[data-next]');
    assert.ok(next && !next.disabled, question.key + ' can continue after a valid answer');
    if (app.value('step === qs.length - 1')) {
      assert.equal(
        app.document.querySelectorAll('.compact-actions [data-next], .compact-actions [data-return-results]').length,
        1,
        'the final question has exactly one results action'
      );
    }
    app.click('[data-next]');
    await Promise.resolve();
  }
  const resultHeading = app.document.querySelector('.results-intro h1') || app.document.querySelector('.result-wrap h1');
  assert.equal(app.document.activeElement, resultHeading, 'explicit completion moves focus to the result heading');
  return visited;
}

test('all actual standalone modules start cleanly with 142 breeds and no invented answers', async t => {
  const app = await openApp(); t.after(() => app.close());
  assert.deepEqual(app.errors, []);
  assert.equal(app.value('breeds.length'), 142);
  assert.equal(app.value('qs.length'), 13);
  assert.equal(app.document.querySelector('#pawday-startup').hidden, true);
  assert.equal(app.value('step'), -1);
  app.click('[data-playful-start]');
  assert.equal(app.value('step'), 0);
  assert.deepEqual(app.json('answers'), {});
  assert.equal(app.value('qs.filter(hasAnswer).length'), 0);
  assert.ok(app.document.querySelector('#question-title'));
  assert.deepEqual(app.errors, []);
  assert.equal(app.events().filter(event => event.name === 'quiz_load_start').length, 1);
  assert.equal(app.events().filter(event => event.name === 'quiz_ready').length, 1);
  assert.equal(app.events().filter(event => event.name === 'quiz_start').length, 1);
});

test('blocked or stalled analytics does not block the page or the first question', async t => {
  for (const key of ['fail', 'hang']) {
    const app = await openApp({[key]: ['pwa/telemetry.js']}); t.after(() => app.close());
    assert.equal(app.window.PawdayAppReady, true, key);
    app.click('[data-playful-start]');
    assert.equal(app.value('step'), 0, key);
    assert.deepEqual(app.errors, []);
  }
});

test('a missing core script leaves an explicit retry state and never reports ready', async t => {
  const app = await openApp({fail: ['breeds.js']}); t.after(() => app.close());
  assert.equal(app.window.PawdayStartup.failed(), true);
  assert.equal(app.document.querySelector('[data-startup-retry]').hidden, false);
  assert.notEqual(app.window.PawdayAppReady, true);
  await waitFor(() => !!app.window.PawdayTelemetry);
  assert.equal(app.events().some(event => event.name === 'quiz_error' && event.params.error_code === 'critical_script'), true);
  assert.equal(app.events().some(event => event.name === 'quiz_ready'), false);
});

test('all three language routes and explicit index pages preserve their language', async t => {
  for (const [route, language] of [['en/', 'en'], ['ru/', 'ru'], ['zh/', 'zh-Hans'], ['ru/index.html', 'ru'], ['zh/index.html', 'zh-Hans']]) {
    const app = await openApp({entry: route.endsWith('/') ? route + 'index.html' : route, url: 'https://sviatlanasenchenko.github.io/pawday-assets/' + route});
    t.after(() => app.close());
    assert.equal(app.document.documentElement.lang, language, route);
    app.click('[data-playful-start]');
    assert.equal(app.value('step'), 0, route);
    assert.deepEqual(app.errors, [], route);
  }
});

test('the inline recovery bootstrap matches its maintainable source in every entry', () => {
  const source = fs.readFileSync(path.join(root, 'pwa/startup.js'), 'utf8').trimEnd();
  for (const entry of ['index.html', 'en/index.html', 'ru/index.html', 'zh/index.html']) {
    const html = fs.readFileSync(path.join(root, entry), 'utf8');
    assert.equal(html.match(/<script data-pawday-bootstrap>\n([\s\S]*?)\n<\/script>/)[1], source, entry);
    assert.ok(html.indexOf('<meta charset="UTF-8">') < 1024, entry + ' declares encoding before the bootstrap');
    assert.match(html, /<script async src="pwa\/telemetry\.js/);
  }
});

test('the complete 13-question journey renders results and one coherent analytics funnel', async t => {
  const app = await openApp(); t.after(() => app.close());
  const visited = await finishQuiz(app);
  assert.equal(visited.length, 13);
  assert.equal(app.value('step'), 13);
  assert.ok(app.document.querySelector('.warm-results'));
  assert.deepEqual(app.errors, []);
  assert.equal(app.window.sessionStorage.getItem('pawday-quiz-draft-v1'), null);
  const names = app.events().map(event => event.name);
  assert.equal(names.filter(name => name === 'quiz_start').length, 1);
  assert.equal(names.filter(name => name === 'quiz_question_view').length, 13);
  assert.equal(names.filter(name => name === 'quiz_answer').length, 13);
  assert.equal(names.filter(name => name === 'quiz_result_view').length, 1);
  assert.deepEqual(app.events().filter(event => event.name === 'quiz_answer').map(event => event.params.question_id), visited);
});

test('a shared result boots as a read-only view and does not report a completed personal quiz', async t => {
  const sample = await openApp(); t.after(() => sample.close());
  const hash = sample.value('PawdayShare.url(PawdayShare.snapshot([{...breeds[0],matchPercent:75}],"ru"),location.href)');
  const shared = await openApp({url: hash}); t.after(() => shared.close());
  assert.ok(shared.document.querySelector('.shared-results'));
  assert.equal(shared.document.documentElement.lang, 'ru');
  assert.deepEqual(shared.errors, []);
  assert.equal(shared.events().some(event => event.name === 'quiz_result_view'), false);
});

test('the actual Tilda srcdoc and its inline adapters complete the same quiz', async t => {
  const host = await openApp({
    html: '<!doctype html><html lang="en"><head></head><body><div id="pawday-app-banner"><a href="https://sviatlanasenchenko.github.io/pawday-assets/">Install Pawday</a></div><div class="uc-pawday-title"><h1>Pawday</h1></div><div id="pawday-t123-mount" data-lang="en" data-assets-commit="' + 'a'.repeat(40) + '"></div><script src="/tilda/pawday-t123-loader.js"></script></body></html>',
    url: 'https://paw-day.com/', wait: false,
    beforeParse(window) {
      window.dataLayer = [['config', 'G-P89DCP7B5Q']];
      window.gtag = function () {window.dataLayer.push(arguments);};
    }
  });
  t.after(() => host.close());
  await waitFor(() => !!host.document.querySelector('iframe')?.srcdoc, 'generated srcdoc');
  const frame = host.document.querySelector('iframe');
  const banner = host.document.getElementById('pawday-app-banner');
  assert.equal(banner.hidden, true);
  const child = await openApp({html: frame.srcdoc, url: 'https://paw-day.com/', beforeParse(window) {
    Object.defineProperty(window, 'parent', {value: host.window});
    Object.defineProperty(window, 'frameElement', {value: frame});
    Object.defineProperty(frame, 'contentWindow', {get: () => window});
    Object.defineProperty(frame, 'contentDocument', {get: () => window.document});
  }});
  t.after(() => child.close());
  assert.deepEqual(child.errors, []);
  assert.equal(child.document.baseURI, 'https://cdn.jsdelivr.net/gh/sviatlanasenchenko/pawday-assets@' + 'a'.repeat(40) + '/');
  assert.equal(child.value('breeds.length'), 142);
  assert.equal(child.value('qs.length'), 13);
  assert.equal((await finishQuiz(child)).length, 13);
  assert.ok(child.document.querySelector('.warm-results'));
  assert.equal(banner.hidden, false);
  assert.equal(banner.previousElementSibling.id, 'pawday-tilda');
  assert.deepEqual(child.errors, []);
  assert.deepEqual(host.errors, []);
  assert.equal(host.events().filter(event => event.name === 'quiz_ready').length, 1);
  assert.equal(host.events().filter(event => event.name === 'quiz_result_view').length, 1);
  assert.equal(child.resources.requests.some(url => url.includes('googletagmanager')), false);
  child.click('.brand');
  assert.equal(banner.hidden, true);
});
