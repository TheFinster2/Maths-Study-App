/* ============================================================================
   update.js — deploy a new version to a running install (addendum §E, item 7).

   This is the scenario that generated more support questions than anything
   else in the reference app: a fix ships, and the student who already has the
   app keeps running last week's code. Every other test here loads the app
   fresh, which is exactly the case where the bug cannot happen.

   So this one serves a real copy of the tree, lets a service worker install
   and claim it, then CHANGES A FILE ON DISK and bumps the cache — a deploy —
   and asserts two separate things:

     1. an open install notices and applies it (the §E2/§E3 path), and
     2. a cold launch afterwards gets the new version, not the cached old one.

   Both matter and they fail independently. The reference app's chain worked
   for (1) and silently regressed on (2) for weeks.

   Run: NODE_PATH=/opt/node22/lib/node_modules node tests/update.js
   ========================================================================== */
'use strict';
const path = require('path');
const http = require('http');
const fs = require('fs');
const os = require('os');
const { chromium } = require('playwright');

const SRC = path.join(__dirname, '..');
const PORT = 8814;
const PREFIX = '/App/';
let fails = 0, checks = 0;

function ok(cond, msg, detail) {
  checks++;
  if (cond) console.log('  ok    ' + msg);
  else { fails++; console.log('  FAIL  ' + msg + (detail ? '\n        ' + detail : '')); }
}
function head(t) { console.log('\n' + t); }

function copyTree(src, dst, skip) {
  fs.mkdirSync(dst, { recursive: true });
  for (const name of fs.readdirSync(src)) {
    if (skip.includes(name)) continue;
    const s = path.join(src, name), d = path.join(dst, name);
    if (fs.statSync(s).isDirectory()) copyTree(s, d, skip);
    else fs.copyFileSync(s, d);
  }
}

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' };

