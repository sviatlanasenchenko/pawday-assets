/* The only initial render: all UI, matching and draft adapters are now installed. */
(function () {
  'use strict';
  if (window.PawdayStartup?.failed()) return;
  let failureCode = 'missing_dependency';
  try {
    window.PawdayBooting = false;
    if (typeof render !== 'function' || typeof qs === 'undefined' || !qs.length ||
        typeof breeds === 'undefined' || !breeds.length) throw Error('init');
    failureCode = 'runtime_error';
    render();
    failureCode = 'invalid_ui';
    const root = document.getElementById('app');
    if (!root || !root.querySelector('[data-playful-start], #question-title, .warm-results, .result-wrap, .shared-results')) throw Error('ui');
    window.PawdayStartup?.trackerReady();
    window.PawdayAppReady = true;
    if (window.PawdayStartup) window.PawdayStartup.ready();
    else {
      const panel = document.getElementById('pawday-startup');
      if (panel) panel.hidden = true;
    }
    try { window.PawdayTelemetry?.ready(); } catch (_) { /* Analytics is optional. */ }
  } catch (_) {
    window.PawdayStartup?.fail(failureCode);
  }
})();
