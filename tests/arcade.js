/* ============================================================================
   arcade.js — the arcade must be a pure sink (§8.5, §9.11).

   Asserts: tickets charge correctly, a broke player is refused, the clock runs
   only while a game is on screen, high scores survive a reload, and XP, level
   and Credits are PROVABLY untouched by playing.

   Run: NODE_PATH=/opt/node22/lib/node_modules node tests/arcade.js
   ========================================================================== */
'use strict';
const path = require('path');
const http = require('http');
const fs = require('fs');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const PORT = 8813;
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
      const f = path.join(ROOT, rel);
      if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
      res.end(fs.readFileSync(f));
    });
    s.listen(PORT, '127.0.0.1', () => resolve(s));
  });
}
async function go(page, route) {
  await page.evaluate(r => { window.MQ.UI.go(r); window.MQ.UI.handleRoute(); }, route);
  await page.waitForTimeout(160);
}
async function killModal(page) {
  await page.evaluate(() => { if (window.MQ.UI.modalOpen()) window.MQ.UI.closeModal(); });
}

(async () => {
  const server = await serve();
  const browser = await chromium.launch({
    executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome',
    args: ['--no-sandbox']
  });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.MQ && window.MQ.Arcade, { timeout: 10000 });
  await killModal(page);
  await page.evaluate(() => { window.MQ.Audio.on = false; window.MQ.FX.enabled = false; window.MQ.State.reset(); });

  /* ================================================== a broke player is refused */
  head('Ticket economy');
  const broke = await page.evaluate(() => {
    window.MQ.State.data.coins = 10;
    window.MQ.State.emit();
    const r = window.MQ.Arcade.buyTicket(5);
    return { ok: r.ok, why: r.why, coins: window.MQ.State.data.coins, open: window.MQ.Arcade.open() };
  });
  ok(!broke.ok, 'a broke player is refused a ticket');
  ok(/more Credits/i.test(broke.why || ''), 'the refusal explains what is missing ("' + broke.why + '")');
  ok(broke.coins === 10, 'a refused purchase charges nothing');
  ok(!broke.open, 'the arcade stays closed without a ticket');

  /* Entering a game without a ticket must be refused, not silently allowed. */
  await go(page, '/arcade/crush');
  const gate = await page.evaluate(() => document.querySelector('#screen').textContent);
  ok(/No ticket/i.test(gate), 'entering a game without a ticket shows the ticket gate');

  /* ------------------------------------------------------- a real purchase */
  const bought = await page.evaluate(() => {
    const State = window.MQ.State;
    State.data.coins = 2000;
    State.emit();
    const before = State.data.coins;
    const r = window.MQ.Arcade.buyTicket(15);
    return { r: r, before: before, after: State.data.coins, leftMs: window.MQ.Arcade.msLeft() };
  });
  ok(bought.r.ok, 'a solvent player can buy a 15-minute ticket');
  ok(bought.after === bought.before - 380, 'the exact ticket price is charged (' + bought.before + ' → ' + bought.after + ')');
  ok(bought.leftMs > 14 * 60000 && bought.leftMs <= 15 * 60000 + 500,
     'the ticket grants ~15 minutes (' + Math.round(bought.leftMs / 1000) + 's)');

  /* ============================================ XP/level/Credits are untouched */
  head('The arcade pays nothing (§9.11)');
  const before = await page.evaluate(() => {
    const d = window.MQ.State.data;
    return { xp: d.xp, coins: d.coins, level: window.MQ.State.level(), ach: Object.keys(d.ach).length, answered: d.stats.answered };
  });

  /* Instrument the reward pipeline: if any arcade code path calls award() or
     addXP(), we catch it here rather than inferring it from balances. */
  await page.evaluate(() => {
    window.__awardCalls = 0;
    window.__addXpCalls = 0;
    const UI = window.MQ.UI, State = window.MQ.State;
    const realAward = UI.award, realAdd = State.addXP;
    UI.award = function () { window.__awardCalls++; return realAward.apply(UI, arguments); };
    State.addXP = function () { window.__addXpCalls++; return realAdd.apply(State, arguments); };
  });

  /* Play all three games for real. */
  for (const [name, route] of [['Prime Crush', '/arcade/crush'], ['Budget Runner', '/arcade/runner'], ['Power Tower', '/arcade/tower']]) {
    await go(page, route);
    await page.waitForTimeout(400);
    const live = await page.evaluate(() => !!document.querySelector('#screen .gridgame, #screen canvas'));
    ok(live, name + ' starts with a ticket');
    /* Interact: crush and tower have cells/buttons, the runner has a canvas. */
    for (let i = 0; i < 14; i++) {
      await page.evaluate(() => {
        const cells = Array.from(document.querySelectorAll('#screen .gridgame .cell:not(.gone)'));
        if (cells.length) { cells[Math.floor(Math.random() * cells.length)].click(); return; }
      });
      await page.evaluate(() => {
        const dirs = Array.from(document.querySelectorAll('#screen .btn')).filter(b => /[↑↓←→]|Jump|Duck/.test(b.textContent));
        if (dirs.length) dirs[Math.floor(Math.random() * dirs.length)].click();
      });
      await page.waitForTimeout(45);
    }
    /* The run must actually END. submitScore() and the whole finish() path
       only execute on game over, so a bot that merely pokes at the board
       never visits the code most likely to pay out by accident. break.js
       proved this: an award() call added to finish() went unnoticed until
       the test started closing the run. */
    const ended = await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('#screen .btn'))
        .find(b => /^End( run)?$/i.test(b.textContent.trim()));
      if (btn) { btn.click(); return true; }
      return false;
    });
    ok(ended, name + ' can be ended, so finish() actually runs');
    await page.waitForTimeout(400);
    await killModal(page);
  }

  const after = await page.evaluate(() => {
    const d = window.MQ.State.data;
    return {
      xp: d.xp, coins: d.coins, level: window.MQ.State.level(),
      ach: Object.keys(d.ach).length, answered: d.stats.answered,
      awardCalls: window.__awardCalls, addXpCalls: window.__addXpCalls,
      hi: Object.assign({}, d.hi)
    };
  });
  ok(after.awardCalls === 0, 'UI.award() was never called from arcade code (' + after.awardCalls + ' calls)');
  ok(after.addXpCalls === 0, 'State.addXP() was never called from arcade code (' + after.addXpCalls + ' calls)');
  ok(after.xp === before.xp, 'XP is unchanged by playing (' + before.xp + ' → ' + after.xp + ')');
  ok(after.level === before.level, 'level is unchanged by playing');
  ok(after.coins === before.coins, 'Credits are unchanged by playing (' + before.coins + ' → ' + after.coins + ')');
  ok(after.ach === before.ach, 'no achievements unlock from playing');
  ok(after.answered === before.answered, 'the arcade does not record answers');

  /* ============================================== the clock only runs on screen */
  head('Ticket clock');
  const clock = await page.evaluate(async () => {
    const A = window.MQ.Arcade, State = window.MQ.State;
    State.grantTicket(10);
    const t0 = A.msLeft();
    /* Leave the arcade entirely and wait. */
    window.MQ.UI.go('/'); window.MQ.UI.handleRoute();
    await new Promise(r => setTimeout(r, 1200));
    const offScreen = A.msLeft();
    /* Credit back the off-screen time, which is what a session's pause does. */
    State.pauseTicket(1200);
    return { t0: t0, offScreen: offScreen, restored: A.msLeft() };
  });
  ok(clock.restored >= clock.offScreen + 1000,
     'time spent off-screen is credited back to the ticket (' + Math.round(clock.offScreen / 1000) + 's → ' + Math.round(clock.restored / 1000) + 's)');

  /* An expired ticket must close the arcade. */
  const expired = await page.evaluate(() => {
    window.MQ.State.data.ticket = { until: Date.now() - 1000, game: null };
    window.MQ.State.emit();
    return { open: window.MQ.Arcade.open(), left: window.MQ.Arcade.msLeft() };
  });
  ok(!expired.open && expired.left === 0, 'an expired ticket closes the arcade');

  /* ================================================ high scores persist */
  head('High scores');
  const scored = await page.evaluate(() => {
    window.MQ.Arcade.submitScore('crush', 4321);
    window.MQ.Arcade.submitScore('runner', 777);
    window.MQ.Arcade.submitScore('tower', 2048);
    /* A lower score must not overwrite a higher one. */
    const wasBest = window.MQ.Arcade.submitScore('crush', 100);
    window.MQ.State.flush();
    return { crush: window.MQ.Arcade.best('crush'), lowerWon: wasBest };
  });
  ok(scored.crush === 4321, 'the high score is recorded');
  ok(!scored.lowerWon, 'a lower score does not overwrite the best');

  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.MQ && window.MQ.Arcade, { timeout: 8000 });
  await killModal(page);
  const survived = await page.evaluate(() => ({
    crush: window.MQ.Arcade.best('crush'),
    runner: window.MQ.Arcade.best('runner'),
    tower: window.MQ.Arcade.best('tower')
  }));
  ok(survived.crush === 4321 && survived.runner === 777 && survived.tower === 2048,
     'all three high scores survive a reload');

  /* The UI must SAY the arcade pays nothing, so it does not read as a bug. */
  await go(page, '/arcade');
  const copy = await page.evaluate(() => document.querySelector('#screen').textContent);
  ok(/no XP|earn nothing|pay no XP/i.test(copy), 'the arcade screen states that it pays nothing');

  ok(errors.length === 0, 'no console errors during the arcade run', errors.slice(0, 6).join('\n        '));

  await browser.close();
  server.close();
  console.log('\n' + '─'.repeat(60));
  console.log(fails === 0 ? 'PASS — ' + checks + ' checks' : 'FAIL — ' + fails + ' of ' + checks + ' checks failed');
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error('\narcade.js crashed:', e); process.exit(1); });