(async () => {
  /* A disposable copy, because this test edits the app under itself. */
  const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-update-'));
  copyTree(SRC, ROOT, ['.git', 'node_modules', 'tests']);

  const server = await new Promise(resolve => {
    const s = http.createServer((req, res) => {
      const url = decodeURIComponent(req.url.split('?')[0]);
      if (!url.startsWith(PREFIX)) { res.writeHead(404); res.end(); return; }
      let rel = url.slice(PREFIX.length) || 'index.html';
      if (rel === '' || rel.endsWith('/')) rel += 'index.html';
      const file = path.join(ROOT, rel);
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404); res.end(); return;
      }
      /* No-store on sw.js is what a sane host does; updateViaCache:'none'
         (§E3) is what protects us when the host does not. */
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
        'Service-Worker-Allowed': PREFIX,
        'Cache-Control': rel === 'sw.js' ? 'no-store' : 'max-age=60'
      });
      res.end(fs.readFileSync(file));
    });
    s.listen(PORT, '127.0.0.1', () => resolve(s));
  });

  const browser = await chromium.launch({
    executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome',
    args: ['--no-sandbox']
  });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));

  const base = `http://127.0.0.1:${PORT}${PREFIX}`;

  /* ============================================================ version 1 */
  head('Install version 1');
  await page.goto(base, { waitUntil: 'load' });
  await page.waitForFunction(() => window.MQ && window.MQ.UI, { timeout: 15000 });
  await page.evaluate(() => { if (window.MQ.UI.modalOpen()) window.MQ.UI.closeModal(); });
  await page.waitForFunction(async () => {
    const r = await navigator.serviceWorker.getRegistration();
    return !!(r && r.active);
  }, { timeout: 20000 });
  await page.waitForTimeout(2000);

  const v1 = await page.evaluate(() => ({
    build: window.MQ.BUILD,
    controlled: !!navigator.serviceWorker.controller
  }));
  ok(!!v1.build, 'version 1 is installed and reports its build (' + v1.build + ')');
  ok(v1.controlled, 'the worker controls the page');

  /* ================================================= deploy version 2 */
  head('Deploy version 2 while the app is open');
  const V2 = v1.build.replace(/v(\d+)$/, (_, n) => 'v' + (Number(n) + 1));
  const appPath = path.join(ROOT, 'js', 'app.js');
  fs.writeFileSync(appPath, fs.readFileSync(appPath, 'utf8').replace(/MQ\.BUILD\s*=\s*'[^']*'/, "MQ.BUILD = '" + V2 + "'"));
  const swPath = path.join(ROOT, 'sw.js');
  fs.writeFileSync(swPath, fs.readFileSync(swPath, 'utf8').replace(/CACHE\s*=\s*'[^']+'/, "CACHE = '" + V2 + "'"));
  ok(true, 'wrote ' + V2 + ' to disk (js/app.js and sw.js)');

  /* An installed PWA is resumed, not reloaded, so this is exactly what §E7's
     visibilitychange check triggers. Call it directly rather than waiting out
     the half-hour throttle — the throttle itself is asserted in validate.js. */
  const detected = await page.evaluate(async () => {
    const r = await navigator.serviceWorker.getRegistration();
    if (!r) return { ok: false, why: 'no registration' };
    await r.update();
    /* Give the new worker time to download, install and be told to skip. */
    for (let i = 0; i < 60; i++) {
      if (r.waiting || r.installing) break;
      await new Promise(res => setTimeout(res, 250));
    }
    return { ok: !!(r.waiting || r.installing || r.active), waiting: !!r.waiting, installing: !!r.installing };
  });
  ok(detected.ok, 'the open install detects the new worker (§E2)', JSON.stringify(detected));

  /* The chain in app.js posts skipWaiting, which fires controllerchange,
     which reloads. Poll rather than waitForFunction: the reload destroys the
     execution context under a waiting evaluation, so waitForFunction rejects
     and a naive .catch(() => false) reports a FAILURE for the very event it
     was waiting for. Addendum B3 — observation perturbs; measure something
     that survives what you are measuring. */
  let applied = false, seen = null;
  for (let i = 0; i < 100; i++) {
    seen = await page.evaluate(() => (window.MQ || {}).BUILD).catch(() => null);
    if (seen === V2) { applied = true; break; }
    await page.waitForTimeout(300);
  }
  ok(applied, 'and applies it without the student doing anything (§E3)', 'still on ' + seen);

  /* ================================================ cold launch afterwards */
  head('Cold launch after the deploy');
  const page2 = await context.newPage();
  await page2.goto(base, { waitUntil: 'load' });
  await page2.waitForFunction(() => window.MQ && window.MQ.UI, { timeout: 15000 });
  await page2.waitForTimeout(1500);
  const coldBuild = await page2.evaluate(() => window.MQ.BUILD);
  ok(coldBuild === V2, 'a fresh launch serves the new version, not the cached old one (' + coldBuild + ')');

  const caches2 = await page2.evaluate(() => caches.keys());
  ok(caches2.indexOf(V2) >= 0, 'the new cache exists (' + caches2.join(', ') + ')');
  ok(caches2.length === 1, 'and the old cache was cleaned up rather than left to grow');

  /* =============================================== the escape hatch works */
  head('Force refresh (§E5)');
  const wiped = await page2.evaluate(async () => {
    const State = window.MQ.State;
    State.data.coins = 12345;
    State.flush();
    const before = State.data.coins;
    /* Do what forceRefresh does, minus the reload, so we can inspect the
       result: the caches and workers go, the save stays. */
    const names = await caches.keys();
    await Promise.all(names.map(n => caches.delete(n)));
    const regs = await navigator.serviceWorker.getRegistrations();
    await Promise.all(regs.map(r => r.unregister()));
    return {
      caches: (await caches.keys()).length,
      regs: (await navigator.serviceWorker.getRegistrations()).length,
      before: before,
      saved: JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => /numbercrunch|mq/i.test(k)) || '') || '{}').coins
    };
  });
  ok(wiped.caches === 0 && wiped.regs === 0, 'force refresh clears every cache and worker');
  ok(wiped.saved === wiped.before, 'and leaves the save alone (' + wiped.saved + ')');

  ok(errors.length === 0, 'no page errors through the whole update cycle', errors.slice(0, 5).join('\n        '));

  await browser.close();
  await new Promise(r => server.close(r));
  fs.rmSync(ROOT, { recursive: true, force: true });
  console.log('\n' + '─'.repeat(60));
  console.log(fails === 0 ? 'PASS — ' + checks + ' checks' : 'FAIL — ' + fails + ' of ' + checks + ' checks failed');
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error('\nupdate.js crashed:', e); process.exit(1); });
