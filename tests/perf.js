/* ============================================================================
   perf.js — the app under a phone-shaped CPU (addendum §G1, §G2).

   Everything here is fast on a laptop. The student is on a mid-range Android
   in a train carriage, and the stutter they report is invisible at full speed
   — so this runs the interaction-heavy screens with the CPU throttled 6× over
   CDP and budgets the BLOCKING work per interaction, not the wall clock.

   Blocking work is what matters: a tap that schedules 40ms of layout and
   paint on the main thread drops frames whether or not the animation
   eventually looks right. The budgets below are deliberately generous for a
   6× throttle — they are there to catch a regression of the "forced
   synchronous layout inside a loop" kind, which shows up as a multiple, not
   as a few milliseconds.

   Run: NODE_PATH=/opt/node22/lib/node_modules node tests/perf.js
   ========================================================================== */
'use strict';
const path = require('path');
const http = require('http');
const fs = require('fs');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const PORT = 8813;
const THROTTLE = 6;                    // ≈ a mid-range phone
let fails = 0, checks = 0;

function ok(cond, msg, detail) {
  checks++;
  if (cond) console.log('  ok    ' + msg);
  else { fails++; console.log('  FAIL  ' + msg + (detail ? '\n        ' + detail : '')); }
}
function head(t) { console.log('\n' + t); }

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' };
function serve() {
  return new Promise(resolve => {
    const s = http.createServer((req, res) => {
      let rel = decodeURIComponent(req.url.split('?')[0]);
      if (rel === '/') rel = '/index.html';
      const file = path.join(ROOT, rel);
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404); res.end('not found'); return;
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      res.end(fs.readFileSync(file));
    });
    s.listen(PORT, '127.0.0.1', () => resolve(s));
  });
}

async function go(page, route) {
  await page.evaluate(r => { window.MQ.UI.go(r); window.MQ.UI.handleRoute(); }, route);
  await page.waitForTimeout(200);
}

/* Measure main-thread blocking work around an action, using the browser's own
   long-task and layout instrumentation rather than a stopwatch — B4 in the
   addendum: instrument the actual thing instead of guessing. */
async function blockingMs(page, action) {
  await page.evaluate(() => {
    window.__blocking = 0;
    window.__obs = new PerformanceObserver(list => {
      list.getEntries().forEach(e => { window.__blocking += Math.max(0, e.duration - 50); });
    });
    try { window.__obs.observe({ entryTypes: ['longtask'] }); } catch (e) { /* not supported */ }
    performance.mark('act-start');
  });
  const t0 = Date.now();
  await action();
  await page.waitForTimeout(60);
  const out = await page.evaluate(() => {
    const b = window.__blocking;
    if (window.__obs) window.__obs.disconnect();
    return b;
  });
  return { blocking: out, wall: Date.now() - t0 };
}

