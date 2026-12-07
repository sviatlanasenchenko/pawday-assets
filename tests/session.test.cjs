const test = require('node:test');
const assert = require('node:assert/strict');
const {openApp, waitFor} = require('./helpers/app-dom.cjs');

const KEY = 'pawday-quiz-draft-v1';

async function firstAnswer(t) {
  const app = await openApp();
  t.after(() => app.close());
  app.click('[data-playful-start]');
  app.click('[data-answer-key="family"][data-choice="0"]');
  return app;
}

test('a reload restores partial grouped answers, the current step and saved language', async t => {
  const initial = await openApp({entry: 'ru/index.html', url: 'https://sviatlanasenchenko.github.io/pawday-assets/ru/'});
  t.after(() => initial.close());
  initial.click('[data-playful-start]');
  for (const [key, value] of [['family', 0], ['home', 2], ['size', 4], ['experience', 2]]) {
    initial.click(`[data-answer-key="${key}"][data-choice="${value}"]`);
    initial.click('[data-next]');
  }
  initial.click('[data-answer-key="alone"][data-choice="1"]');
  assert.equal(initial.value('step'), 4);
  assert.equal(initial.document.querySelector('[data-next]').disabled, true);

  const resumed = await openApp({storage: initial.storage()});
  t.after(() => resumed.close());
  assert.equal(resumed.value('step'), -1);
  assert.ok(resumed.document.querySelector('[data-resume-quiz]'));
  resumed.click('[data-resume-quiz]');
  assert.equal(resumed.value('step'), 4);
  assert.deepEqual(resumed.json('answers'), {family: [0], home: 2, size: [4], experience: 2, alone: 1});
  assert.equal(resumed.document.documentElement.lang, 'ru');
  assert.equal(resumed.document.querySelector('#language').value, 'ru');
  assert.equal(resumed.window.location.pathname, '/pawday-assets/ru/');
  assert.equal(resumed.document.querySelector('[data-next]').disabled, true);

  resumed.click('[data-answer-key="training"][data-choice="1"]');
  assert.equal(resumed.document.querySelector('[data-next]').disabled, false);
  resumed.click('[data-next]');
  const updated = JSON.parse(resumed.storage()[KEY]);
  assert.equal(updated.step, 5);
  assert.equal(updated.answers.training, 1);
  assert.deepEqual(resumed.errors, []);
});

test('an explicit rhythm survives reload without manufacturing a completed activity question', async t => {
  const initial = await openApp();
  t.after(() => initial.close());
  const slider = initial.document.querySelector('#home-rhythm');
  slider.value = '0';
  slider.dispatchEvent(new initial.window.Event('input', {bubbles: true}));
  initial.click('[data-playful-start]');
  const draft = JSON.parse(initial.storage()[KEY]);
  assert.deepEqual(draft.answers, {together: [], homeRhythm: 0, homeRhythmChoices: []});

  const resumed = await openApp({storage: initial.storage()});
  t.after(() => resumed.close());
  resumed.click('[data-resume-quiz]');
  assert.deepEqual(resumed.json('v2Answers().activity'), ['slow_walks']);
  assert.equal(resumed.value("hasAnswer(questionByKey('together'))"), false);
  assert.equal(resumed.value('qs.filter(hasAnswer).length'), 0);
  assert.deepEqual(resumed.errors, []);
});

test('Start over clears the draft and pending home choices before a new attempt', async t => {
  const app = await firstAnswer(t);
  app.click('.brand');
  assert.ok(app.document.querySelector('[data-resume-quiz]'));
  app.click('[data-place="hike"]');
  app.click('[data-restart-quiz]');
  assert.equal(app.storage()[KEY], undefined);
  assert.deepEqual(app.json('answers'), {});
  assert.equal(app.value('step'), -1);
  assert.equal(app.document.querySelector('[data-resume-quiz]'), null);
  app.click('[data-playful-start]');
  assert.deepEqual(app.json('answers'), {});
  assert.equal(app.value('qs.filter(hasAnswer).length'), 0);
});

test('expired, incompatible or conflicting drafts are discarded before they reach the quiz', async t => {
  const initial = await firstAnswer(t);
  const valid = JSON.parse(initial.storage()[KEY]);
  const variants = [
    {...valid, savedAt: Date.now() - 25 * 60 * 60 * 1000},
    {...valid, schema: 'older questionnaire'},
    {...valid, answers: {...valid.answers, family: [0, 1]}}
  ];
  for (const invalid of variants) {
    const app = await openApp({storage: {[KEY]: JSON.stringify(invalid)}});
    t.after(() => app.close());
    assert.equal(app.storage()[KEY], undefined);
    assert.equal(app.document.querySelector('[data-resume-quiz]'), null);
    app.click('[data-playful-start]');
    assert.equal(app.value('step'), 0);
    assert.deepEqual(app.json('answers'), {});
    assert.deepEqual(app.errors, []);
  }
});

test('denied browser storage does not prevent starting or answering the quiz', async t => {
  const app = await openApp({beforeParse(window) {
    for (const method of ['getItem', 'setItem', 'removeItem']) {
      window.Storage.prototype[method] = function () {throw new window.DOMException('Storage unavailable', 'SecurityError');};
    }
  }});
  t.after(() => app.close());
  assert.equal(app.window.PawdayAppReady, true);
  app.click('[data-playful-start]');
  app.click('[data-answer-key="family"][data-choice="0"]');
  app.click('[data-next]');
  assert.equal(app.value('step'), 1);
  assert.deepEqual(app.json('answers'), {family: [0]});
  assert.deepEqual(app.errors, []);
});

test('a draft removed after rendering Resume leaves a working fresh-start action', async t => {
  const initial = await firstAnswer(t);
  const app = await openApp({storage: initial.storage()});
  t.after(() => app.close());
  assert.ok(app.document.querySelector('[data-resume-quiz]'));
  app.window.sessionStorage.removeItem(KEY);
  app.click('[data-resume-quiz]');
  if (app.value('step') < 0) {
    assert.equal(app.document.querySelector('[data-resume-quiz]'), null);
    app.click('[data-playful-start]');
  }
  assert.equal(app.value('step'), 0);
  assert.deepEqual(app.json('answers'), {});
});

test('Continue records a restored pending answer once without requiring another selection', async t => {
  const initial = await firstAnswer(t);
  assert.equal(initial.events().filter(event => event.name === 'quiz_answer').length, 0);
  const app = await openApp({storage: initial.storage()});
  t.after(() => app.close());
  await waitFor(() => app.events().some(event => event.name === 'quiz_ready'));
  app.click('[data-resume-quiz]');
  app.click('[data-next]');
  const familyAnswers = () => app.events().filter(event => event.name === 'quiz_answer' && event.params.question_id === 'family');
  assert.equal(familyAnswers().length, 1);
  assert.equal(app.value('step'), 1);
  assert.equal(app.events().filter(event => event.name === 'quiz_resume').length, 1);
  app.click('[data-back]');
  app.click('[data-next]');
  assert.equal(familyAnswers().length, 1);
  assert.deepEqual(app.errors, []);
});
