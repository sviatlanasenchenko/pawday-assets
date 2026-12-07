/* Build a copy/paste T123 block from an immutable, already saved Git commit. */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {execFileSync} = require('node:child_process');
const root = path.resolve(__dirname, '..');
const commit = process.argv[2];
if (!/^[a-f0-9]{40}$/.test(commit || '')) throw Error('Usage: node scripts/build-tilda-snippet.cjs <40-character commit SHA>');
const source = execFileSync('git', ['show', commit + ':tilda/pawday-t123-loader.js'], {cwd: root});
const integrity = 'sha384-' + crypto.createHash('sha384').update(source).digest('base64');
const url = 'https://cdn.jsdelivr.net/gh/sviatlanasenchenko/pawday-assets@' + commit + '/tilda/pawday-t123-loader.js';
const html = `<!-- Pawday startup release. Replace the old T123 loader block in full. -->
<style>#pawday-app-banner:not([data-pawday-result-visible="true"]){display:none!important}</style>
<div id="pawday-t123-mount" data-assets-commit="${commit}">
  <p role="status" style="padding:24px;text-align:center;font:16px/1.5 Arial,sans-serif">Loading Pawday… / Загрузка Pawday… / 正在加载 Pawday…</p>
  <div data-pawday-source-error hidden style="padding:16px;text-align:center;font:16px/1.5 Arial,sans-serif">
    <p>Loading is taking longer than usual. / Загрузка занимает больше времени. / 加载时间比平时更长。</p>
    <button type="button" onclick="location.reload()" style="min-height:44px">Try again / Повторить / 重试</button>
    <a href="https://sviatlanasenchenko.github.io/pawday-assets/" target="_blank" rel="noopener">Open Pawday / Открыть приложение / 打开 Pawday</a>
  </div>
  <noscript>Please enable JavaScript. / Включите JavaScript. / 请启用 JavaScript。</noscript>
</div>
<script>
(function () {
  var mount = document.getElementById('pawday-t123-mount');
  function showRecovery() {
    if (!mount || mount.dataset.pawdayLoaderMounted) return;
    var panel = mount.querySelector('[data-pawday-source-error]');
    if (panel) panel.hidden = false;
  }
  var timeout = setTimeout(showRecovery, 10000);
  var script = document.createElement('script');
  script.async = true;
  script.src = '${url}';
  script.integrity = '${integrity}';
  script.crossOrigin = 'anonymous';
  script.onerror = function () { clearTimeout(timeout); showRecovery(); };
  script.onload = function () { clearTimeout(timeout); showRecovery(); };
  document.head.appendChild(script);
})();
</script>
`;
const destination = path.join(root, 'tilda/release-snippet.html');
fs.writeFileSync(destination, html);
process.stdout.write(JSON.stringify({file: destination, commit, url, integrity}) + '\n');
