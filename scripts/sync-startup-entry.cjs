/* Inline the tiny recovery bootstrap: a stalled request must not hide the status UI. */
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'pwa/startup.js'), 'utf8').trimEnd();
const block = '<script data-pawday-bootstrap>\n' + source + '\n</script>';
for (const entry of ['index.html', 'en/index.html', 'ru/index.html', 'zh/index.html']) {
  const filename = path.join(root, entry);
  let html = fs.readFileSync(filename, 'utf8');
  html = html.replace(/<script data-pawday-bootstrap>[\s\S]*?<\/script>\n?/, '')
    .replace(/<script src="pwa\/startup\.js[^\"]*">\s*<\/script>\n?/, '')
    .replace(/<script (?!async )src="pwa\/telemetry\.js/, '<script async src="pwa/telemetry.js')
    .replace(/(<meta name="viewport"[^>]*>\n)/, '$1' + block + '\n');
  fs.writeFileSync(filename, html);
}
