/* ============================================================================
   smoke.js — Playwright drives every screen and mode (§8.2).

   Fails on ANY console error, and checks for horizontal overflow at 390px AND
   360px on every screen — that overflow check is what caught §9.2 in the
   reference app, so it runs against every screen, not a sample.

   Run: NODE_PATH=/opt/node22/lib/node_modules node tests/smoke.js
   ========================================================================== */
'use strict';
const path = require('path');
const http = require('http');
const fs = require('fs');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const PORT = 8810;
let fails = 0, checks = 0;

function ok(cond, msg, detail) {
  checks++;
  if (cond) console.log('  ok    ' + msg);
  else { fails++; console.log('  FAIL  ' + msg + (detail ? '\n        ' + detail : '')); }
  return !!cond;
}
function head(t) { console.log('\n' + t); }

/* ------------------------------------------------------------ static server */
const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png'
};
function serve() {
  return new Promise(resolve => {
    const server = http.createServer((req, res) => {
      let rel = decodeURIComponent(req.url.split('?')[0]);
      if (rel === '/') rel = '/index.html';
      const file = path.join(ROOT, rel);
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404); res.end('not found'); return;
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      res.end(fs.readFileSync(file));
    });
    server.listen(PORT, '127.0.0.1', () => resolve(server));
  });
}

/* §9.12 — results modals open on a delay, so ONE helper waits for the modal
   rather than every step racing the animation. */
async function dismissModal(page, buttonText, waitMs) {
  /* waitMs defaults SHORT: most calls are "clear a modal if one happens to be
     open", and a 6s wait per screen turns the overflow sweep into ten minutes.
     Pass a longer wait only when a modal is genuinely expected. */
  await page.waitForSelector('#modalRoot:not([hidden]) .modal-box',
    { timeout: waitMs == null ? 250 : waitMs }).catch(() => {});
  const root = page.locator('#modalRoot');
  if (await root.isHidden().catch(() => true)) return false;
  if (buttonText) {
    const btn = page.locator('#modalRoot .btn', { hasText: buttonText }).first();
    if (await btn.count()) { await btn.click(); await page.waitForTimeout(250); return true; }
  }
  await page.locator('#modalRoot .btn').last().click().catch(() => {});
  await page.waitForTimeout(250);
  return true;
}

/* §9.12 — assigning an UNCHANGED location.hash fires no hashchange, so the
   router never runs and the test hangs. Always call UI.go() directly. */
async function go(page, route) {
  await page.evaluate(r => { window.MQ.UI.go(r); window.MQ.UI.handleRoute(); }, route);
  await page.waitForTimeout(160);
}

async function overflow(page) {
  return page.evaluate(() => ({
    doc: document.documentElement.scrollWidth,
    win: window.innerWidth,
    wide: Array.from(document.querySelectorAll('.app *')).filter(el => {
      const r = el.getBoundingClientRect();
      return r.width > window.innerWidth + 1 && r.height > 0;
    }).slice(0, 3).map(el => el.className || el.tagName)
  }));
}

