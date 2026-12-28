/**
 * Starts Chrome with the extension and gives each suite a few helpers.
 * Talks to Chrome over the DevTools protocol directly, so there is nothing to install.
 */
'use strict';

const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const EXTENSION_PATH = path.resolve(process.env.DIMMER_PATH || path.join(__dirname, '..', '..'));
const PAGES_DIR = path.join(__dirname, 'pages');
const POLL_TIMEOUT_MS = 6000;

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium'
  ];
  const found = candidates.find(file => file && fs.existsSync(file));
  if (!found) throw new Error('Chrome not found. Set CHROME_PATH to its executable.');
  return found;
}

/** Repeat until the condition holds; returns the last value either way */
async function poll(read, condition, timeout = POLL_TIMEOUT_MS) {
  const end = Date.now() + timeout;
  let value = await read();
  while (!condition(value) && Date.now() < end) {
    await sleep(100);
    value = await read();
  }
  return value;
}

/** Serves pages/<name>.html at /<name>, on every *.test host */
function startServer() {
  const server = http.createServer((request, response) => {
    const file = path.join(PAGES_DIR, `${path.basename(request.url)}.html`);
    const exists = fs.existsSync(file);
    response.writeHead(exists ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' });
    response.end(exists ? fs.readFileSync(file) : '');
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

function startChrome(profile) {
  const chrome = spawn(findChrome(), [
    '--headless=new', '--no-first-run', '--remote-debugging-pipe',
    '--enable-unsafe-extension-debugging', `--user-data-dir=${profile}`,
    '--host-resolver-rules=MAP *.test 127.0.0.1', '--window-size=900,600', 'about:blank'
  ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });

  const pending = new Map();
  const exceptions = [];
  let nextId = 0;
  let buffer = '';

  chrome.stdio[4].on('data', (data) => {
    buffer += data;
    let end;
    while ((end = buffer.indexOf('\0')) >= 0) {
      const message = JSON.parse(buffer.slice(0, end));
      buffer = buffer.slice(end + 1);
      if (message.id) {
        const { resolve, reject } = pending.get(message.id);
        pending.delete(message.id);
        if (message.error) reject(new Error(message.error.message));
        else resolve(message.result);
      } else if (message.method === 'Runtime.exceptionThrown') {
        const details = message.params.exceptionDetails;
        exceptions.push((details.exception && details.exception.description) || details.text);
      }
    }
  });
  chrome.stdio[3].on('error', () => {}); // the pipe closes with the browser
  const exited = new Promise(resolve => chrome.on('exit', resolve));
  exited.then(() => pending.forEach(({ reject }) => reject(new Error('Chrome closed'))));

  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    pending.set(++nextId, { resolve, reject });
    chrome.stdio[3].write(JSON.stringify({ id: nextId, method, params, sessionId }) + '\0');
  });
  return { chrome, send, exceptions, exited };
}

/** A tab, frame or service worker that code can be run in */
class Target {
  static async attach(send, targetId) {
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    await send('Runtime.enable', {}, sessionId);
    return new Target(send, sessionId);
  }

  constructor(send, sessionId) {
    this.send = (method, params) => send(method, params, sessionId);
  }

  async eval(expression) {
    const result = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) {
      const { exception, text } = result.exceptionDetails;
      throw new Error(`${expression}\n${(exception && exception.description) || text}`);
    }
    return result.result.value;
  }

  /** Load a URL and give the page time to settle */
  async goto(url, settle = 700) {
    await this.send('Page.navigate', { url });
    await sleep(settle);
  }

  show() { return this.send('Page.bringToFront'); }
  emulateMedia(media) { return this.send('Emulation.setEmulatedMedia', { media }); }
  classes() { return this.eval('document.documentElement.className'); }
  filter() { return this.eval('getComputedStyle(document.documentElement).filter'); }
  style(selector, property) {
    return this.eval(`getComputedStyle(document.querySelector(${JSON.stringify(selector)}))[${JSON.stringify(property)}]`);
  }
}

async function createContext(send, port, results) {
  const { id } = await send('Extensions.loadUnpacked', { path: EXTENSION_PATH });
  const extensionUrl = `chrome-extension://${id}/`;

  const listTargets = async (type, urlPart) =>
    (await send('Target.getTargets')).targetInfos.filter(t => t.type === type && t.url.includes(urlPart));
  const attachWhenReady = async (type, urlPart) => {
    const found = await poll(() => listTargets(type, urlPart), list => list.length > 0, 15000);
    if (!found.length) throw new Error(`No ${type} for ${urlPart}`);
    return Target.attach(send, found[0].targetId);
  };
  const open = async (url) => Target.attach(send, (await send('Target.createTarget', { url })).targetId);

  const worker = await attachWhenReady('service_worker', extensionUrl);
  const options = await open(`${extensionUrl}options/options.html`);
  const ready = "document.readyState === 'complete' && typeof DimmerCommon === 'object'";
  await poll(() => options.eval(ready), Boolean, 15000);

  const context = {
    sleep,
    poll,
    worker,
    options,
    url: (page, host = 'a.test') => `http://${host}:${port}/${page}`,

    /** Record a result */
    check(name, passed, actual) {
      if (passed) results.passed++;
      else results.failures.push(`${name} (got ${JSON.stringify(actual)})`);
    },
    /** Record a result, allowing the page some time to get there */
    async eventually(name, read, condition, timeout) {
      const value = await poll(read, condition, timeout);
      context.check(name, condition(value), value);
    },

    /** Change stored settings, then wait so that "nothing happened" can be checked too */
    async set(settings) {
      await options.eval(`chrome.storage.local.set(${JSON.stringify(settings)})`);
      await sleep(500);
    },
    get: () => options.eval('chrome.storage.local.get()'),
    async reset() {
      await options.eval('chrome.storage.local.set({ ...DimmerCommon.DEFAULT_CONFIG })');
      await sleep(400);
    },

    /** Open a test page in a visible tab */
    async openPage(page) {
      const tab = await open('about:blank');
      await tab.show();
      await tab.goto(context.url(page), 1200);
      return tab;
    },
    /** Open the popup as if the given site were the active tab */
    async openPopup(host) {
      const popup = await open('about:blank');
      await popup.send('Page.enable');
      await popup.send('Page.addScriptToEvaluateOnNewDocument', {
        source: `if (location.protocol === 'chrome-extension:') {
          chrome.tabs.query = (query, callback) => callback([{ id: 1, url: 'http://${host}/' }]);
        }`
      });
      await popup.goto(`${extensionUrl}popup/popup.html`);
      await poll(() => popup.eval("document.getElementById('siteDomain')?.textContent"), text => text === host);
      return popup;
    },
    frame: (host) => attachWhenReady('iframe', `${host}:`)
  };
  return context;
}

async function runSuite(name, suite) {
  const results = { passed: 0, failures: [] };
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'dimmer-test-'));
  const server = await startServer();
  let browser;
  try {
    browser = startChrome(profile);
    await suite(await createContext(browser.send, server.address().port, results));
    browser.exceptions.forEach(text => results.failures.push(`Uncaught error: ${text}`));
  } catch (error) {
    results.failures.push(`${name} stopped: ${error.stack}`);
  } finally {
    if (browser) {
      browser.send('Browser.close').catch(() => {});
      const closed = await Promise.race([browser.exited.then(() => true), sleep(5000)]);
      if (!closed) browser.chrome.kill();
    }
    server.closeAllConnections?.();
    server.close();
    try {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    } catch (error) {
      console.warn(`Could not remove ${profile}: ${error.message}`);
    }
  }
  return results;
}

module.exports = { runSuite };