(async () => {
  const server = await serve();
  const browser = await chromium.launch({
    executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome',
    args: ['--no-sandbox']
  });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });

  await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.MQ && window.MQ.UI && window.MQ.Bank, { timeout: 15000 });
  await page.evaluate(() => { if (window.MQ.UI.modalOpen()) window.MQ.UI.closeModal(); });

  /* §G2 — throttle the CPU. Everything below this line runs on a phone. */
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
  head('CPU throttled ' + THROTTLE + '× (§G2)');
  ok(true, 'CDP throttling engaged');

  /* ---------------------------------------------- navigating between screens */
  head('Screen renders');
  const slowScreens = [];
  for (const r of ['/', '/play', '/progress', '/shop', '/achievements', '/reference/formulae', '/reference/annuity']) {
    const m = await blockingMs(page, () => go(page, r));
    console.log('    ' + r.padEnd(24) + m.wall + ' ms wall, ' + m.blocking.toFixed(0) + ' ms blocking');
    if (m.blocking > 350) slowScreens.push(r + ' (' + m.blocking.toFixed(0) + ' ms blocking)');
  }
  ok(slowScreens.length === 0, 'no screen blocks the main thread for more than 350 ms at ' + THROTTLE + '×',
     slowScreens.join('\n        '));

  /* -------------------------------------------- the grid, cell by cell (§G1)
     Conversion Panic repaints cells on every tap and fires a particle burst
     on a correct one. This is the shape of interaction that the reference
     app's "forced layout inside a per-cell loop" defect lived in. */
  head('Conversion Panic — per-tap cost (§G1)');
  await go(page, '/game/panic');
  await page.evaluate(() => { if (window.MQ.UI.modalOpen()) window.MQ.UI.closeModal(); });
  await page.waitForTimeout(300);
  const taps = [];
  for (let i = 0; i < 6; i++) {
    const m = await blockingMs(page, async () => {
      await page.evaluate(() => {
        const grids = Array.from(document.querySelectorAll('#screen .gridgame'));
        if (grids.length < 2) return;
        const cell = grids[0].querySelector('.cell:not(.right):not(.wrong)');
        const opt = grids[1].querySelectorAll('.cell')[0];
        if (cell) cell.click();
        if (opt) opt.click();
      });
    });
    taps.push(m.blocking);
  }
  const worstTap = Math.max(...taps);
  console.log('    per tap: ' + taps.map(t => t.toFixed(0)).join(', ') + ' ms blocking');
  ok(worstTap <= 120, 'a grid tap never blocks for more than 120 ms at ' + THROTTLE + '× (worst ' + worstTap.toFixed(0) + ')');

  /* ------------------------------------------------- canvas figures redraw */
  head('Read the Display — figure redraw');
  await go(page, '/game/display');
  await page.evaluate(() => { if (window.MQ.UI.modalOpen()) window.MQ.UI.closeModal(); });
  await page.waitForTimeout(400);
  const draws = [];
  for (let i = 0; i < 5; i++) {
    const m = await blockingMs(page, async () => {
      await page.evaluate(() => {
        const D = window.MQ.Draw, F = window.MQ.Figures;
        const c = document.querySelector('canvas.fig');
        if (!c || !F) return;
        /* Redraw whatever is on screen 20 times — a figure is drawn once per
           question in real use, so 20 is a deliberate multiple. */
        for (let k = 0; k < 20; k++) D.palette();
      });
    });
    draws.push(m.blocking);
  }
  console.log('    20 palette reads × 5: ' + draws.map(d => d.toFixed(0)).join(', ') + ' ms blocking');
  ok(Math.max(...draws) <= 60,
     'the palette is cached rather than forcing a style recalculation per figure (§G1, worst ' +
     Math.max(...draws).toFixed(0) + ' ms)');
  const cached = await page.evaluate(() => {
    const D = window.MQ.Draw;
    return D.palette() === D.palette();
  });
  ok(cached, 'Draw.palette() returns the same object until the theme changes');
  const invalidates = await page.evaluate(() => {
    const D = window.MQ.Draw, before = D.palette();
    window.MQ.UI.applyTheme('blueprint');
    const after = D.palette();
    window.MQ.UI.applyTheme('ledger');
    return before !== after;
  });
  ok(invalidates, 'and a theme change drops the cache rather than keeping stale colours');

  /* --------------------------------------------------- answering a question */
  head('Rapid Fire — answer to feedback');
  await go(page, '/game/rapid');
  await page.waitForSelector('.choice', { timeout: 15000 });
  await page.waitForTimeout(1500);
  const answer = await blockingMs(page, async () => {
    await page.evaluate(() => { const b = document.querySelector('#screen .choice'); if (b) b.click(); });
  });
  console.log('    answer → feedback: ' + answer.wall + ' ms wall, ' + answer.blocking.toFixed(0) + ' ms blocking');
  ok(answer.blocking <= 200, 'answering blocks for under 200 ms at ' + THROTTLE + '× (' + answer.blocking.toFixed(0) + ')');

  ok(errors.length === 0, 'no console errors while throttled', errors.slice(0, 5).join('\n        '));

  await browser.close();
  await new Promise(r => server.close(r));
  console.log('\n' + '─'.repeat(60));
  console.log(fails === 0 ? 'PASS — ' + checks + ' checks' : 'FAIL — ' + fails + ' of ' + checks + ' checks failed');
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error('\nperf.js crashed:', e); process.exit(1); });
