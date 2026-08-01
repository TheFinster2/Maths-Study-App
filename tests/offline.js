/* ============================================================================
   offline.js — serves the app from a SUBPATH, then cuts the network (§8.3).

   The subpath matters: http://127.0.0.1:8811/App/ is what GitHub Pages looks
   like, and an absolute start_url or scope silently breaks there while working
   perfectly from the root.

   Then it goes offline for real and verifies every screen still renders and
   that progress saved while offline survives a reload.

   Run: NODE_PATH=/opt/node22/lib/node_modules node tests/offline.js
   ========================================================================== */
'use strict';
const path = require('path');
const http = require('http');
const fs = require('fs');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const PORT = 8811;
const PREFIX = '/App/';                 // deliberately NOT the server root
let fails = 0, checks = 0;

function ok(cond, msg, detail) {
  checks++;
  if (cond) console.log('  ok    ' + msg);
  else { fails++; console.log('  FAIL  ' + msg + (detail ? '\n        ' + detail : '')); }
}
function head(t) { console.log('\n' + t); }

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' };
let served = 0;
function serve() {
  return new Promise(resolve => {
    const s = http.createServer((req, res) => {
      let url = decodeURIComponent(req.url.split('?')[0]);
      if (!url.startsWith(PREFIX)) { res.writeHead(404); res.end('outside the subpath'); return; }
      let rel = url.slice(PREFIX.length) || 'index.html';
      if (rel === '' || rel.endsWith('/')) rel += 'index.html';
      const file = path.join(ROOT, rel);
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404); res.end('not found'); return;
      }
      served++;
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
        'Service-Worker-Allowed': PREFIX
      });
      res.end(fs.readFileSync(file));
    });
    s.listen(PORT, '127.0.0.1', () => resolve(s));
  });
}

async function go(page, route) {
  await page.evaluate(r => { window.MQ.UI.go(r); window.MQ.UI.handleRoute(); }, route);
  await page.waitForTimeout(140);
}
async function killModal(page) {
  await page.evaluate(() => { if (window.MQ && window.MQ.UI && window.MQ.UI.modalOpen()) window.MQ.UI.closeModal(); });
}

