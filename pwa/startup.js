/* Keep the initial state useful even when a critical script cannot load. */
(function () {
  'use strict';
  const startedAt = Date.now();
  let ready = false, failed = false, slow = false, startSent = false, readyAt = null;
  const pending = [];
  window.PawdayBooting = true;
  const words = {
    en: ['Loading Pawday…', 'Loading is taking longer than usual.', 'Pawday could not start. Please try again.', 'Try again', 'Start the quiz in this browser — no installation needed.'],
    ru: ['Загрузка Pawday…', 'Загрузка занимает больше времени, чем обычно.', 'Не удалось запустить Pawday. Попробуй ещё раз.', 'Повторить', 'Пройди тест в браузере — установка не нужна.'],
    zh: ['正在加载 Pawday…', '加载时间比平时更长。', 'Pawday 未能启动，请重试。', '重试', '直接在浏览器中完成问卷，无需安装。']
  };
  const language = document.documentElement.lang.slice(0, 2);
  const text = words[language] || words.en;

  function track(name, details) {
    if (window.PawdayTelemetry?.emit) window.PawdayTelemetry.emit(name, details);
    else if (pending.length < 32) pending.push([name, details]);
  }
  function trackerReady() {
    if (startSent || !window.PawdayTelemetry?.emit) return;
    startSent = true;
    track('quiz_load_start', {stage: 'bootstrap'});
    while (pending.length) {
      const event = pending.shift();
      track(event[0], event[1]);
    }
  }
  function status() {
    const panel = document.getElementById('pawday-startup');
    if (!panel) return;
    panel.hidden = ready;
    const message = panel.querySelector('[data-startup-message]');
    if (message) message.textContent = failed ? text[2] : slow ? text[1] : text[0];
    const retry = panel.querySelector('[data-startup-retry]');
    if (retry) { retry.hidden = !failed && !slow; retry.textContent = text[3]; retry.onclick = () => location.reload(); }
    const note = panel.querySelector('[data-startup-note]');
    if (note) note.textContent = text[4];
  }
  function fail(code, stage = 'bootstrap') {
    track('quiz_error', {stage, error_code: code});
    if (ready || failed) return;
    failed = true;
    clearTimeout(timer);
    status();
  }
  const timer = setTimeout(() => {
    if (ready || failed) return;
    slow = true;
    track('quiz_error', {stage: 'timeout', error_code: 'startup_timeout'});
    status();
  }, 10000);
  window.addEventListener('error', event => {
    const target = event.target;
    if (target?.tagName === 'SCRIPT') {
      if (target.hasAttribute('data-pawday-optional')) {
        track('quiz_error', {stage: 'resource', error_code: /telemetry|googletagmanager/.test(target.src) ? 'telemetry_unavailable' : 'missing_dependency'});
      } else { fail('critical_script', 'resource'); }
    } else if (target?.tagName === 'LINK') {
      if (target.hasAttribute('data-pawday-optional')) track('quiz_error', {stage: 'resource', error_code: 'optional_stylesheet'});
      else if (target.rel === 'stylesheet') fail('critical_stylesheet', 'resource');
    } else if (!target?.tagName && !ready) {
      if (/pwa\/(telemetry|session|register)\.js|googletagmanager\.com/.test(event.filename || '')) {
        track('quiz_error', {stage: 'runtime', error_code: 'missing_dependency'});
      } else { fail('runtime_error', 'runtime'); }
    }
  }, true);
  window.addEventListener('unhandledrejection', () => { if (!ready) fail('unhandled_rejection', 'promise'); });
  document.addEventListener('DOMContentLoaded', () => { trackerReady(); status(); });
  window.PawdayStartup = {
    trackerReady,
    failed: () => failed,
    isReady: () => ready,
    fail,
    ready() {
      if (failed) return false;
      ready = true;
      readyAt = Date.now();
      clearTimeout(timer);
      status();
      return true;
    },
    elapsed: () => (readyAt || Date.now()) - startedAt
  };
})();
