/* One sender per page. Only question IDs and bounded diagnostics leave the app.
 * Load early; call PawdayTelemetry.ready() after the final UI/session scripts.
 * The same-origin srcdoc host implements emit(name, cleanParams, sourceWindow).
 */
(function () {
  'use strict';
  if (window.PawdayTelemetry?.appTelemetryVersion === 1) return;
  const TAG = 'G-P89DCP7B5Q', VERSION = '2026-12-07';
  const ORIGINS = new Set(['https://paw-day.com', 'https://app.paw-day.com', 'https://sviatlanasenchenko.github.io']);
  const EVENTS = new Set(['quiz_load_start', 'quiz_ready', 'quiz_start', 'quiz_resume', 'quiz_question_view', 'quiz_answer', 'quiz_result_view', 'quiz_error']);
  const KEYS = new Set(['together', 'size', 'home', 'family', 'experience', 'alone', 'walk', 'leash', 'noise', 'allergy', 'care', 'budget', 'adoption', 'goal', 'activity', 'training', 'help', 'favorite']);
  const STAGES = new Set(['resource', 'runtime', 'promise', 'bootstrap', 'timeout']);
  const CODES = new Set(['critical_script', 'critical_stylesheet', 'optional_stylesheet', 'runtime_error', 'unhandled_rejection', 'startup_timeout', 'invalid_ui', 'missing_dependency', 'telemetry_unavailable']);
  const DIRECTIONS = new Set(['initial', 'forward', 'back', 'edit']);
  const embedded = window.parent !== window;
  const bootTime = Date.now(), pending = [], errorKeys = new Set(), caught = new WeakSet();
  let enabled = false, ready = false, readyEmitted = false, loadStartEmitted = false, installed = false, attempt = null, action = null;
  let lastScreen = null, rendering = 0, retryTimer = null, retries = 0;

  try {
    const host = embedded ? window.parent : window;
    const url = new URL(host.location.href), query = url.searchParams;
    enabled = ORIGINS.has(url.origin) && !host.__PAWDAY_ANALYTICS_DISABLED__ &&
      !host['ga-disable-' + TAG] && !query.has('preview') && !query.has('pawday_preview') &&
      !['0', 'off', 'false'].includes(query.get('analytics')) &&
      !['0', 'off', 'false'].includes(query.get('pawday_analytics'));
  } catch (_) { /* Unrecognised/cross-origin embeds never create their own tag. */ }

  function safeParams(name, input) {
    if (!EVENTS.has(name)) return null;
    const value = input && typeof input === 'object' ? input : {};
    const clean = {app_version: VERSION, entry_point: embedded ? 'embed' : 'standalone'};
    const number = (key, max) => {
      if (Number.isInteger(value[key]) && value[key] >= 0 && value[key] <= max) clean[key] = value[key];
    };
    number('question_count', 64);
    if (name === 'quiz_question_view' || name === 'quiz_answer') {
      if (!KEYS.has(value.question_id)) return null;
      clean.question_id = value.question_id;
      if (Number.isInteger(value.question_index) && value.question_index > 0 && value.question_index <= 64) clean.question_index = value.question_index;
      if (name === 'quiz_question_view' && DIRECTIONS.has(value.direction)) clean.direction = value.direction;
    }
    if (name === 'quiz_ready') number('load_ms', 3600000);
    if (name === 'quiz_result_view') number('elapsed_ms', 3600000);
    if (name === 'quiz_error') {
      if (!STAGES.has(value.stage) || !CODES.has(value.error_code)) return null;
      clean.stage = value.stage;
      clean.error_code = value.error_code;
    }
    return clean;
  }

  function flush() {
    if (!enabled || !embedded) return;
    try {
      const host = window.parent.PawdayTelemetry;
      if (host && host !== window.PawdayTelemetry && typeof host.emit === 'function') {
        while (pending.length) {
          const item = pending[0];
          if (host.emit(item[0], item[1], window) !== true) break;
          pending.shift();
        }
      }
    } catch (_) { /* Analytics must not interrupt the quiz. */ }
    if (pending.length && retries < 40 && retryTimer === null) {
      retryTimer = window.setTimeout(function () {
        retryTimer = null; retries += 1; flush();
      }, 250);
    }
  }

  function emit(name, input) {
    let params;
    try { params = safeParams(name, input); } catch (_) { return false; }
    if (!params || !enabled) return false;
    if (name === 'quiz_load_start') {
      if (embedded || loadStartEmitted) return false; // The embed loader owns this event.
      loadStartEmitted = true;
    }
    if (name === 'quiz_ready') {
      if (readyEmitted) return false;
      readyEmitted = true;
    }
    if (name === 'quiz_error') {
      const key = params.stage + ':' + params.error_code;
      if (errorKeys.has(key)) return false;
      errorKeys.add(key);
    }
    if (embedded) {
      if (pending.length >= 64) return false;
      pending.push([name, params]);
      flush();
      return true;
    }
    try { window.gtag('event', name, {...params, send_to: TAG}); return true; }
    catch (_) { return false; }
  }

  function error(stage, code) { return emit('quiz_error', {stage, error_code: code}); }
  function runtimeError(value, stage, code) {
    // The loader owns embedded runtime diagnostics; do not duplicate its events.
    if (embedded) return;
    // The standalone startup handler runs first and already reports fatal startup errors.
    if (window.PawdayStartup?.failed?.()) return;
    if (value && (typeof value === 'object' || typeof value === 'function')) {
      if (caught.has(value)) return;
      caught.add(value);
    }
    error(stage, code);
  }

  function configureStandalone() {
    if (!enabled || embedded) return;
    window.dataLayer = window.dataLayer || [];
    if (typeof window.dataLayer.push !== 'function') { enabled = false; return; }
    if (typeof window.gtag !== 'function') window.gtag = function () { window.dataLayer.push(arguments); };
    const queued = Array.isArray(window.dataLayer) ? window.dataLayer : [];
    const configured = queued.some(item => item && item[0] === 'config' && item[1] === TAG);
    if (!configured && !window.__pawdayGoogleTagConfigured) {
      if (!queued.some(item => item && item[0] === 'js')) window.gtag('js', new Date());
      // GA sends the normal initial page_view once. Quiz screens are custom events.
      window.gtag('config', TAG);
      window.__pawdayGoogleTagConfigured = true;
    }
    if (!document.querySelector('script[src*="googletagmanager.com/gtag/js"]')) {
      const script = document.createElement('script');
      script.async = true;
      script.id = 'pawday-google-tag';
      script.setAttribute('data-pawday-optional', 'analytics');
      script.src = 'https://www.googletagmanager.com/gtag/js?id=' + TAG;
      (document.head || document.documentElement).appendChild(script);
    }
  }

  function currentQuestion() { return typeof qs !== 'undefined' && typeof step !== 'undefined' ? qs[step] : null; }
  function questionParams(question, index) {
    return {question_id: question.key, question_index: index + 1, question_count: qs.length};
  }
  function complete(question) {
    return (question.parts || [question]).every(field => {
      const value = answers[field.key];
      const allowed = id => field.options.some(option => option.id === id);
      return field.multi ? Array.isArray(value) && value.length > 0 && value.every(allowed) : value !== undefined && allowed(value);
    });
  }
  function signature(question) {
    // Private, in-memory comparison only. Neither values nor this signature are emitted.
    return JSON.stringify((question.parts || [question]).map(field => {
      const value = answers[field.key];
      return Array.isArray(value) ? value.slice().sort((a, b) => a - b) : value;
    }));
  }
  function begin(resume) {
    action = null;
    // A failed start/repeated click does not manufacture a second attempt.
    if (!resume && attempt && !attempt.complete) { lastScreen = null; return; }
    if (!resume || !attempt) {
      attempt = {since: Date.now(), complete: false, accepted: new Map()};
    }
    lastScreen = null;
    emit(resume ? 'quiz_resume' : 'quiz_start', {question_count: qs.length});
  }
  function acceptContinue() {
    if (!attempt || !action || !['continue', 'home_confirm'].includes(action.kind) || action.committed ||
        (action.kind === 'continue' ? step <= action.index : step < 0) || !complete(action.question)) return;
    action.committed = true;
    const value = signature(action.question);
    if (attempt.accepted.get(action.question.key) === value) return;
    attempt.accepted.set(action.question.key, value);
    emit('quiz_answer', questionParams(action.question, action.index));
  }
  function observe() {
    if (!ready) return;
    if (app.querySelector('.shared-results')) { lastScreen = {kind: 'shared'}; return; }
    if (step < 0) { lastScreen = {kind: 'home'}; return; }
    const question = currentQuestion();
    if (question && app.querySelector('#question-title')) {
      // A restored screen can be ready without a new Start action.
      if (!attempt) attempt = {since: Date.now(), complete: false, accepted: new Map()};
      if (lastScreen?.kind === 'question' && lastScreen.key === question.key) return;
      const direction = lastScreen?.kind === 'question' ? (step < lastScreen.index ? 'back' : 'forward') :
        lastScreen?.kind === 'result' ? 'edit' : 'initial';
      emit('quiz_question_view', {...questionParams(question, step), direction});
      lastScreen = {kind: 'question', key: question.key, index: step};
    } else if (step === qs.length && app.querySelector('.warm-results, .result-wrap')) {
      lastScreen = {kind: 'result'};
      if (attempt && !attempt.complete && qs.every(complete)) {
        attempt.complete = true;
        emit('quiz_result_view', {question_count: qs.length, elapsed_ms: Math.min(3600000, Math.max(0, Date.now() - attempt.since))});
      }
    }
  }

  function setAction(value) {
    action = value;
    // Native input can drain microtasks between document capture and onclick.
    // Keep this action through the event dispatch, then clear only this action.
    window.setTimeout(() => { if (action === value) action = null; }, 0);
  }
  function capture(event) {
    const target = event.target?.closest?.('[data-restart-quiz], [data-playful-start], [data-start], [data-next], [data-live-continue], [data-return-results], [data-choice], [data-live-choice], #favorite-breed');
    if (!target || target.disabled || !app.contains(target)) return;
    const data = target.dataset || {};
    if (data.restartQuiz !== undefined) { attempt = null; action = null; lastScreen = null; return; }
    if (data.playfulStart !== undefined || data.start !== undefined) {
      if (step < 0) {
        const resume = data.resumeQuiz !== undefined;
        const explicitHomeChoice = !resume &&
          (typeof playfulPlaceTouched !== 'undefined' && playfulPlaceTouched ||
           typeof playfulRhythmTouched !== 'undefined' && playfulRhythmTouched);
        begin(resume);
        const homeQuestion = explicitHomeChoice && qs.find(question => question.key === 'together');
        if (homeQuestion) setAction({kind: 'home_confirm', question: homeQuestion, index: qs.indexOf(homeQuestion), committed: false});
      }
      return;
    }
    const question = currentQuestion();
    if (!question) return;
    const kind = data.next !== undefined || data.liveContinue !== undefined || data.returnResults !== undefined ? 'continue' : 'choice';
    setAction({kind, question, index: step, committed: false});
  }

  function install() {
    if (installed) return true;
    if (typeof qs === 'undefined' || typeof step === 'undefined' || typeof answers === 'undefined' ||
        typeof app === 'undefined' || typeof render !== 'function' || typeof pick !== 'function') return false;
    const previousRender = render;
    render = function () {
      rendering += 1;
      let result;
      try { result = previousRender.apply(this, arguments); }
      catch (failure) { runtimeError(failure, 'runtime', 'runtime_error'); throw failure; }
      finally { rendering -= 1; }
      if (!rendering) {
        try { acceptContinue(); observe(); } catch (_) { /* Instrumentation never changes render semantics. */ }
      }
      return result;
    };
    document.addEventListener('click', capture, true);
    document.addEventListener('change', capture, true);
    installed = true;
    return true;
  }

  window.PawdayTelemetry = Object.freeze({
    appTelemetryVersion: 1,
    emit, error,
    ready: function () {
      if (ready) return true;
      let hooksReady = false;
      try { hooksReady = install(); } catch (_) { /* A failed core script can leave lexical bindings uninitialised. */ }
      if (!hooksReady) { error('bootstrap', 'missing_dependency'); return false; }
      ready = true;
      let elapsed = Date.now() - bootTime;
      try {
        const clock = embedded ? window.frameElement?.pawdayElapsed : window.PawdayStartup?.elapsed;
        if (typeof clock === 'function') elapsed = clock();
      } catch (_) { /* Optional diagnostic clock. */ }
      emit('quiz_ready', {question_count: qs.length, load_ms: Math.min(3600000, Math.max(0, Math.round(elapsed)))});
      try { observe(); } catch (_) { /* Readiness must not depend on analytics delivery. */ }
      return true;
    }
  });
  try { configureStandalone(); } catch (_) { enabled = false; }
  if (!embedded) {
    window.addEventListener('error', event => {
      // Resource diagnostics belong to startup.js. Do not read error text/URLs.
      if (event.target && event.target !== window) return;
      runtimeError(event.error, 'runtime', 'runtime_error');
    });
    window.addEventListener('unhandledrejection', event => runtimeError(event.reason, 'promise', 'unhandled_rejection'));
  }
  // Async loading must not block UI startup or miss readiness if it arrives late.
  // Startup flushes load_start and its bounded early-error queue in that order.
  try { window.PawdayStartup?.trackerReady?.(); } catch (_) { /* Optional startup diagnostics. */ }
  try {
    if (window.PawdayStartup?.isReady?.() || window.PawdayAppReady === true) window.PawdayTelemetry.ready();
  } catch (_) { /* The normal finalisation call can still install the hooks. */ }
})();