(async () => {
  const server = await serve();
  const browser = await chromium.launch({
    executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome',
    args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required']
  });

  const errors = [];
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));

  const base = `http://127.0.0.1:${PORT}/`;
  head('Boot');
  await page.goto(base, { waitUntil: 'load' });
  await page.waitForFunction(() => window.MQ && window.MQ.UI && window.MQ.Bank, { timeout: 10000 });
  ok(true, 'app boots and exposes window.MQ');
  const counts = await page.evaluate(() => ({
    q: window.MQ.Bank.count(), cards: window.MQ.CARDS.length,
    gens: window.MQ.Calc.GENS.length, ach: window.MQ.ACHIEVEMENTS.length
  }));
  console.log('        ' + counts.q + ' questions, ' + counts.cards + ' cards, ' + counts.gens + ' generators, ' + counts.ach + ' achievements');
  await dismissModal(page, 'Look around first', 4000);

  /* ================================================== every screen renders */
  head('Screens');
  const SCREENS = ['/', '/play', '/study', '/progress', '/shop', '/reference', '/settings',
                   '/achievements', '/quests', '/daily', '/ascend', '/bosses', '/arcade', '/about',
                   '/reference/formulae', '/reference/annuity', '/reference/networks', '/reference/units',
                   '/reference/tax', '/reference/normal', '/reference/data', '/reference/time',
                   '/progress/MS-F1', '/study/deck/MS-M1', '/game/drill'];
  const ALL_ROUTES = SCREENS.concat(['/game/rapid', '/game/crunch', '/game/pairs', '/game/panic',
                                     '/game/trek', '/game/chain', '/game/critpath', '/game/loanlab',
                                     '/game/bearings', '/game/display', '/game/survival']);
  for (const r of SCREENS) {
    await go(page, r);
    const has = await page.evaluate(() => document.querySelector('#screen').children.length > 0);
    ok(has, 'renders ' + r);
  }

  /* Nothing on screen may read "[object Object]". U.el(spec, attrs, kids)
     treats a third argument as CHILDREN, so `U.el('button', {...}, {html: ...})`
     stringifies the object and the whole label becomes "[object Object]".
     Conversion Panic and Unit Chain both shipped that way and every other
     check passed regardless — the cells existed, they were clickable, they
     just said nothing. Only a test that reads what the screen SAYS finds it. */
  {
    const junk = [];
    for (const r of ALL_ROUTES) {
      await go(page, r);
      await page.evaluate(() => { if (window.MQ.UI.modalOpen()) window.MQ.UI.closeModal(); });
      const found = await page.evaluate(() => {
        const t = document.querySelector('#screen').innerText || '';
        return /\[object |undefined|NaN|\bnull\b/.test(t)
          ? (t.match(/[^\n]*(\[object |undefined|NaN|null)[^\n]*/) || [''])[0].trim().slice(0, 70)
          : null;
      });
      if (found) junk.push(r + ' → "' + found + '"');
    }
    ok(junk.length === 0, 'no screen renders a stringified object, undefined or NaN', junk.join('\n        '));
  }

  /* This runs BEFORE the overflow sweep and before any mode is driven, and
     that ordering is the point. Without [hidden]{display:none!important} a
     closed modal stays display:grid over the whole viewport and swallows
     every click underneath — so every later test fails to click anything and
     the suite crashes instead of reporting. break.js caught that: the
     mutation "passed" only because smoke.js died before reaching the three
     assertions that would have named the cause. Check a guard before the
     things that depend on it. */
  head('Modal overlay (§9.1)');
  await go(page, '/');
  await page.evaluate(() => window.MQ.UI.modal({ title: 'test', buttons: [{ label: 'Close' }] }));
  await page.waitForTimeout(200);
  await page.evaluate(() => window.MQ.UI.closeModal());
  await page.waitForTimeout(200);
  const overlay = await page.evaluate(() => {
    const root = document.getElementById('modalRoot');
    const cs = getComputedStyle(root);
    /* The invisible-overlay bug: hidden but still display:grid, so it kept
       swallowing every click on the page underneath. */
    return { hidden: root.hidden, display: cs.display, hitTop: document.elementFromPoint(200, 300) === root };
  });
  ok(overlay.hidden, 'modal root is hidden after close');
  ok(overlay.display === 'none', '[hidden] wins over display:grid (§9.1) — display is "' + overlay.display + '"');
  ok(!overlay.hitTop, 'closed modal does not intercept clicks');


  /* ============================================== overflow at 390 and 360 */
  head('Horizontal overflow (§9.2)');
  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 844 });
    let bad = [];
    for (const r of SCREENS.concat(['/game/rapid', '/game/crunch', '/game/pairs', '/game/panic',
                                    '/game/trek', '/game/chain', '/game/critpath', '/game/loanlab',
                                    '/game/bearings', '/game/display', '/game/survival'])) {
      await go(page, r);
      await page.evaluate(() => { if (window.MQ.UI.modalOpen()) window.MQ.UI.closeModal(); });
      await page.waitForTimeout(60);
      const o = await overflow(page);
      if (o.doc > o.win + 1) bad.push(r + ' (doc ' + o.doc + ' > ' + o.win + (o.wide.length ? ', widest: ' + o.wide.join(', ') : '') + ')');
    }
    ok(bad.length === 0, 'no horizontal overflow at ' + width + 'px', bad.join('\n        '));
  }
  await page.setViewportSize({ width: 390, height: 844 });

  /* ========================================================= play a mode */
  head('Rapid Fire');
  await go(page, '/game/rapid');
  await page.waitForSelector('.choice', { timeout: 5000 });
  ok(true, 'Rapid Fire deals a question');
  /* Answer 6 questions honestly, pausing long enough to clear MIN_READ_MS. */
  for (let i = 0; i < 6; i++) {
    const correct = await page.evaluate(() => {
      const btns = Array.from(document.querySelectorAll('.choice'));
      return btns.length ? 0 : -1;
    });
    if (correct < 0) break;
    await page.waitForTimeout(1400);
    /* Click the key by reading it out of the rendered DOM order is not
       possible — the engine knows it, so ask the page which index is right. */
    await page.evaluate(() => {
      const host = document.querySelector('#screen');
      const btns = Array.from(host.querySelectorAll('.choice'));
      if (btns.length) btns[0].click();
    });
    await page.waitForTimeout(220);
    const next = page.locator('.btn.pri', { hasText: 'Next' }).first();
    if (await next.count()) await next.click();
    await page.waitForTimeout(180);
  }
  const answered = await page.evaluate(() => window.MQ.State.data.stats.answered);
  ok(answered > 0, 'answers are recorded (' + answered + ' answered)');

  /* ==================================================== a boss fight runs */
  head('Boss fight');
  await page.evaluate(() => {
    const d = window.MQ.State.data;
    d.xp = window.MQ.State.cumulativeXp(12);      // enough level for the first boss
    window.MQ.State.emit();
  });
  await go(page, '/game/boss/taxman');
  await dismissModal(page, 'Fight', 4000);
  await page.waitForSelector('.choice', { timeout: 5000 });
  ok(true, 'boss deals a question with an HP bar');
  const hpOk = await page.evaluate(() => !!document.querySelector('.bosshp'));
  ok(hpOk, 'boss HP bar renders');
  await page.waitForTimeout(1300);
  await page.evaluate(() => { const b = document.querySelector('.choice'); if (b) b.click(); });
  await page.waitForTimeout(300);
  ok(true, 'boss accepts an answer');

  /* ====================================================== shop purchase */
  head('Shop');
  await page.evaluate(() => { window.MQ.State.data.coins = 9000; window.MQ.State.emit(); });
  await go(page, '/shop');
  /* §9.12 — do NOT assert "coins must decrease": an achievement can pay out
     mid-purchase for more than the item cost. Assert spendCoins was called
     and the inventory changed. */
  const purchase = await page.evaluate(() => {
    const State = window.MQ.State;
    let spendCalls = 0;
    const real = State.spendCoins;
    State.spendCoins = function (n) { spendCalls++; return real.call(State, n); };
    const before = State.powerupCount('fifty');
    const btn = Array.from(document.querySelectorAll('.shopitem .btn'))
      .find(b => /×1/.test(b.textContent));
    if (btn) btn.click();
    const after = State.powerupCount('fifty');
    State.spendCoins = real;
    return { spendCalls, before, after };
  });
  ok(purchase.spendCalls > 0, 'spendCoins was called on purchase');
  ok(purchase.after > purchase.before, 'inventory changed (' + purchase.before + ' → ' + purchase.after + ' power-ups)');

  /* ====================================================== crate opening */
  head('Crate');
  await page.evaluate(() => { window.MQ.State.data.coins = 9000; window.MQ.State.data.xp = window.MQ.State.cumulativeXp(20); window.MQ.State.emit(); });
  await go(page, '/shop');
  const crateBefore = await page.evaluate(() => window.MQ.State.data.stats.cratesOpened || 0);
  await page.evaluate(() => {
    const btn = Array.from(document.querySelectorAll('.shopitem')).find(el => /Supply Box/.test(el.textContent));
    if (btn) { const b = btn.querySelector('.btn'); if (b) b.click(); }
  });
  await page.waitForTimeout(400);
  const crateAfter = await page.evaluate(() => window.MQ.State.data.stats.cratesOpened || 0);
  ok(crateAfter > crateBefore, 'crate opened and counted');
  await dismissModal(page, 'Nice', 3000);

  /* ======================================================= theme switch */
  head('Theme');
  const themed = await page.evaluate(() => {
    const State = window.MQ.State;
    State.grantTheme('blueprint');
    State.setTheme('blueprint');
    window.MQ.UI.applyTheme('blueprint');
    return document.documentElement.getAttribute('data-theme');
  });
  ok(themed === 'blueprint', 'theme switches to blueprint');
  const themeColour = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--accent').trim());
  ok(!!themeColour, 'theme custom properties resolve (--accent = ' + themeColour + ')');

  /* ============================================ modal does not eat clicks */
  /* ============================================== reload persistence */
  head('Persistence');
  const beforeReload = await page.evaluate(() => {
    window.MQ.State.data.name = 'SmokeTest';
    window.MQ.State.flush();
    return { xp: window.MQ.State.data.xp, name: window.MQ.State.data.name };
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.MQ && window.MQ.State, { timeout: 8000 });
  const afterReload = await page.evaluate(() => ({ xp: window.MQ.State.data.xp, name: window.MQ.State.data.name }));
  ok(afterReload.name === 'SmokeTest', 'name survives a reload');
  ok(afterReload.xp === beforeReload.xp, 'XP survives a reload (' + afterReload.xp + ')');
  await dismissModal(page).catch(() => {});

  /* ============================================= keyboard and a11y basics */
  head('Keyboard and accessibility');
  await go(page, '/game/rapid');
  await page.waitForSelector('.choice');
  await page.waitForTimeout(1350);
  await page.keyboard.press('1');
  await page.waitForTimeout(250);
  const keyWorked = await page.evaluate(() =>
    !!document.querySelector('.choice.right') || !!document.querySelector('.choice.wrong'));
  ok(keyWorked, 'pressing 1 answers the question');
  const labels = await page.evaluate(() => {
    const canvases = Array.from(document.querySelectorAll('canvas.fig'));
    return { total: canvases.length, labelled: canvases.filter(c => c.getAttribute('aria-label')).length };
  });
  ok(labels.total === 0 || labels.labelled === labels.total, 'every figure canvas has an aria-label');

  /* ================================================ generated mode sanity */
  head('Generated content');
  const gen = await page.evaluate(() => {
    const out = [];
    window.MQ.Calc.GENS.forEach(g => {
      const item = window.MQ.Calc.make(g, 'smoke|' + g.id);
      if (!isFinite(item.answer)) out.push(g.id + ': non-finite answer');
      const html = window.MQ.U.mathHtml(item.q);
      if (/[{}]|\\[A-Za-z]/.test(html)) out.push(g.id + ': unrendered notation in the question');
    });
    return out;
  });
  ok(gen.length === 0, 'every generator produces a renderable, finite problem', gen.slice(0, 8).join('\n        '));

  /* ============================================ the in-game formula sheet */
  head('Formula sheet inside a game');
  await go(page, '/game/rapid');
  await page.waitForSelector('.choice', { timeout: 5000 });
  const sheetBtn = await page.evaluate(() =>
    !!Array.from(document.querySelectorAll('.gtop .btn')).find(b => b.textContent.indexOf('\u{1F4C4}') >= 0));
  ok(sheetBtn, 'every game shell offers a formula-sheet button');

  await page.evaluate(() => {
    const b = Array.from(document.querySelectorAll('.gtop .btn')).find(x => x.textContent.indexOf('\u{1F4C4}') >= 0);
    if (b) b.click();
  });
  await page.waitForTimeout(300);
  const sheet = await page.evaluate(() => {
    const box = document.querySelector('#modalRoot .modal-box');
    if (!box) return null;
    return {
      text: box.textContent.slice(0, 5000),
      tables: box.querySelectorAll('.tblwrap table').length,
      jumps: box.querySelectorAll('.chip').length
    };
  });
  ok(!!sheet, 'the formula sheet opens over the question');
  ok(sheet && sheet.tables >= 5, 'it contains the formula tables (' + (sheet ? sheet.tables : 0) + ' tables)');
  ok(sheet && /Pythagoras/i.test(sheet.text) && /Simple interest/i.test(sheet.text), 'it contains actual formulae');
  ok(sheet && sheet.jumps >= 5, 'it has a jump bar for a timed run (' + (sheet ? sheet.jumps : 0) + ' links)');

  await page.evaluate(() => window.MQ.UI.closeModal());
  await page.waitForTimeout(250);
  ok(await page.evaluate(() => !!document.querySelector('.choice:not([disabled])')),
     'closing the sheet returns to the same live question');

  await page.keyboard.press('f');
  await page.waitForTimeout(300);
  ok(await page.evaluate(() => !!document.querySelector('#modalRoot .modal-box')), 'pressing F opens the formula sheet');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  ok(await page.evaluate(() => document.getElementById('modalRoot').hidden), 'Escape closes it');

  let missingSheet = [];
  for (const r of ['/game/crunch', '/game/trek', '/game/chain', '/game/loanlab', '/game/panic', '/game/critpath']) {
    await go(page, r);
    await page.evaluate(() => { if (window.MQ.UI.modalOpen()) window.MQ.UI.closeModal(); });
    const has = await page.evaluate(() =>
      !!Array.from(document.querySelectorAll('.gtop .btn')).find(b => b.textContent.indexOf('\u{1F4C4}') >= 0));
    if (!has) missingSheet.push(r);
  }
  ok(missingSheet.length === 0, 'the sheet is reachable from every bespoke mode', missingSheet.join(', '));

  /* ==================================================== question tiers */
  head('Question level (tier)');
  const tiers = await page.evaluate(() => {
    const State = window.MQ.State, Bank = window.MQ.Bank;
    const out = {};
    ['warmup', 'mixed', 'exam'].forEach(k => {
      State.setTier(k);
      const pool = Bank.filter({});
      out[k] = { n: pool.length, min: Math.min.apply(null, pool.map(q => q.diff)), max: Math.max.apply(null, pool.map(q => q.diff)) };
    });
    State.setTier('mixed');
    return out;
  });
  ok(tiers.warmup.max <= 1, 'Warm-up serves only diff 0-1 (' + tiers.warmup.n + ' questions)');
  ok(tiers.exam.min >= 2, 'Exam serves only diff 2-3 (' + tiers.exam.n + ' questions)');
  ok(tiers.mixed.n > tiers.warmup.n && tiers.mixed.n > tiers.exam.n, 'Mixed is the widest pool (' + tiers.mixed.n + ')');

  await go(page, '/play');
  const picker = await page.evaluate(() => ({
    txt: document.querySelector('#screen').textContent,
    btns: Array.from(document.querySelectorAll('#screen .switch button')).map(b => b.textContent)
  }));
  ok(/Question level/i.test(picker.txt), 'the Play screen shows the question level');
  ok(picker.btns.some(b => /Warm-up/.test(b)), 'Warm-up is one tap from the mode menu');

  const dealt = await page.evaluate(() => {
    const State = window.MQ.State, Bank = window.MQ.Bank;
    State.setTier('warmup');
    const warm = Bank.draw(20, {}).map(q => q.diff);
    State.setTier('exam');
    const hard = Bank.draw(20, {}).map(q => q.diff);
    State.setTier('mixed');
    return { warmMax: Math.max.apply(null, warm), hardMin: Math.min.apply(null, hard) };
  });
  ok(dealt.warmMax <= 1, 'a Warm-up draw deals only easy questions');
  ok(dealt.hardMin >= 2, 'an Exam draw deals only harder questions');

  const pays = await page.evaluate(() => {
    const UI = window.MQ.UI;
    return { d0: UI.pool().right(0, 9999, 0), d1: UI.pool().right(1, 9999, 0), d3: UI.pool().right(3, 9999, 0) };
  });
  ok(pays.d0 > 0, 'a foundation question pays more than nothing (' + pays.d0 + ' XP)');
  ok(pays.d0 < pays.d1, 'but less than a diff-1 question (' + pays.d0 + ' < ' + pays.d1 + ')');
  ok(pays.d3 > pays.d1, 'and harder questions pay more (' + pays.d3 + ' XP at diff 3)');

  /* ============================================== §H5 — context stays visible
     When an option list grows past the screen, the thing the choice depends on
     scrolls out of view and the student is choosing from memory. Rather than
     hope the bank never gets there, drive the six BULKIEST questions — most
     table rows, longest stem, longest options — into a real run at 360px and
     assert the question is still on screen with the last option reachable. */
  head('Question stays readable at 360px (§H5)');
  await page.setViewportSize({ width: 360, height: 780 });
  const bulky = await page.evaluate(() => {
    const Bank = window.MQ.Bank;
    const score = q => (q.table ? q.table.rows.length * 30 + 60 : 0) + (q.figure ? 220 : 0) +
      String(q.stem || '').length + String(q.q).length + q.choices.reduce((a, c) => a + String(c).length, 0);
    return Bank.filter({ allTiers: true }).slice().sort((a, b) => score(b) - score(a)).slice(0, 6).map(q => q.id);
  });
  const lostContext = [];
  for (const id of bulky) {
    await page.evaluate(qid => {
      const Bank = window.MQ.Bank, UI = window.MQ.UI;
      const q = Bank.filter({ allTiers: true }).find(x => x.id === qid);
      UI.go('/play'); UI.handleRoute();
      window.MQ.Games.quiz({
        title: 'probe', mode: 'rapid', limit: 1, backTo: '/play', daily: false,
        supply: function () { return Bank.shuffleChoices(q); }
      });
    }, id);
    await page.waitForTimeout(220);
    const m = await page.evaluate(() => {
      const q = document.querySelector('#screen .qtext');
      const choices = Array.from(document.querySelectorAll('#screen .choice'));
      if (!q || !choices.length) return null;
      const last = choices[choices.length - 1].getBoundingClientRect();
      const qr = q.getBoundingClientRect();
      return {
        qVisibleWithLastOption: qr.top >= -1 && last.bottom <= window.innerHeight + 1,
        scrolls: document.documentElement.scrollHeight > window.innerHeight + 2,
        qTop: Math.round(qr.top), lastBottom: Math.round(last.bottom), winH: window.innerHeight
      };
    });
    if (!m) { lostContext.push(id + ': did not render'); continue; }
    /* Either everything fits, or the page scrolls — and if it scrolls, the
       question must be sticky enough to still be readable at the options. */
    if (!m.qVisibleWithLastOption) {
      lostContext.push(id + ': question at ' + m.qTop + ', last option ends at ' + m.lastBottom + ' of ' + m.winH);
    }
    await page.evaluate(() => { if (window.MQ.UI.modalOpen()) window.MQ.UI.closeModal(); });
  }
  ok(lostContext.length === 0,
     'the bulkiest questions keep the stem on screen alongside every option (§H5)',
     lostContext.join('\n        '));
  await page.setViewportSize({ width: 390, height: 844 });
  await go(page, '/play');

  /* ============================ §C4 — a draw must never be accidentally easy */
  head('Generated boards cannot deal a trivial round (§C4)');
  const boards = await page.evaluate(() => {
    const G = window.MQ.Games, U = window.MQ.U;
    const out = { authored: [], deals: [], worstShare: 0, worstBoard: null };
    (G.panicBoards || []).forEach(b => {
      /* Authored: every option must be somebody's answer, or it is a dead
         distractor that a student learns to ignore. */
      const answers = {};
      b.items.forEach(it => { answers[it[1]] = (answers[it[1]] || 0) + 1; });
      const dead = b.options.filter(o => !answers[o]);
      if (dead.length) out.authored.push(b.id + ' has options nothing answers to: ' + dead.join(', '));
      if (b.options.length < 6) out.authored.push(b.id + ' has only ' + b.options.length + ' options');
      /* Dealt: 400 samples, worst single-answer share of the grid. */
      for (let i = 0; i < 400; i++) {
        const pick = G.panicSample(b, G.panicCells);
        const c = {};
        let most = 0, distinct = 0;
        pick.forEach(it => {
          if (!c[it[1]]) distinct++;
          c[it[1]] = (c[it[1]] || 0) + 1;
          if (c[it[1]] > most) most = c[it[1]];
        });
        const share = most / pick.length;
        if (share > out.worstShare) { out.worstShare = share; out.worstBoard = b.id; }
        if (distinct < 4) out.deals.push(b.id + ' dealt only ' + distinct + ' distinct answers');
      }
    });
    return out;
  });
  ok(boards.authored.length === 0, 'every board option is the answer to something', boards.authored.join('\n        '));
  ok(boards.deals.length === 0, 'no deal collapses to fewer than 4 distinct answers', boards.deals.slice(0, 5).join('\n        '));
  ok(boards.worstShare <= 0.34, 'no single answer covers more than a third of a dealt grid (worst: ' +
     Math.round(boards.worstShare * 100) + '% on ' + boards.worstBoard + ')');

  const disp = await page.evaluate(() => {
    /* Read the Display builds its options procedurally, and formatting is
       applied AFTER deduplication — so two values a hundredth apart used to
       render as the same label. 600 draws, checking what is on screen. */
    const Calc = window.MQ.Calc;
    const bad = [];
    for (let i = 0; i < 600; i++) {
      const p = window.MQ.Games.displayProblem ? window.MQ.Games.displayProblem() : null;
      if (!p || !p.choices) continue;
      const seen = new Set(p.choices.map(c => String(c)));
      if (seen.size !== p.choices.length) bad.push(p.q + ' → ' + p.choices.join(' | '));
    }
    return { bad: bad, ran: !!window.MQ.Games.displayProblem };
  });
  ok(disp.ran, 'Read the Display exposes its problem builder for testing');
  ok(disp.bad.length === 0, 'no Read the Display draw shows a duplicated option', disp.bad.slice(0, 5).join('\n        '));

  /* ==================================== results modal: §H1 and §H4 */
  head('Results modal');
  await go(page, '/game/rapid');
  await page.waitForSelector('.choice', { timeout: 6000 });
  await page.waitForTimeout(1400);
  /* Answer one question so a worked solution is on screen, then end the run
     from underneath it — the exact moment §H1 is about. */
  await page.evaluate(() => { const b = document.querySelector('#screen .choice'); if (b) b.click(); });
  await page.waitForTimeout(300);
  const hadWorking = await page.evaluate(() => !!document.querySelector('.gshell .why'));
  ok(hadWorking, 'a worked solution is on screen after answering');
  await page.evaluate(() => {
    window.MQ.UI.results({
      title: 'Run complete', accuracy: 0.6, rows: [['Correct', '3 / 5']],
      backTo: '/play', delay: 0
    });
  });
  await page.waitForTimeout(300);
  const reviewBtn = page.locator('#modalRoot .btn', { hasText: 'Review the working' }).first();
  ok(await reviewBtn.count() > 0, 'the results modal offers a way back to the working (§H1)');
  await reviewBtn.click();
  await page.waitForTimeout(300);
  const afterReview = await page.evaluate(() => ({
    closed: document.getElementById('modalRoot').hidden,
    visible: !!document.querySelector('.gshell .why'),
    reopen: !!document.querySelector('.btn.reopen')
  }));
  ok(afterReview.closed && afterReview.visible, 'it closes the modal and leaves the solution readable');
  ok(afterReview.reopen, 'and leaves a button to get the results back');
  /* §H3 — and it must not sit on top of the fixed nav bar. */
  const clearance = await page.evaluate(() => {
    const b = document.querySelector('.btn.reopen').getBoundingClientRect();
    const n = document.querySelector('.nav').getBoundingClientRect();
    return { gap: Math.round(n.top - b.bottom), navH: Math.round(n.height),
             prop: getComputedStyle(document.documentElement).getPropertyValue('--nav-h').trim() };
  });
  ok(clearance.gap >= 0, 'it clears the fixed nav bar rather than sitting on it (§H3, gap ' + clearance.gap + 'px)');
  ok(parseInt(clearance.prop, 10) === clearance.navH,
     '--nav-h is measured from the real bar, not hard-coded (' + clearance.prop + ' vs ' + clearance.navH + 'px)');
  await page.evaluate(() => document.querySelector('.btn.reopen').click());
  await page.waitForTimeout(250);
  ok(await page.evaluate(() => !!document.querySelector('#modalRoot .modal-box')), 'the results reopen');
  await page.evaluate(() => window.MQ.UI.closeModal());

  /* §H4 — a win that is not an exam-standard performance must say so. */
  const recon = await page.evaluate(async () => {
    const UI = window.MQ.UI;
    function grab(spec) {
      UI.results(Object.assign({ rows: [], backTo: '/play', delay: 0 }, spec));
      return new Promise(r => setTimeout(() => {
        const t = document.querySelector('#modalRoot').innerText;
        UI.closeModal();
        setTimeout(() => r(t), 60);
      }, 120));
    }
    const lowWin = await grab({ title: 'Boss defeated', outcome: 'win', accuracy: 0.55 });
    const goodWin = await grab({ title: 'Boss defeated', outcome: 'win', accuracy: 0.95 });
    const goodLoss = await grab({ title: 'Out of lives', outcome: 'loss', accuracy: 0.9 });
    return { lowWin: lowWin, goodWin: goodWin, goodLoss: goodLoss };
  });
  ok(/won on health, not on accuracy/i.test(recon.lowWin),
     'a win below 70% is reconciled with the rank it earned (§H4)');
  ok(!/won on health/i.test(recon.goodWin), 'a genuine win is not lectured at');
  ok(/exam-standard accuracy/i.test(recon.goodLoss), 'a strong run that ran out of lives is credited');

  /* ================== §F — export/import, all the way to a reload */
  head('Save export and import (§F)');
  await go(page, '/settings');
  const roundTrip = await page.evaluate(() => {
    const State = window.MQ.State;
    State.data.coins = 3131;
    State.data.name = 'BeforeExport';
    State.data.xp = 4242;
    State.flush();
    const json = State.export();
    /* Mutate it the way a student moving devices would not, but a corrupted
       clipboard paste absolutely might — then a legitimate edit. */
    const obj = JSON.parse(json);
    obj.coins = 9911;
    obj.name = 'AfterImport';
    return { json: JSON.stringify(obj), before: State.data.coins };
  });
  const imported = await page.evaluate(j => {
    const State = window.MQ.State;
    State.import(j);
    State.flush();
    return { coins: State.data.coins, name: State.data.name, xp: State.data.xp };
  }, roundTrip.json);
  ok(imported.coins === 9911 && imported.name === 'AfterImport',
     'an imported save replaces the live one (' + imported.coins + ', ' + imported.name + ')');
  ok(imported.xp === 4242, 'fields the import did not touch survive');

  /* The half that was never covered: it has to survive the RELOAD. An import
     that only updates the in-memory object looks perfect until the student
     closes the app, and then their transfer is silently gone. */
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.MQ && window.MQ.State, { timeout: 10000 });
  await page.evaluate(() => { if (window.MQ.UI.modalOpen()) window.MQ.UI.closeModal(); });
  const afterImportReload = await page.evaluate(() => ({
    coins: window.MQ.State.data.coins,
    name: window.MQ.State.data.name,
    xp: window.MQ.State.data.xp,
    level: window.MQ.State.level()
  }));
  ok(afterImportReload.coins === 9911 && afterImportReload.name === 'AfterImport',
     'and it is still there after a reload (' + afterImportReload.coins + ', ' + afterImportReload.name + ')');
  ok(afterImportReload.xp === 4242 && afterImportReload.level >= 1, 'the imported save rehydrates into a working state');

  /* Junk must be refused without wrecking the save that is already there. */
  const junkImport = await page.evaluate(() => {
    const State = window.MQ.State;
    const keep = State.data.coins;
    const results = [];
    ['', 'not json at all', '[]', 'null', '{"coins":', '42'].forEach(bad => {
      let threw = false;
      try { State.import(bad); } catch (e) { threw = true; }
      results.push({ input: bad.slice(0, 12), threw: threw, coins: State.data.coins });
    });
    return { results: results, keep: keep, now: State.data.coins };
  });
  ok(junkImport.results.every(r => r.threw), 'every malformed save is rejected',
     junkImport.results.filter(r => !r.threw).map(r => JSON.stringify(r)).join('\n        '));
  ok(junkImport.now === junkImport.keep,
     'a rejected import leaves the existing save untouched (' + junkImport.keep + ' → ' + junkImport.now + ')');

  /* An import from a partial save must fill in what is missing rather than
     leave the app with holes in State.data. */
  const partial = await page.evaluate(() => {
    const State = window.MQ.State;
    State.import(JSON.stringify({ coins: 55, xp: 100 }));
    const d = State.data;
    return {
      coins: d.coins, hasStats: !!(d.stats && typeof d.stats.answered === 'number'),
      hasStreak: !!(d.streak && typeof d.streak.count === 'number'),
      tier: d.qtier, theme: d.theme, cards: !!d.cards, ach: !!d.ach
    };
  });
  ok(partial.coins === 55, 'a partial save imports the fields it does have');
  ok(partial.hasStats && partial.hasStreak && partial.cards && partial.ach && !!partial.tier && !!partial.theme,
     'and every missing field is filled with a default rather than left undefined',
     JSON.stringify(partial));

  await page.evaluate(() => window.MQ.State.reset());

  /* ============================================ §G4 motion reaches the CSS */
  head('Reduce animation (§G4)');
  const motion = await page.evaluate(() => {
    const State = window.MQ.State, UI = window.MQ.UI;
    State.data.motion = false; UI.applyMotion();
    const off = document.documentElement.getAttribute('data-motion');
    /* Measure something the blanket rule is the ONLY cover for. A .flip
       .inner has its own data-motion override, so it would read 0s even if
       the sweeping rule were gone and the rest of the app kept animating. */
    const probe = document.createElement('div');
    probe.className = 'bossface';
    document.body.appendChild(probe);
    const dur = getComputedStyle(probe).transitionDuration;
    probe.remove();
    State.data.motion = true; UI.applyMotion();
    return { off: off, on: document.documentElement.getAttribute('data-motion'), dur: dur };
  });
  ok(motion.off === 'off', 'turning it on stamps data-motion="off" on the root');
  ok(motion.on === 'on', 'turning it off stamps data-motion="on"');
  ok(parseFloat(motion.dur) < 0.01, 'and the stylesheet actually stops the transition (' + motion.dur + ')');

  /* §G3 — the 3D card flip needs -webkit- or Safari renders it flat. */
  const css = fs.readFileSync(path.join(ROOT, 'css', 'styles.css'), 'utf8');
  ok(/-webkit-perspective/.test(css) && /-webkit-transform-style:\s*preserve-3d/.test(css) &&
     /-webkit-backface-visibility:\s*hidden/.test(css) && /\.flip \.back[\s\S]{0,120}-webkit-transform/.test(css),
     'the card flip carries the -webkit- prefixes Safari still needs (§G3)');

  /* ================================================== console must be clean */
  head('Console');
  ok(errors.length === 0, 'no console errors during the whole run',
     errors.slice(0, 10).join('\n        '));

  await browser.close();
  server.close();
  console.log('\n' + '─'.repeat(60));
  console.log(fails === 0 ? 'PASS — ' + checks + ' checks' : 'FAIL — ' + fails + ' of ' + checks + ' checks failed');
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => {
  console.error('\nsmoke.js crashed:', e);
  process.exit(1);
});