(async () => {
  const server = await serve();
  const browser = await chromium.launch({
    executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome',
    args: ['--no-sandbox']
  });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });

  const base = `http://127.0.0.1:${PORT}${PREFIX}`;

  /* ============================================== load and register from a subpath */
  head('First load from a subpath (' + PREFIX + ')');
  await page.goto(base, { waitUntil: 'load' });
  await page.waitForFunction(() => window.MQ && window.MQ.UI, { timeout: 10000 });
  ok(true, 'the app boots from ' + base);
  await killModal(page);

  /* §9.3 — a first load must NOT reload itself. clients.claim() fires
     controllerchange even with no previous controller, and a naive handler
     reloads every first visit.

     Drop a marker on the window now. If the page reloads itself, the marker is
     gone — that survives the reload where counting navigation entries does not,
     because a reloaded document gets a fresh performance timeline and still
     reports exactly one entry. break.js caught that: deleting the hadController
     guard left the old check passing. */
  await page.evaluate(() => { window.__firstLoadMarker = Date.now(); });

  const reg = await page.evaluate(async () => {
    const r = await navigator.serviceWorker.getRegistration();
    return r ? { scope: r.scope, active: !!(r.active || r.installing || r.waiting) } : null;
  });
  ok(!!reg, 'a service worker registered');
  ok(reg && reg.scope.endsWith(PREFIX), 'its scope is the subpath, not the origin root (' + (reg && reg.scope) + ')');

  /* Wait for the precache to actually finish. */
  await page.waitForFunction(async () => {
    const r = await navigator.serviceWorker.getRegistration();
    return !!(r && r.active);
  }, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(2500);

  /* The SW has now claimed the page and the 900ms reload timer has had ample
     time to fire, so the marker is a real answer rather than a race. */
  const firstLoad = await page.evaluate(() => ({
    marker: !!window.__firstLoadMarker,
    navType: (performance.getEntriesByType('navigation')[0] || {}).type
  }));
  ok(firstLoad.marker && firstLoad.navType !== 'reload',
     'the first load does not reload itself once the worker claims it (§9.3)',
     'marker ' + (firstLoad.marker ? 'survived' : 'LOST') + ', navigation type "' + firstLoad.navType + '"');

  const cached = await page.evaluate(async () => {
    const names = await caches.keys();
    if (!names.length) return { names: [], count: 0 };
    const c = await caches.open(names[0]);
    const keys = await c.keys();
    return { names: names, count: keys.length, sample: keys.slice(0, 3).map(k => k.url) };
  });
  ok(cached.names.length > 0, 'a cache was created (' + cached.names.join(', ') + ')');
  ok(cached.count > 50, 'the precache holds the whole app (' + cached.count + ' entries)');

  /* Touch every screen once while ONLINE so nothing is missing from the cache
     for a reason unrelated to the service worker. */
  const SCREENS = ['/', '/play', '/study', '/progress', '/shop', '/reference', '/settings',
                   '/achievements', '/quests', '/daily', '/bosses', '/arcade', '/about',
                   '/reference/formulae', '/reference/annuity', '/reference/networks',
                   '/progress/MS-F1', '/game/drill'];
  for (const r of SCREENS) { await go(page, r); }

  /* Bank some progress that we will look for again after the offline reload. */
  await page.evaluate(() => {
    const State = window.MQ.State;
    State.data.name = 'OfflineTest';
    State.data.coins = 4242;
    State.recordAnswer('f1-001', true, 'MS-F1', 5000);
    State.flush();
  });

  /* ==================================================== CUT THE NETWORK */
  head('Offline');
  await context.setOffline(true);
  /* Also stop the server, so nothing can quietly answer a request. */
  await new Promise(r => server.close(r));
  ok(true, 'network offline and the origin server is stopped');

  const servedBefore = served;
  await page.reload({ waitUntil: 'load' });
  const booted = await page.waitForFunction(() => window.MQ && window.MQ.UI && window.MQ.Bank, { timeout: 15000 })
    .then(() => true).catch(() => false);
  ok(booted, 'the app boots with no network at all');
  await killModal(page);
  ok(served === servedBefore, 'nothing was fetched from the network (' + (served - servedBefore) + ' requests reached the server)');

  const offlineCounts = await page.evaluate(() => ({
    q: window.MQ.Bank.count(), cards: window.MQ.CARDS.length, gens: window.MQ.Calc.GENS.length
  }));
  ok(offlineCounts.q > 400, 'all ' + offlineCounts.q + ' questions are available offline');
  ok(offlineCounts.cards > 80, 'all ' + offlineCounts.cards + ' flashcards are available offline');
  ok(offlineCounts.gens > 40, 'all ' + offlineCounts.gens + ' generators are available offline');

  /* Every screen must render with no network. */
  let broken = [];
  for (const r of SCREENS) {
    await go(page, r);
    const okScreen = await page.evaluate(() => document.querySelector('#screen').children.length > 0);
    if (!okScreen) broken.push(r);
  }
  ok(broken.length === 0, 'every screen renders offline', broken.join(', '));

  /* Playable offline: a mode must deal a question and accept an answer. */
  await go(page, '/game/rapid');
  const dealt = await page.waitForSelector('.choice', { timeout: 6000 }).then(() => true).catch(() => false);
  ok(dealt, 'Rapid Fire deals a question offline');
  await page.waitForTimeout(1400);
  await page.evaluate(() => { const b = document.querySelector('.choice'); if (b) b.click(); });
  await page.waitForTimeout(300);
  const answeredOffline = await page.evaluate(() => window.MQ.State.data.stats.answered);
  ok(answeredOffline >= 2, 'answers are recorded offline (' + answeredOffline + ' total)');

  /* A canvas figure must still draw — nothing here needs the network, but a
     missing font or asset would show up as a throw. */
  await go(page, '/game/display');
  const drew = await page.evaluate(() => {
    const c = document.querySelector('canvas.fig');
    if (!c) return { state: 'no canvas' };
    /* Scan the WHOLE canvas: every figure has padding, so a corner sample is
       legitimately transparent and says nothing about whether it drew. */
    const ctx = c.getContext('2d');
    const data = ctx.getImageData(0, 0, c.width, c.height).data;
    let painted = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i] !== 0) painted++;
    return { state: painted > 200 ? 'drawn' : 'blank', painted: painted, px: c.width * c.height };
  });
  ok(drew.state === 'drawn', 'canvas figures draw offline (' +
     (drew.painted != null ? drew.painted + ' of ' + drew.px + ' pixels painted' : drew.state) + ')');

  /* ============================ progress saved offline survives a reload */
  head('Offline progress persists');
  const offlineProgress = await page.evaluate(() => {
    const State = window.MQ.State;
    State.data.coins = 7777;
    State.data.name = 'SavedWhileOffline';
    State.addXP(500);
    State.flush();
    return { coins: State.data.coins, xp: State.data.xp, name: State.data.name };
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.MQ && window.MQ.State, { timeout: 12000 });
  await killModal(page);
  const afterOffline = await page.evaluate(() => ({
    coins: window.MQ.State.data.coins, xp: window.MQ.State.data.xp,
    name: window.MQ.State.data.name, answered: window.MQ.State.data.stats.answered
  }));
  ok(afterOffline.name === 'SavedWhileOffline', 'a name saved offline survives an offline reload');
  ok(afterOffline.coins === offlineProgress.coins, 'Credits saved offline survive (' + afterOffline.coins + ')');
  ok(afterOffline.xp === offlineProgress.xp, 'XP saved offline survives (' + afterOffline.xp + ')');
  ok(afterOffline.answered >= 2, 'answer history saved offline survives (' + afterOffline.answered + ')');

  /* A deep link must work offline too — that is the navigate fallback. */
  head('Deep link offline');
  await page.goto(base + '#/reference/annuity', { waitUntil: 'load' }).catch(() => {});
  const deep = await page.waitForFunction(() => {
    const s = document.querySelector('#screen');
    return s && s.children.length > 0;
  }, { timeout: 12000 }).then(() => true).catch(() => false);
  ok(deep, 'a deep link into #/reference/annuity renders offline');
  const deepHasTable = await page.evaluate(() => !!document.querySelector('.tblwrap table'));
  ok(deepHasTable, 'the annuity tables render offline');

  ok(errors.length === 0, 'no console errors while offline', errors.slice(0, 8).join('\n        '));

  await browser.close();
  console.log('\n' + '─'.repeat(60));
  console.log(fails === 0 ? 'PASS — ' + checks + ' checks' : 'FAIL — ' + fails + ' of ' + checks + ' checks failed');
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error('\noffline.js crashed:', e); process.exit(1); });
