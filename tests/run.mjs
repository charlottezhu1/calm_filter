// Runs every test for the extension:   node tests/run.mjs
//   1. the extension's files are all there and wired up (manifest, script order, syntax)
//   2. chart.js maths
//   3. the scorer agrees with the study data on a small sample (skipped if the data file is absent)
//   4. the extension in a headless Chrome, on fake X and Bluesky pages and the popup (tests/suite.js)
//
//   node tests/run.mjs --serve    just serve the browser tests, to open the printed link in any browser
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { buildFirefox } from '../tools/build-firefox.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXT = path.join(ROOT, 'chrome_extension');

let passed = 0, failed = 0, skipped = 0;
function report(group, name, ok, detail) {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  [${group}] ${name}${ok ? '' : '  -> ' + detail}`);
}
function check(group, name, fn) {
  try { fn(); report(group, name, true); } catch (e) { report(group, name, false, e.message); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }

// ---------------------------------------------------------------- 1. files and manifest
const manifest = JSON.parse(fs.readFileSync(path.join(EXT, 'manifest.json'), 'utf8'));

check('files', 'manifest is Manifest V3 with only the storage permission', () => {
  assert(manifest.manifest_version === 3, 'not MV3');
  assert(JSON.stringify(manifest.permissions) === '["storage"]', 'permissions: ' + JSON.stringify(manifest.permissions));
});
check('files', 'popup and icons exist', () => {
  assert(fs.existsSync(path.join(EXT, manifest.action.default_popup)), 'popup missing');
  assert(fs.existsSync(path.join(EXT, manifest.action.default_icon)), 'action icon missing');
  for (const f of Object.values(manifest.icons)) assert(fs.existsSync(path.join(EXT, f)), f + ' missing');
});
check('files', 'Chrome declares only the history service worker as its background', () => {
  assert(JSON.stringify(manifest.background) === '{"service_worker":"history-background.js"}', 'invalid Chrome background');
  for (const file of ['history.html', 'history-model.js', manifest.background.service_worker]) {
    assert(typeof file === 'string' && fs.existsSync(path.join(EXT, file)), file + ' missing');
  }
});
check('files', 'the Firefox build packages the history event scripts and preserves the add-on ID', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'calm-firefox-'));
  try {
    const firefox = JSON.parse(fs.readFileSync(buildFirefox(directory), 'utf8'));
    assert(firefox.manifest_version === 3, 'Firefox must use Manifest V3');
    assert(JSON.stringify(firefox.background) === '{"scripts":["history-model.js","history-background.js"]}', 'invalid Firefox background');
    assert(firefox.browser_specific_settings.gecko.id === 'calm-filter@charlottezhu1.github.io', 'changed Firefox add-on ID');
    const files = ['history.html', ...firefox.background.scripts, firefox.action.default_popup,
      ...firefox.content_scripts.flatMap(block => block.js.concat(block.css))];
    for (const file of files) assert(fs.existsSync(path.join(directory, file)), file + ' missing from Firefox build');
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

const SITES = [
  { name: 'X (x.com)', match: '*://*.x.com/*', siteFile: 'sites/x.js' },
  { name: 'X (twitter.com)', match: '*://*.twitter.com/*', siteFile: 'sites/x.js' },
  { name: 'Bluesky', match: '*://*.bsky.app/*', siteFile: 'sites/bluesky.js' },
  { name: 'Reddit', match: 'https://www.reddit.com/*', siteFile: 'sites/reddit.js' },
  { name: 'Reddit (bare domain)', match: 'https://reddit.com/*', siteFile: 'sites/reddit.js' },
  { name: 'Threads', match: 'https://www.threads.com/*', siteFile: 'sites/threads.js' },
  { name: 'Threads (bare domain)', match: 'https://threads.com/*', siteFile: 'sites/threads.js' },
  { name: 'Threads (.net)', match: 'https://www.threads.net/*', siteFile: 'sites/threads.js' },
  { name: 'Threads (.net bare domain)', match: 'https://threads.net/*', siteFile: 'sites/threads.js' }
];
for (const site of SITES) {
  check('files', `${site.name}: content scripts exist and load in the right order`, () => {
    const block = manifest.content_scripts.find((c) => c.matches.includes(site.match));
    assert(block, 'no content script matches ' + site.match);
    for (const f of block.js) assert(fs.existsSync(path.join(EXT, f)), f + ' missing');
    const at = (f) => block.js.indexOf(f);
    const expected = ['sentistrength_data.js', 'sentistrength.js', 'chart.js', site.siteFile, 'history-model.js', 'history-capture.js', 'content.js'];
    for (const f of expected) assert(at(f) !== -1, f + ' is not listed');
    const order = expected.map(at);
    assert(order.every((v, i) => i === 0 || v > order[i - 1]), 'wrong order: ' + block.js.join(', '));
    assert(JSON.stringify(manifest.host_permissions).includes(site.match), 'no host permission for ' + site.match);
  });
}
check('files', 'every extension script is valid JavaScript', () => {
  const files = ['content.js', 'chart.js', 'settings.js', 'sentistrength.js', 'sites/x.js', 'sites/bluesky.js',
    'sites/reddit.js', 'sites/threads.js', 'history-model.js', 'history-capture.js', 'history-background.js', 'history.js'];
  for (const f of files) new vm.Script(fs.readFileSync(path.join(EXT, f), 'utf8'), { filename: f });
});

check('history', 'canonical post IDs group revisions of X links and identify Bluesky accounts', () => {
  const ctx = vm.createContext({ URL });
  vm.runInContext(fs.readFileSync(path.join(EXT, 'history-model.js'), 'utf8'), ctx);
  const x = ctx.calmHistoryPost('https://twitter.com/SomeUser/status/123?s=20', 'x');
  assert(x.id === ctx.calmHistoryPost('/someuser/status/123', 'x').id, 'X status ID changes with link spelling');
  assert(x.account === 'someuser' && x.url === 'https://x.com/SomeUser/status/123', 'X account or canonical URL is wrong');
  const b = ctx.calmHistoryPost('/profile/alice.bsky.social/post/abcd1234', 'bluesky');
  assert(b.account === 'alice.bsky.social' && b.site === 'bluesky', 'Bluesky account is wrong');
  assert(!ctx.calmHistoryPost('https://example.com/a/status/123', 'x'), 'foreign links are accepted');
});
check('history', 'Reddit and Threads links keep stable IDs and account links', () => {
  const ctx = vm.createContext({ URL });
  vm.runInContext(fs.readFileSync(path.join(EXT, 'history-model.js'), 'utf8'), ctx);
  const reddit = ctx.calmHistoryPost('/r/science/comments/abc123/comment/def456/', 'reddit', 'SomeUser');
  const alternate = ctx.calmHistoryPost('https://reddit.com/r/science/comments/abc123/a-title/def456/?context=3', 'reddit');
  assert(reddit.id === alternate.id && reddit.account === 'someuser', 'Reddit comment identity changes with its URL');
  assert(ctx.calmHistoryProfile('reddit', reddit.handle) === 'https://www.reddit.com/user/SomeUser', 'wrong Reddit profile URL');
  const threads = ctx.calmHistoryPost('https://threads.net/@Some.Name/post/ABC-123?x=1', 'threads');
  assert(threads.account === 'some.name' && threads.url === 'https://www.threads.com/@Some.Name/post/ABC-123', 'wrong Threads alias or account');
  assert(!ctx.calmHistoryPost('https://threads.com.example.org/@Some.Name/post/ABC-123', 'threads'), 'foreign Threads links are accepted');
});
check('files', 'the popup page loads chart.js before settings.js', () => {
  const html = fs.readFileSync(path.join(EXT, 'settings.html'), 'utf8');
  const a = html.indexOf('chart.js'), b = html.indexOf('settings.js');
  assert(a !== -1 && b !== -1 && a < b, 'order wrong');
});

check('files', 'each site adapter declares a distinct storage key known to the popup', () => {
  const sites = vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(EXT, 'chart.js'), 'utf8'), sites);
  const keyOf = (file) => {
    const c = vm.createContext({ document: { documentElement: { hasAttribute: () => false } } });
    vm.runInContext(fs.readFileSync(path.join(EXT, file), 'utf8') + '\n;this.key = CalmFilterSite.key;', c);
    return c.key;
  };
  const keys = [...new Set(SITES.map(site => site.siteFile))].map(keyOf);
  assert(keys.every(Boolean) && new Set(keys).size === keys.length, 'keys must be set and distinct');
  const known = sites.CALM_SITES.map((s) => s.key);
  assert(keys.every(key => known.includes(key)), 'popup does not know every site');
});

// ---------------------------------------------------------------- 2. chart.js maths
{
  const ctx = vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(EXT, 'chart.js'), 'utf8'), ctx);
  const zero = { HAN: 0, LAN: 0, NEU: 0, LAP: 0, HAP: 0 };
  check('chart', 'percent is 0 when nothing is counted', () => assert(ctx.affectPercent(zero, 'HAN') === 0, 'not 0'));
  check('chart', 'percent rounds and matches the bar', () => {
    const c = { HAN: 1, LAN: 0, NEU: 1, LAP: 0, HAP: 1 };
    assert(ctx.affectPercent(c, 'HAN') === 33, 'got ' + ctx.affectPercent(c, 'HAN'));
  });
  check('chart', 'bars fill the whole width and use the same colors as their swatches', () => {
    const rects = [];
    const fake = { fillRect(x, y, width) { rects.push({ x, y, width, color: this.fillStyle }); }, fillText() {} };
    ctx.drawAffectBars(fake, 10, 0, 200, { HAN: 1, LAN: 1, NEU: 2, LAP: 0, HAP: 0 }, '#000');
    const bars = rects.filter((rect) => rect.y === 0);
    const swatches = rects.filter((rect) => rect.y > 0);
    assert(bars.length === 5 && swatches.length === 5, 'five bars and five swatches');
    assert(bars[0].x === 10, 'starts at x');
    assert(Math.abs(bars.reduce((sum, bar) => sum + bar.width, 0) - 200) < 1e-9, 'widths add up to 200');
    assert(swatches.every((swatch, index) => swatch.color === bars[index].color), 'swatches match the bars');
    assert(ctx.CALM_CATEGORIES.map((c) => c.key).join() === 'HAN,LAN,NEU,LAP,HAP', 'order');
  });
}

// ---------------------------------------------------------------- 3. scorer vs study data (small sample)
{
  const CSV = path.join(ROOT, 'analysis', 'tests', 'posts_sentis_text_anon.csv');
  if (!fs.existsSync(CSV)) {
    skipped++;
    console.log('SKIP  [scorer] study data file not found, sample check skipped');
  } else {
    const { createScorer } = require(path.join(EXT, 'sentistrength.js'));
    const scorer = createScorer(require(path.join(EXT, 'sentistrength_data.js')));
    const size = fs.statSync(CSV).size;
    const fd = fs.openSync(CSV, 'r');
    const CHUNK = 150000, CHUNKS = 12;
    let rows = 0, wrong = 0, firstWrong = '';
    for (let k = 0; k < CHUNKS; k++) {
      const buf = Buffer.alloc(CHUNK);
      const read = fs.readSync(fd, buf, 0, CHUNK, Math.floor((size - CHUNK) * k / (CHUNKS - 1)));
      const text = buf.toString('utf8', 0, read);
      const start = k === 0 ? text.indexOf('\nP') + 1 : text.search(/\nP\d_\d{7},/) + 1;   // first whole row
      for (const row of parseRows(text.slice(start))) {
        if (row.length !== 12 || row[2] === '2') continue;   // study 2's labels were made differently (see results.md there)
        rows++;
        const [, , , , han, lan, hap, lap, neu] = row;
        const s = scorer.score(row[11]);
        const expected = [han, lan, hap, lap, neu].join();
        const got = [s.negative <= -3, s.negative === -2, s.positive >= 3, s.positive === 2, s.positive === 1 && s.negative === -1]
          .map((b) => (b ? 1 : 0)).join();
        if (expected !== got) { wrong++; firstWrong = firstWrong || `${row[0]}: expected ${expected}, got ${got}`; }
      }
    }
    fs.closeSync(fd);
    check('scorer', `categories match the study labels on a sample of ${rows} posts (studies 1 and 3)`, () => {
      assert(rows >= 1000, 'only found ' + rows + ' rows');
      assert(wrong === 0, `${wrong} differ, first: ${firstWrong}`);
    });
  }
}
// rows of a CSV text; a last row that is cut off is dropped
function parseRows(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false; }
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (ch !== '\r') field += ch;
  }
  return rows;
}

// ---------------------------------------------------------------- 4. the extension in a browser
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  const file = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${server.address().port}/tests/harness.html`;

// Keep Chrome rendering real frames so native IntersectionObserver entries are delivered.
async function browserResults(chrome, profile) {
  const browser = spawn(chrome, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    `--user-data-dir=${profile}`, '--window-size=1000,720', '--remote-debugging-pipe'],
  { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  const pending = new Map();
  let id = 0;
  let buffer = '';
  browser.stdio[4].setEncoding('utf8');
  browser.stdio[4].on('data', chunk => {
    const messages = (buffer + chunk).split('\0');
    buffer = messages.pop();
    for (const message of messages) {
      const response = JSON.parse(message);
      const request = pending.get(response.id);
      if (!request) continue;
      pending.delete(response.id);
      if (response.error) request.reject(new Error(response.error.message));
      else request.resolve(response.result);
    }
  });
  function send(method, params = {}, sessionId) {
    const request = { id: ++id, method, params, sessionId };
    return new Promise((resolve, reject) => {
      pending.set(request.id, { resolve, reject });
      browser.stdio[3].write(JSON.stringify(request) + '\0', error => { if (error) reject(error); });
    });
  }
  const exited = new Promise(resolve => browser.once('close', resolve));
  let timer;
  const results = async () => {
    const { targetId } = await send('Target.createTarget', { url });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    for (;;) {
      const { result } = await send('Runtime.evaluate', { expression: "document.getElementById('out')?.textContent" }, sessionId);
      if (result.value) return JSON.parse(result.value);
      await delay(100);
    }
  };
  try {
    return await Promise.race([
      results(),
      exited.then(() => { throw new Error('Chrome exited before the suite finished'); }),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('browser tests timed out')), 60000); })
    ]);
  } finally {
    clearTimeout(timer);
    browser.kill();
    await exited;
  }
}

if (process.argv.includes('--serve')) {
  console.log(`\nOpen this in any browser to run the page tests:\n  ${url}\n(Ctrl+C to stop)`);
} else {
  const chrome = [
    process.env.CHROME,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'
  ].find((p) => p && fs.existsSync(p));

  if (!chrome) {
    skipped++;
    console.log(`SKIP  [browser] Chrome not found. Run "node tests/run.mjs --serve" and open the link, or set CHROME=<path>`);
  } else {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'calm-tests-'));
    try {
      for (const r of await browserResults(chrome, profile)) report(r.group, r.name, r.ok, r.error);
    } catch (error) {
      report('browser', 'tests finished and reported results', false, error.message);
    } finally {
      fs.rmSync(profile, { recursive: true, force: true });
    }
  }
  server.close();
}

if (!process.argv.includes('--serve')) {
  console.log(`\n${passed} passed, ${failed} failed${skipped ? `, ${skipped} skipped` : ''}`);
  process.exit(failed ? 1 : 0);
}
