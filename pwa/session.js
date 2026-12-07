/* A local, tab-scoped draft. Questionnaire answers never leave this module. */
(function () {
  'use strict';
  if (window.PawdaySession) return;
  const KEY = 'pawday-quiz-draft-v1';
  const MAX_AGE = 24 * 60 * 60 * 1000;
  const fields = qs.flatMap(question => question.parts || [question]);
  const schema = JSON.stringify(fields.map(q => [q.key, !!q.multi, q.options.map(o => o.id)]));
  const words = {
    en: ['Continue your quiz', 'Start over'],
    ru: ['Продолжить анкету', 'Начать заново'],
    zh: ['继续问卷', '重新开始']
  };

  function cleanAnswers(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
    const clean = {};
    for (const field of fields) {
      if (!Object.prototype.hasOwnProperty.call(input, field.key)) continue;
      const value = input[field.key];
      const allowed = id => Number.isInteger(id) && field.options.some(o => o.id === id);
      if (field.multi) {
        if (!Array.isArray(value) || value.length > field.options.length || !value.every(allowed)) return null;
        clean[field.key] = [...new Set(value)];
      } else {
        if (!allowed(value)) return null;
        clean[field.key] = value;
      }
    }
    if (clean.family?.includes(0) && clean.family.some(id => id === 1 || id === 2)) return null;
    for (const key of ['size', 'together']) {
      if (clean[key]?.includes(4) && clean[key].length > 1) return null;
    }
    if (Number.isInteger(input.homeRhythm) && input.homeRhythm >= 0 && input.homeRhythm <= 2 &&
        Array.isArray(input.homeRhythmChoices) && clean.together &&
        JSON.stringify(input.homeRhythmChoices) === JSON.stringify(clean.together)) {
      clean.homeRhythm = input.homeRhythm;
      clean.homeRhythmChoices = [...clean.together];
    }
    return clean;
  }

  function clear() {
    try { sessionStorage.removeItem(KEY); } catch (_) { /* Storage is optional. */ }
  }

  function read() {
    try {
      const raw = sessionStorage.getItem(KEY);
      if (!raw) return null;
      if (raw.length > 16000) { clear(); return null; }
      const draft = JSON.parse(raw);
      const clean = cleanAnswers(draft.answers);
      if (draft.version !== 1 || draft.schema !== schema || !clean ||
          !['en', 'ru', 'zh'].includes(draft.language) ||
          !Number.isInteger(draft.step) || draft.step < 0 || draft.step >= qs.length ||
          !Number.isFinite(draft.savedAt) || draft.savedAt > Date.now() + 60000 ||
          Date.now() - draft.savedAt > MAX_AGE) {
        clear(); return null;
      }
      return {...draft, answers: clean};
    } catch (_) { clear(); return null; }
  }

  function isSharedResult() {
    try { return window.parent.location.hash.startsWith('#pawday-result='); }
    catch (_) { return window.location.hash.startsWith('#pawday-result='); }
  }

  function save() {
    if (isSharedResult()) return;
    if (step === qs.length) { clear(); return; }
    if (step < 0 || step >= qs.length) return;
    const clean = cleanAnswers(answers);
    if (!clean) return;
    try {
      sessionStorage.setItem(KEY, JSON.stringify({
        version: 1, schema, language: lang, step, answers: clean, savedAt: Date.now()
      }));
    } catch (_) { /* Private mode or a full storage must not stop the quiz. */ }
  }

  function restore() {
    const draft = read();
    if (isSharedResult()) return false;
    if (!draft) { restart(); return false; }
    answers = draft.answers;
    step = draft.step;
    lang = draft.language;
    dayId = null;
    compare = false;
    // Use the existing locale handler so URL and metadata follow the language.
    const select = document.getElementById('language');
    if (select?.onchange) {
      select.value = lang;
      select.onchange.call(select, {target: select});
    } else { render(); }
    window.scrollTo({top: 0, behavior: 'instant'});
    app.querySelector('#question-title')?.focus({preventScroll: true});
    return true;
  }

  function restart() {
    clear();
    answers = {};
    step = -1;
    dayId = null;
    compare = false;
    if (typeof playfulPlaceTouched !== 'undefined') playfulPlaceTouched = false;
    if (typeof playfulRhythmTouched !== 'undefined') playfulRhythmTouched = false;
    render();
    app.querySelector('[data-playful-start]')?.focus({preventScroll: true});
  }

  function decorateHome() {
    if (step >= 0 || isSharedResult()) return;
    const draft = read();
    const button = app.querySelector('[data-playful-start]');
    if (!draft || !button || button.dataset.resumeQuiz !== undefined) return;
    const labels = words[lang] || words.en;
    button.dataset.resumeQuiz = '';
    button.firstChild.textContent = labels[0];
    button.setAttribute('aria-label', labels[0]);
    button.onclick = restore;
    const reset = document.createElement('button');
    reset.type = 'button';
    reset.className = 'textbutton pawday-restart';
    reset.style.cssText = 'display:block;min-height:44px;margin:8px 0;';
    reset.dataset.restartQuiz = '';
    reset.textContent = labels[1];
    reset.onclick = restart;
    button.after(reset);
  }

  const beforeRender = render;
  render = function () {
    const result = beforeRender.apply(this, arguments);
    save();
    decorateHome();
    return result;
  };
  window.addEventListener('pagehide', save);
  window.PawdaySession = {restore, clear, save, restart};
  decorateHome();
})();
