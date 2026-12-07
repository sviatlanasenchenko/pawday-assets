const fs = require('node:fs');
const path = require('node:path');
const {JSDOM, ResourceLoader, VirtualConsole} = require('jsdom');
const root = path.resolve(__dirname, '../..');

class LocalResources extends ResourceLoader {
  constructor(options) { super(); this.options = options; this.requests = []; }
  fetch(url) {
    this.requests.push(url);
    const parsed = new URL(url);
    let name = parsed.pathname.replace(/^\/pawday-assets\//, '')
      .replace(/^\/gh\/sviatlanasenchenko\/pawday-assets@[a-f0-9]{40}\//, '');
    if (name.startsWith('/')) name = name.slice(1);
    let promise;
    if (this.options.hang?.some(item => name === item)) promise = new Promise(() => {});
    else if (this.options.fail?.some(item => name === item)) promise = Promise.reject(Error('Simulated resource failure'));
    else if (parsed.hostname === 'fonts.googleapis.com' || parsed.hostname === 'www.googletagmanager.com') promise = Promise.resolve(Buffer.from(''));
    else if (fs.existsSync(path.join(root, name)) && !name.includes('..')) promise = Promise.resolve(fs.readFileSync(path.join(root, name)));
    else promise = Promise.reject(Error('Unexpected resource: ' + url));
    promise.abort = () => {};
    return promise;
  }
}

async function waitFor(check, message = 'app ready') {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    if (check()) return;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw Error('Timed out waiting for ' + message);
}

async function openApp(options = {}) {
  const resources = new LocalResources(options), errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', error => { if (error.type === 'unhandled exception') errors.push(error.detail || error); });
  const html = options.html || fs.readFileSync(path.join(root, options.entry || 'index.html'), 'utf8');
  const dom = new JSDOM(html, {
    url: options.url || 'https://sviatlanasenchenko.github.io/pawday-assets/',
    resources, runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole,
    beforeParse(window) {
      window.scrollTo = () => {};
      window.Element.prototype.scrollIntoView = () => {};
      window.matchMedia = query => ({matches: false, media: query, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}});
      window.ResizeObserver = class {observe() {} disconnect() {}};
      if (options.storage) for (const [key, value] of Object.entries(options.storage)) window.sessionStorage.setItem(key, value);
      options.beforeParse?.(window);
    }
  });
  if (options.wait !== false) await waitFor(() => dom.window.PawdayAppReady || dom.window.PawdayStartup?.failed(), 'startup');
  return {
    dom, window: dom.window, document: dom.window.document, resources, errors,
    value: code => dom.window.eval(code),
    json: code => JSON.parse(JSON.stringify(dom.window.eval(code))),
    click(selector) {
      const node = dom.window.document.querySelector(selector);
      if (!node) throw Error('Missing clickable element: ' + selector);
      node.click();
    },
    events() {return Array.from(dom.window.dataLayer || []).filter(item => item[0] === 'event').map(item => ({name: item[1], params: item[2]}));},
    storage() {return Object.fromEntries(Array.from({length: dom.window.sessionStorage.length}, (_, index) => {
      const key = dom.window.sessionStorage.key(index); return [key, dom.window.sessionStorage.getItem(key)];
    }));},
    close() {dom.window.close();}
  };
}

module.exports = {root, openApp, waitFor};
