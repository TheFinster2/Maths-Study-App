/* ============================================================================
   validate.js — content invariants (§8.1). Plain Node, no test framework.

   Loads the app's data and core files in a vm sandbox where the context global
   IS `window`, then asserts everything that can be checked without a browser.

   Run: node tests/validate.js
   ========================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
let fails = 0, checks = 0, warns = 0;

function ok(cond, msg, detail) {
  checks++;
  if (!cond) {
    fails++;
    console.log('  FAIL  ' + msg + (detail ? '\n        ' + detail : ''));
  }
  return !!cond;
}
function warn(cond, msg, detail) {
  if (!cond) { warns++; console.log('  warn  ' + msg + (detail ? '\n        ' + detail : '')); }
}
function head(t) { console.log('\n' + t); }

/* ------------------------------------------------------------- the sandbox */
function makeSandbox() {
  const store = {};
  const ctx = {
    console, Math, Number, String, Object, Array, JSON, Date, RegExp, Error,
    isFinite, isNaN, parseFloat, parseInt, setTimeout, clearTimeout,
    setInterval, clearInterval, encodeURIComponent, decodeURIComponent
  };
  ctx.window = ctx;
  ctx.self = ctx;
  ctx.localStorage = {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; },
    clear: () => { Object.keys(store).forEach(k => delete store[k]); }
  };
  ctx.navigator = { serviceWorker: null, userAgent: 'node' };
  ctx.location = { hash: '#/', protocol: 'http:', href: 'http://localhost/' };
  ctx.matchMedia = () => ({ matches: false, addEventListener() {} });
  ctx.devicePixelRatio = 1;
  ctx.innerWidth = 390; ctx.innerHeight = 800;
  ctx.requestAnimationFrame = () => 0;
  ctx.cancelAnimationFrame = () => {};
  ctx.addEventListener = () => {};
  ctx.removeEventListener = () => {};
  ctx.getComputedStyle = () => ({ getPropertyValue: () => '' });

  const fakeNode = () => {
    const n = {
      style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      children: [], childNodes: [], firstChild: null, innerHTML: '', textContent: '',
      appendChild(c) { this.children.push(c); return c; },
      removeChild() {}, setAttribute() {}, getAttribute: () => null,
      addEventListener() {}, removeEventListener() {}, querySelector: () => null,
      querySelectorAll: () => [], getContext: () => ({
        scale() {}, clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {},
        fill() {}, arc() {}, rect() {}, fillRect() {}, strokeRect() {}, closePath() {},
        ellipse() {}, save() {}, restore() {}, translate() {}, rotate() {}, fillText() {},
        setLineDash() {}, createLinearGradient: () => ({ addColorStop() {} })
      }),
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0 }),
      remove() {}, scrollIntoView() {}, focus() {}, blur() {}, click() {}
    };
    return n;
  };
  ctx.document = {
    createElement: fakeNode, createTextNode: t => ({ text: t }),
    querySelector: () => null, querySelectorAll: () => [],
    getElementById: () => null, addEventListener: () => {},
    documentElement: Object.assign(fakeNode(), { setAttribute() {}, getAttribute: () => 'ledger' }),
    body: fakeNode(), readyState: 'complete', visibilityState: 'visible'
  };
  ctx.Node = function () {};
  vm.createContext(ctx);
  return ctx;
}

/* Files loaded in dependency order — the same order as index.html. */
const CORE_1 = ['js/core/util.js', 'js/core/expr.js', 'js/core/units.js', 'js/core/draw.js'];
const DATA = fs.readdirSync(path.join(ROOT, 'js/data')).filter(f => f.endsWith('.js')).sort((a, b) => {
  // topics.js must come first; the rest is order-independent
  if (a === 'topics.js') return -1;
  if (b === 'topics.js') return 1;
  return a.localeCompare(b);
}).map(f => 'js/data/' + f);
const CORE_2 = ['js/core/state.js', 'js/core/bank.js', 'js/core/money.js', 'js/core/net.js', 'js/core/calc.js'];

const ctx = makeSandbox();
head('Loading files');
[...CORE_1, ...DATA, ...CORE_2].forEach(rel => {
  const file = path.join(ROOT, rel);
  try {
    vm.runInContext(fs.readFileSync(file, 'utf8'), ctx, { filename: rel });
  } catch (e) {
    fails++;
    console.log('  FAIL  ' + rel + ' threw on load: ' + e.message);
  }
});
const MQ = ctx.window.MQ;
ok(!!MQ, 'window.MQ exists');
const U = MQ.U, Bank = MQ.Bank, State = MQ.State, Calc = MQ.Calc, Net = MQ.Net, Money = MQ.Money;
/* The save must exist before anything reads or writes it — the tier checks in
   section 1 call State.setTier(), and Bank.filter() reads the tier. */
State.load();
console.log('  loaded ' + (CORE_1.length + DATA.length + CORE_2.length) + ' files, ' +
            (MQ.QUESTIONS || []).length + ' questions, ' + (MQ.CARDS || []).length + ' cards, ' +
            Calc.GENS.length + ' generators');

/* ====================================================== 1. question shape */
head('1. Question bank shape');
const QS = MQ.QUESTIONS || [];
const codes = new Set(MQ.TOPICS.map(t => t.code));
const subsByCode = {};
MQ.TOPICS.forEach(t => { subsByCode[t.code] = new Set(t.subs); });
const seenIds = new Set();
let shapeBad = [];
QS.forEach(q => {
  if (!q.id || seenIds.has(q.id)) shapeBad.push((q.id || '?') + ': duplicate or missing id');
  seenIds.add(q.id);
  if (!Array.isArray(q.choices) || q.choices.length !== 4) shapeBad.push(q.id + ': needs exactly 4 choices');
  if (q.a !== 0) shapeBad.push(q.id + ': `a` must be 0 (the key is always choices[0])');
  if (!q.why || String(q.why).trim().length < 12) shapeBad.push(q.id + ': `why` missing or too short');
  if (!q.q || String(q.q).trim().length < 8) shapeBad.push(q.id + ': `q` missing or too short');
  if (!codes.has(q.mod)) shapeBad.push(q.id + ': unknown topic code "' + q.mod + '"');
  if (!q.topic) shapeBad.push(q.id + ': missing sub-topic');
  else if (subsByCode[q.mod] && !subsByCode[q.mod].has(q.topic)) {
    shapeBad.push(q.id + ': sub-topic "' + q.topic + '" is not listed under ' + q.mod);
  }
  if (!(q.diff >= 0 && q.diff <= 3)) shapeBad.push(q.id + ': diff must be 0, 1, 2 or 3');
  if (new Set(q.choices.map(c => String(c).trim())).size !== 4) shapeBad.push(q.id + ': duplicate choices');
  if (q.table && (!q.table.head || !Array.isArray(q.table.rows))) shapeBad.push(q.id + ': malformed table');
  if (q.table) {
    const w = q.table.head.length;
    q.table.rows.forEach((r, i) => {
      if (r.length !== w) shapeBad.push(q.id + ': table row ' + i + ' has ' + r.length + ' cells, head has ' + w);
    });
  }
});
ok(shapeBad.length === 0, shapeBad.length + ' question shape problems', shapeBad.slice(0, 25).join('\n        '));
ok(QS.length >= 400, 'at least 400 questions (§4.4) — have ' + QS.length);

/* Year 12 weighting: roughly 60/40 towards Year 12 (§4.4) */
const yrOf = {};
MQ.TOPICS.forEach(t => { yrOf[t.code] = t.yr; });
const y12 = QS.filter(q => yrOf[q.mod] === 12).length;
const share = QS.length ? y12 / QS.length : 0;
ok(share >= 0.5 && share <= 0.7, 'Year 12 share between 50% and 70% — is ' + Math.round(share * 100) + '%');

/* Every topic has enough questions to run a 15-question drill. */
const perTopic = {};
QS.forEach(q => { perTopic[q.mod] = (perTopic[q.mod] || 0) + 1; });
const thin = MQ.TOPICS.filter(t => (perTopic[t.code] || 0) < 15).map(t => t.code + '=' + (perTopic[t.code] || 0));
ok(thin.length === 0, 'every topic has 15+ questions for Topic Drill', thin.join(', '));

/* ---------------------------------------------------- question tiers ---
   A tier the player can select must be able to deal a real run in every
   topic, or picking Warm-up silently falls back to the full bank. */
const TIER_MIN = 6;
const tierGaps = [];
Object.keys(State.TIERS).forEach(k => {
  const t = State.TIERS[k];
  const lo = t.diffMin || 0, hi = t.diffMax == null ? 3 : t.diffMax;
  const total = QS.filter(q => q.diff >= lo && q.diff <= hi).length;
  console.log('  ' + (t.ic + ' ' + t.nm).padEnd(14) + 'diff ' + lo + '-' + hi + ': ' + total + ' questions');
  if (total < 100) tierGaps.push(t.nm + ' tier has only ' + total + ' questions overall');
  MQ.TOPICS.forEach(tp => {
    const n = QS.filter(q => q.mod === tp.code && q.diff >= lo && q.diff <= hi).length;
    if (n < TIER_MIN) tierGaps.push(t.nm + '/' + tp.code + ' has only ' + n);
  });
});
ok(tierGaps.length === 0, 'every tier can deal ' + TIER_MIN + '+ questions in every topic', tierGaps.slice(0, 12).join('\n        '));

/* The foundation band must genuinely be easier: no tables, no figures, short
   stems. A "diff 0" question with a data table in it is mislabelled. */
const notEasy = [];
QS.filter(q => q.diff === 0).forEach(q => {
  if (q.table) notEasy.push(q.id + ': diff 0 with a table');
  if (q.stem && U.words(q.stem) > 25) notEasy.push(q.id + ': diff 0 with a ' + U.words(q.stem) + '-word stem');
  if (U.words(q.q) > 30) notEasy.push(q.id + ': diff 0 question is ' + U.words(q.q) + ' words');
});
ok(notEasy.length === 0, 'foundation questions are actually short and simple', notEasy.slice(0, 10).join('\n        '));
ok(QS.filter(q => q.diff === 0).length >= 100, 'at least 100 foundation questions — have ' + QS.filter(q => q.diff === 0).length);

/* Bank.filter must actually honour the tier, and allTiers must bypass it. */
State.setTier('warmup');
const warmPool = Bank.filter({});
ok(warmPool.length > 0 && warmPool.every(q => q.diff <= 1), 'Bank.filter honours the Warm-up tier (' + warmPool.length + ' questions, max diff ' + Math.max(...warmPool.map(q => q.diff)) + ')');
State.setTier('exam');
const examPool = Bank.filter({});
ok(examPool.length > 0 && examPool.every(q => q.diff >= 2), 'Bank.filter honours the Exam tier (' + examPool.length + ' questions, min diff ' + Math.min(...examPool.map(q => q.diff)) + ')');
ok(Bank.filter({ allTiers: true }).length === QS.length, 'allTiers:true bypasses the tier entirely');
/* A narrow tier must soften, never deal an empty run. */
State.setTier('warmup');
ok(Bank.draw(15, { mod: 'MS-A4' }).length > 0, 'a thin tier still deals a run rather than nothing');
State.setTier('mixed');
ok(Bank.filter({}).length === QS.length, 'the Mixed tier reaches the whole bank');

/* ========================================= 2. answer-length bias (§9.7) */
head('2. Answer-length bias (§9.7)');
/* Two measures, both from the reference app's post-mortem:
   - longest-or-tied: picking any longest option and being right
   - strictly longest: the key is the unique longest option
   The build fails above 32% on the first. */
let longestHit = 0, strictHit = 0, dollarOnly = 0, dollarQs = 0;
QS.forEach(q => {
  const lens = q.choices.map(c => String(c).length);
  const max = Math.max(...lens);
  const winners = lens.filter(l => l === max).length;
  if (lens[0] === max) { longestHit += 1 / winners; if (winners === 1) strictHit++; }
  /* §9.7's second, Standard-specific tell: the only option formatted to the
     cent is the answer. */
  const cents = q.choices.map(c => /\$[\d,]+\.\d{2}/.test(String(c)));
  if (cents.some(Boolean)) {
    dollarQs++;
    if (cents[0] && cents.filter(Boolean).length === 1) dollarOnly++;
  }
});
const longestPct = QS.length ? longestHit / QS.length : 0;
const strictPct = QS.length ? strictHit / QS.length : 0;
console.log('  longest-option scoring: ' + (longestPct * 100).toFixed(1) + '%  (chance = 25%, budget = 32%)');
console.log('  strictly-longest-is-key: ' + (strictPct * 100).toFixed(1) + '%');
ok(longestPct <= 0.32, 'longest-option scoring at or below 32%');
/* Measured per tier as well: the foundation band is where lazy distractors are
   most tempting, and a bias that only exists there would hide in the average. */
[[0, 0, 'foundation'], [0, 1, 'warm-up'], [2, 3, 'exam']].forEach(([lo, hi, label]) => {
  const band = QS.filter(q => q.diff >= lo && q.diff <= hi);
  if (!band.length) return;
  let hit = 0;
  band.forEach(q => {
    const lens = q.choices.map(c => String(c).length);
    const max = Math.max(...lens);
    const winners = lens.filter(l => l === max).length;
    if (lens[0] === max) hit += 1 / winners;
  });
  const pct = hit / band.length;
  console.log('  ' + label.padEnd(12) + (pct * 100).toFixed(1) + '% (' + band.length + ' questions)');
  ok(pct <= 0.36, label + ' band longest-option scoring at or below 36%');
});
if (dollarQs) {
  const dollarPct = dollarOnly / dollarQs;
  console.log('  money questions where only the key is formatted to the cent: ' + (dollarPct * 100).toFixed(1) + '% of ' + dollarQs);
  ok(dollarPct <= 0.15, 'the cent-formatted option is not a tell (at or below 15%)');
}
/* And per TOPIC (§D1). A 32% average is easy to hit while one topic sits at
   60%, and a student drilling that topic meets only the biased half. */
{
  const worst = [];
  Bank.TOPICS.forEach(t => {
    const band = QS.filter(q => q.mod === t.code);
    if (band.length < 12) return;
    let hit = 0;
    band.forEach(q => {
      const lens = q.choices.map(c => String(c).length);
      const max = Math.max(...lens);
      const winners = lens.filter(l => l === max).length;
      if (lens[0] === max) hit += 1 / winners;
    });
    const pct = hit / band.length;
    if (pct > 0.36) worst.push(t.code + ' ' + (pct * 100).toFixed(1) + '% of ' + band.length);
  });
  ok(worst.length === 0, 'no single topic scores above 36% on longest-option', worst.join('\n        '));
}

/* Position bias cannot exist — Bank.shuffleChoices randomises at runtime —
   but assert the stored convention holds so that stays true. */
ok(QS.every(q => q.a === 0), 'every stored key is at index 0');

/* ------------------------------------------- §D2, near-duplicate questions
   Compare BIGRAMS, not word sets. A unigram set cannot tell "increase by 15%"
   from "decrease by 15%" — same words, opposite question — so it reports
   false duplicates on exactly the pairs that make a good bank, and a
   threshold loose enough to survive that noise stops catching anything. Word
   ORDER carries the meaning, so pairs of adjacent words are the unit.

   Three verbatim copies were sitting between the warm-up bank and the main
   bank when this went in, which meant the "easier" tier was partly just the
   same questions again. */
{
  const norm = q => ((q.stem || '') + ' ' + (q.q || '')).toLowerCase()
    .replace(/\\[a-z]+/g, ' ').replace(/[^a-z0-9%$. ]/g, ' ').split(/\s+/).filter(Boolean);
  const grams = w => {
    const s = new Set();
    for (let i = 0; i + 1 < w.length; i++) s.add(w[i] + ' ' + w[i + 1]);
    return s;
  };
  const jaccard = (a, b) => {
    let inter = 0;
    a.forEach(x => { if (b.has(x)) inter++; });
    const uni = a.size + b.size - inter;
    return uni ? inter / uni : 0;
  };
  const prep = QS.map(q => ({ q, g: grams(norm(q)) }));
  const dupes = [];
  let compared = 0;
  for (let i = 0; i < prep.length; i++) {
    for (let j = i + 1; j < prep.length; j++) {
      if (prep[i].q.mod !== prep[j].q.mod) continue;   // cross-topic echoes are fine
      compared++;
      const sim = jaccard(prep[i].g, prep[j].g);
      /* 0.95 is near-verbatim. Legitimate template variants — same wording,
         different numbers or the opposite ask — measure 0.75 to 0.89, and
         those are good questions, not duplicates. */
      if (sim >= 0.95) {
        dupes.push(prep[i].q.id + ' / ' + prep[j].q.id + ' (' + sim.toFixed(2) + ') ' +
                   String(prep[i].q.q).slice(0, 52));
      }
    }
  }
  console.log('  question pairs compared for near-duplication: ' + compared);
  ok(dupes.length === 0, 'no two questions in a topic are near-verbatim copies (§D2)',
     dupes.slice(0, 12).join('\n        '));
}

/* ------------------------------------------------------- §D5, the working
   states the answer. `a: 0` is a convention, not a proof — nothing above
   would notice if a key quietly pointed at a distractor. Where the answer is
   a bare number or amount, the worked solution has to arrive at that same
   number, which ties the stored key to real arithmetic and doubles as a
   promise to the student that the explanation actually explains THIS answer.
   Prose answers are exempt: their numbers are incidental. */
{
  const BARE = /^-?\$?\d[\d,\s]*(?:\.\d+)?\s*(?:%|°|km\/h|m\/s|km|cm|mm|kg|mL|min|units|marks|m|g|t|L|h|s)?$/;
  const flat = s => String(s).replace(/[\s,]/g, '').replace(/[−–—]/g, '-');
  const orphans = [];
  let checked = 0;
  QS.forEach(q => {
    if (!q.choices) return;
    const key = String(q.choices[q.a]).trim();
    if (!BARE.test(key)) return;
    checked++;
    const num = flat(key.match(/-?\$?\d[\d,\s]*(?:\.\d+)?/)[0]);
    if (!flat(q.why || '').includes(num)) orphans.push(q.id + ' — key "' + key + '" never appears in the working');
  });
  console.log('  bare numeric keys cross-checked against their working: ' + checked);
  ok(orphans.length === 0, 'every numeric answer is reached by its own worked solution (§D5)',
     orphans.slice(0, 15).join('\n        '));
  ok(checked > 200, 'the cross-check covers a real share of the bank (' + checked + ' questions)');
}

/* ================================================ 3. notation round-trip */
head('3. Notation renderer round-trip (§8.1)');
const notationBad = [];
function checkNotation(src, where) {
  if (src == null) return;
  const s = String(src);
  const html = U.mathHtml(s);
  /* Unbalanced braces in the SOURCE are an authoring error. */
  const open = (s.match(/\{/g) || []).length, close = (s.match(/\}/g) || []).length;
  if (open !== close) notationBad.push(where + ': unbalanced braces');
  /* Any backslash command left in the output means the symbol table is missing
     it, or the command was misspelled. */
  const leftover = html.match(/\\[A-Za-z]+/g);
  if (leftover) notationBad.push(where + ': unrendered command ' + leftover.join(' '));
  /* No raw markup may reach the DOM: every < in the output must be a tag we
     generated ourselves. */
  const tags = html.match(/<\/?[a-z]+[^>]*>/g) || [];
  const allowed = /^<\/?(span|sup|sub)(\s+class="(frac|fnum|fden|sq|rad)")?>$/;
  tags.forEach(t => { if (!allowed.test(t)) notationBad.push(where + ': unexpected tag ' + t); });
  if (/<(?!\/?(span|sup|sub))/.test(html)) notationBad.push(where + ': raw < reached the output');
  if (/[{}]/.test(html)) notationBad.push(where + ': braces survived rendering');
}
QS.forEach(q => {
  checkNotation(q.q, q.id + '.q');
  checkNotation(q.stem, q.id + '.stem');
  checkNotation(q.why, q.id + '.why');
  q.choices.forEach((c, i) => checkNotation(c, q.id + '.choice' + i));
  if (q.table) {
    q.table.head.forEach((h, i) => checkNotation(h, q.id + '.thead' + i));
    q.table.rows.forEach((r, ri) => r.forEach((c, ci) => checkNotation(c, q.id + '.tr' + ri + 'c' + ci)));
  }
});
(MQ.CARDS || []).forEach(c => { checkNotation(c.front, c.id + '.front'); checkNotation(c.back, c.id + '.back'); });
(MQ.PAIR_SETS || []).forEach(s => s.pairs.forEach((p, i) => {
  checkNotation(p[0], s.id + '.pair' + i + 'a'); checkNotation(p[1], s.id + '.pair' + i + 'b');
}));
(MQ.REFERENCE || []).forEach(r => (r.sections || []).forEach((s, si) => {
  checkNotation(s.h, r.id + '.s' + si + '.h');
  checkNotation(s.text, r.id + '.s' + si + '.text');
  (s.items || []).forEach((it, i) => checkNotation(it, r.id + '.s' + si + '.item' + i));
  (s.head || []).forEach((h, i) => checkNotation(h, r.id + '.s' + si + '.head' + i));
  (s.rows || []).forEach((row, ri) => row.forEach((c, ci) => checkNotation(c, r.id + '.s' + si + '.r' + ri + 'c' + ci)));
}));
ok(notationBad.length === 0, notationBad.length + ' notation problems', notationBad.slice(0, 20).join('\n        '));
/* XSS: escaping must happen BEFORE substitution (§6.1). */
ok(U.mathHtml('<img src=x onerror=alert(1)>').indexOf('<img') < 0, 'renderer escapes HTML before substituting');
ok(U.mathHtml('\\frac{<b>}{2}').indexOf('<b>') < 0, 'renderer escapes inside \\frac arguments');

/* ================================================ 4. flashcards and pairs */
head('4. Flashcards, pairs, bosses');
const CARDS = MQ.CARDS || [];
const cardIds = new Set();
const cardBad = [];
CARDS.forEach(c => {
  if (!c.id || cardIds.has(c.id)) cardBad.push((c.id || '?') + ': duplicate or missing id');
  cardIds.add(c.id);
  if (!c.front || !c.back) cardBad.push(c.id + ': missing front or back');
  if (!codes.has(c.mod)) cardBad.push(c.id + ': unknown topic code ' + c.mod);
});
ok(cardBad.length === 0, cardBad.length + ' flashcard problems', cardBad.slice(0, 10).join('\n        '));
ok(CARDS.length >= 80, 'at least 80 flashcards (§4.4) — have ' + CARDS.length);

const pairBad = [];
(MQ.PAIR_SETS || []).forEach(s => {
  if (s.pairs.length < 6) pairBad.push(s.id + ': needs at least 6 pairs to deal a board');
  const lefts = new Set(s.pairs.map(p => p[0])), rights = new Set(s.pairs.map(p => p[1]));
  if (lefts.size !== s.pairs.length) pairBad.push(s.id + ': duplicate left-hand items');
  if (rights.size !== s.pairs.length) pairBad.push(s.id + ': duplicate right-hand items');
});
ok(pairBad.length === 0, pairBad.length + ' pair-set problems', pairBad.join('\n        '));

const bossBad = [];
(MQ.BOSSES || []).forEach(b => {
  if (!b.id || !b.nm || !b.gimmick) bossBad.push((b.id || '?') + ': incomplete');
  if (b.mods) b.mods.forEach(m => { if (!codes.has(m)) bossBad.push(b.id + ': unknown topic ' + m); });
  if (b.mods) {
    const pool = QS.filter(q => b.mods.indexOf(q.mod) >= 0).length;
    if (pool < 25) bossBad.push(b.id + ': only ' + pool + ' questions in its topics — needs 25+');
  }
});
ok(bossBad.length === 0, bossBad.length + ' boss problems', bossBad.join('\n        '));
ok((MQ.ACHIEVEMENTS || []).length >= 65, 'at least 65 achievements (§4.4) — have ' + (MQ.ACHIEVEMENTS || []).length);
const achIds = new Set();
const achBad = [];
(MQ.ACHIEVEMENTS || []).forEach(a => {
  if (achIds.has(a.id)) achBad.push(a.id + ': duplicate id');
  achIds.add(a.id);
  if (!a.stat && typeof a.fn !== 'function') achBad.push(a.id + ': needs a stat+at or an fn');
  if (a.stat && !(a.at > 0)) achBad.push(a.id + ': stat achievements need a positive threshold');
});
ok(achBad.length === 0, achBad.length + ' achievement problems', achBad.join('\n        '));

/* ====================================== 5. nothing unlocks on a fresh save */
head('5. Fresh save unlocks nothing (§8.1)');
ctx.localStorage.clear();
State.reset();
const freshUnlocks = State.checkAchievements();
ok(freshUnlocks.length === 0, 'no achievement unlocks on a fresh save',
   freshUnlocks.map(a => a.id).join(', '));
const st0 = State.achievementStats();
ok(st0.answered === 0 && st0.level === 1 && st0.coins === 0, 'fresh stats are zeroed');
ok(State.data.xp === 0 && State.level() === 1, 'fresh save is level 1 with 0 XP');

/* XP curve tuning (§7) — level 20 ≈ 87k, level 60 ≈ 1.42M. */
const cum20 = State.cumulativeXp(20), cum60 = State.cumulativeXp(60);
console.log('  cumulative XP: level 20 = ' + cum20.toLocaleString() + ', level 60 = ' + cum60.toLocaleString());
ok(cum20 > 84000 && cum20 < 90000, 'level 20 costs about 87,000 XP');
ok(cum60 > 1380000 && cum60 < 1460000, 'level 60 costs about 1.42M XP');
ok(State.TITLES.length === 60, '60 level titles');

/* =============================================== 6. money in cents (§6.4) */
head('6. Money as integer cents (§6.4)');
const moneyBad = [];
/* Every money string in the banks must round-trip through cents unchanged. */
QS.forEach(q => {
  const strs = [q.q, q.stem, q.why].concat(q.choices).filter(Boolean).join(' ');
  (strs.match(/\$[\d,]+\.\d{2}/g) || []).forEach(m => {
    const n = Number(m.replace(/[$,]/g, ''));
    const back = U.money(U.toCents(n));
    if (back !== m) moneyBad.push(q.id + ': ' + m + ' -> ' + back);
  });
});
ok(moneyBad.length === 0, moneyBad.length + ' money values drift through cents', moneyBad.slice(0, 12).join('\n        '));
ok(U.toCents(0.07 * 3) === 21, '0.07 × 3 lands on 21c, not 21.000000000000004');
ok(U.money(U.toCents(1234.5)) === '$1,234.50', 'money formats to the cent with separators');
/* The brief's own worked example (§4.2): $18,000 at 6% p.a. monthly, $350/month. */
const sched = Money.schedule(Money.c(18000), 0.06 / 12, Money.c(350), 4);
ok(sched.rows[0].interest === 9000, 'month 1 interest is $90.00');
ok(sched.rows[0].closing === 1774000, 'month 1 closing balance is $17,740.00');
ok(sched.rows[1].interest === 8870, 'month 2 interest is $88.70');
ok(sched.rows[2].closing === 1721609, 'month 3 closing balance is $17,216.09');
/* Rounding every period must differ from rounding once at the end (§6.4). */
const perPeriod = Money.compound(Money.c(10000), 0.075 / 12, 300);
const onceOnly = Money.compoundClosed(Money.c(10000), 0.075 / 12, 300);
warn(perPeriod !== onceOnly, 'per-period and end rounding differ over 25 years (they should, by cents)');
/* Tax table consistency. */
ok(Money.taxOn(18200) === 0, 'no tax at the threshold');
ok(Money.taxOn(45000) === 428800, 'tax at $45,000 is $4,288.00');
ok(Money.taxOn(135000) === 3128800, 'tax at $135,000 is $31,288.00');
ok(Money.taxOn(190000) === 5163800, 'tax at $190,000 is $51,638.00');
ok(Money.taxOn(62000) === 938800, 'tax at $62,000 is $9,388.00');

/* ===================================== 7. annuity tables match the formula */
head('7. Annuity tables (§4.3, §8.1)');
const A = MQ.ANNUITY;
const tableBad = [];
['fv', 'pv'].forEach(kind => {
  A[kind].forEach(row => {
    const n = row[0];
    A.rates.forEach((r, i) => {
      const stored = row[i + 1];
      const derived = kind === 'fv' ? Money.fvFactor(r, n) : Money.pvFactor(r, n);
      if (Math.abs(stored - derived) > 0.00005 + Math.abs(derived) * 1e-9) {
        tableBad.push(kind + ' n=' + n + ' r=' + r + ': stored ' + stored + ', derived ' + derived.toFixed(6));
      }
    });
  });
});
ok(tableBad.length === 0, tableBad.length + ' annuity factors drift from the formula', tableBad.slice(0, 10).join('\n        '));
ok(MQ.annuityFactor('fv', 10, 0.05) === 12.5779, 'FV lookup for 10 periods at 5%');
ok(MQ.annuityFactor('pv', 20, 0.06) === 11.4699, 'PV lookup for 20 periods at 6%');
ok(MQ.annuityFactor('fv', 13, 0.05) === null, 'a missing row returns null rather than a wrong number');

/* Every annuity factor quoted in a question must match the shipped table. */
const quoteBad = [];
QS.filter(q => q.mod === 'MS-F5').forEach(q => {
  const text = [q.stem, q.q, q.why].filter(Boolean).join(' ');
  const m = text.match(/factor[^.]*?(\d+\.\d{4})/i);
  if (!m) return;
  const val = Number(m[1]);
  const exists = ['fv', 'pv'].some(k => A[k].some(row => row.slice(1).some(v => Math.abs(v - val) < 0.00005)));
  if (!exists) quoteBad.push(q.id + ': quotes factor ' + val + ' which is not in either table');
});
ok(quoteBad.length === 0, quoteBad.length + ' quoted annuity factors are not in the tables', quoteBad.join('\n        '));

/* ================================== 8. network puzzles solved independently */
head('8. Network puzzles (§8.1)');
/* An independent critical-path implementation. Deliberately written a
   different way from js/core/net.js so a shared bug cannot hide. */
function independentCPM(activities) {
  const dur = {}, pre = {};
  activities.forEach(a => { dur[a.id] = a.dur; pre[a.id] = a.pre; });
  const memoEF = {};
  function ef(id, seen) {
    if (memoEF[id] != null) return memoEF[id];
    if (seen[id]) throw new Error('cycle at ' + id);
    seen[id] = 1;
    let start = 0;
    pre[id].forEach(p => { start = Math.max(start, ef(p, Object.assign({}, seen))); });
    return (memoEF[id] = start + dur[id]);
  }
  let total = 0;
  activities.forEach(a => { total = Math.max(total, ef(a.id, {})); });
  /* Longest path by exhaustive descent from every source. */
  const succ = {};
  activities.forEach(a => { succ[a.id] = []; });
  activities.forEach(a => a.pre.forEach(p => succ[p].push(a.id)));
  let bestPath = [], bestLen = -1;
  function walk(id, pathSoFar, len) {
    const p2 = pathSoFar.concat([id]), l2 = len + dur[id];
    if (!succ[id].length) {
      if (l2 > bestLen) { bestLen = l2; bestPath = p2; }
      return;
    }
    succ[id].forEach(s => walk(s, p2, l2));
  }
  activities.filter(a => !a.pre.length).forEach(a => walk(a.id, [], 0));
  return { total, path: bestPath, len: bestLen };
}
const projBad = [];
(MQ.PROJECTS || []).forEach(P => {
  const ids = new Set(P.activities.map(a => a.id));
  P.activities.forEach(a => a.pre.forEach(p => {
    if (!ids.has(p)) projBad.push(P.id + ': ' + a.id + ' depends on unknown ' + p);
  }));
  if (!P.activities.some(a => !a.pre.length)) projBad.push(P.id + ': no starting activity');
  let mine;
  try { mine = independentCPM(P.activities); }
  catch (e) { projBad.push(P.id + ': ' + e.message); return; }
  const theirs = Net.analyse(P.activities);
  if (theirs.error) { projBad.push(P.id + ': Net.analyse says ' + theirs.error); return; }
  if (theirs.duration !== mine.total) {
    projBad.push(P.id + ': duration ' + theirs.duration + ' vs independent ' + mine.total);
  }
  /* The reported critical path must be contiguous, start to finish, all zero
     float, and as long as the project itself. */
  let len = 0;
  theirs.critical.forEach(id => { len += theirs.nodes[id].dur; });
  if (len !== theirs.duration) projBad.push(P.id + ': critical path length ' + len + ' != duration ' + theirs.duration);
  theirs.critical.forEach(id => {
    if (theirs.nodes[id].float !== 0) projBad.push(P.id + ': ' + id + ' on critical path with float ' + theirs.nodes[id].float);
  });
  for (let i = 1; i < theirs.critical.length; i++) {
    const prev = theirs.critical[i - 1], cur = theirs.critical[i];
    if (theirs.nodes[cur].pre.indexOf(prev) < 0) projBad.push(P.id + ': critical path jumps ' + prev + '->' + cur);
  }
  /* Every float must be non-negative, and at least one activity must have slack
     or the puzzle teaches nothing about float. */
  Object.keys(theirs.nodes).forEach(id => {
    if (theirs.nodes[id].float < 0) projBad.push(P.id + ': negative float at ' + id);
  });
  if (!Object.keys(theirs.nodes).some(id => theirs.nodes[id].float > 0)) {
    projBad.push(P.id + ': every activity is critical — no float to find');
  }
});
ok(projBad.length === 0, projBad.length + ' project-network problems', projBad.slice(0, 15).join('\n        '));
ok((MQ.PROJECTS || []).length >= 10, 'at least 10 network puzzles (§4.4) — have ' + (MQ.PROJECTS || []).length);

/* Prim and Kruskal must agree on total weight, and both must span. */
const graphBad = [];
(MQ.GRAPHS || []).forEach(G => {
  const ids = new Set(G.nodes.map(n => n.id));
  G.edges.forEach(e => {
    if (!ids.has(e.a) || !ids.has(e.b)) graphBad.push(G.id + ': edge ' + e.a + '-' + e.b + ' references an unknown node');
    if (!(e.w > 0)) graphBad.push(G.id + ': edge ' + e.a + '-' + e.b + ' needs a positive weight');
  });
  if (!Net.connected(G.nodes, G.edges)) graphBad.push(G.id + ': graph is not connected');
  const p = Net.prim(G.nodes, G.edges), k = Net.kruskal(G.nodes, G.edges);
  if (p.total !== k.total) graphBad.push(G.id + ": Prim total " + p.total + " != Kruskal total " + k.total);
  if (p.edges.length !== G.nodes.length - 1) graphBad.push(G.id + ': Prim chose ' + p.edges.length + ' edges, needs ' + (G.nodes.length - 1));
  if (k.edges.length !== G.nodes.length - 1) graphBad.push(G.id + ': Kruskal chose ' + k.edges.length + ' edges');
  if (G.shortest) {
    const s = Net.shortest(G.nodes, G.edges, G.shortest.from, G.shortest.to);
    if (!isFinite(s.total)) graphBad.push(G.id + ': no path from ' + G.shortest.from + ' to ' + G.shortest.to);
    /* The reported path's weights must add to the reported total. */
    let sum = 0;
    for (let i = 1; i < s.path.length; i++) {
      const e = G.edges.find(x => (x.a === s.path[i - 1] && x.b === s.path[i]) || (x.b === s.path[i - 1] && x.a === s.path[i]));
      if (!e) { graphBad.push(G.id + ': shortest path uses a non-existent edge'); break; }
      sum += e.w;
    }
    if (sum !== s.total) graphBad.push(G.id + ': shortest path sums to ' + sum + ' not ' + s.total);
  }
});
ok(graphBad.length === 0, graphBad.length + ' graph problems', graphBad.slice(0, 12).join('\n        '));

/* ============================ 9. generators: 500 samples each (§8.1, §9.10) */
head('9. Procedural generators — 500 samples each (§9.9, §9.10)');
ok(Calc.GENS.length >= 40, 'at least 40 generators (§4.4) — have ' + Calc.GENS.length);
const SAMPLES = 500;
const genBad = [];
const genIds = new Set();
Calc.GENS.forEach(gen => {
  if (genIds.has(gen.id)) genBad.push(gen.id + ': duplicate generator id');
  genIds.add(gen.id);
  if (!codes.has(gen.mod)) genBad.push(gen.id + ': unknown topic code ' + gen.mod);
  if (!subsByCode[gen.mod] || !subsByCode[gen.mod].has(gen.topic)) {
    genBad.push(gen.id + ': sub-topic "' + gen.topic + '" not listed under ' + gen.mod);
  }
  const c = gen.contract;
  if (!c) { genBad.push(gen.id + ': no difficulty contract (§9.10)'); return; }
  if (!(c.steps >= 1)) genBad.push(gen.id + ': contract needs a step count');
  if (!c.mag) genBad.push(gen.id + ': contract needs a magnitude note');
  if (!c.answer) genBad.push(gen.id + ': contract needs an answer shape');
  if (typeof c.calculator !== 'boolean') genBad.push(gen.id + ': contract must say whether a calculator is assumed');
  if (!Array.isArray(c.range)) genBad.push(gen.id + ': contract needs an answer range');

  let outOfRange = 0, notFinite = 0, wrongShape = 0, noWhy = 0, unrendered = 0, wrongUnits = 0;
  const distinct = new Set();
  for (let s = 0; s < SAMPLES; s++) {
    let item;
    try { item = Calc.make(gen, 'v|' + gen.id + '|' + s); }
    catch (e) { genBad.push(gen.id + ' threw on sample ' + s + ': ' + e.message); break; }

    /* The answer must exist, be finite, and land inside the declared range. */
    if (typeof item.answer !== 'number' || !isFinite(item.answer)) { notFinite++; continue; }
    if (c.range && (item.answer < c.range[0] - 1e-9 || item.answer > c.range[1] + 1e-9)) outOfRange++;

    /* The answer shape must match the contract. */
    if (c.answer === 'integer' && Math.abs(item.answer - Math.round(item.answer)) > 1e-9) wrongShape++;
    if (c.answer === 'money' && Math.abs(item.answer * 100 - Math.round(item.answer * 100)) > 1e-6) wrongShape++;

    if (!item.why || String(item.why).length < 12) noWhy++;
    if (!item.q || String(item.q).length < 8) noWhy++;

    /* Same renderer round-trip as the static banks. */
    [item.q, item.stem, item.why].filter(Boolean).forEach(str => {
      const html = U.mathHtml(String(str));
      if (/\\[A-Za-z]+/.test(html) || /[{}]/.test(html)) unrendered++;
    });
    if (item.units && !/^[A-Za-z0-9^%$/ .]+$/.test(item.units)) wrongUnits++;

    /* Answers must be recoverable by U.numClose from their own printed form —
       this is what stops a generator producing an unmarkable answer. */
    if (s < 40) {
      const printed = c.answer === 'money' ? U.money$(item.answer).replace(/[$,]/g, '') : String(U.round(item.answer, 6));
      if (!U.numClose(printed, item.answer, item.tol)) {
        genBad.push(gen.id + ': its own answer ' + printed + ' fails its own tolerance check');
      }
    }
    distinct.add(String(U.round(item.answer, 6)) + '|' + String(item.q) + '|' + String(item.stem || ''));
    if (gen.verify && !gen.verify(item)) genBad.push(gen.id + ': verify() rejected sample ' + s);
  }
  if (notFinite) genBad.push(gen.id + ': ' + notFinite + '/' + SAMPLES + ' answers not finite');
  if (outOfRange) genBad.push(gen.id + ': ' + outOfRange + '/' + SAMPLES + ' answers outside declared range [' + c.range + ']');
  if (wrongShape) genBad.push(gen.id + ': ' + wrongShape + '/' + SAMPLES + ' answers do not match shape "' + c.answer + '"');
  if (noWhy) genBad.push(gen.id + ': ' + noWhy + ' samples missing a question or worked explanation');
  if (unrendered) genBad.push(gen.id + ': ' + unrendered + ' samples leave unrendered notation');
  if (wrongUnits) genBad.push(gen.id + ': ' + wrongUnits + ' samples have malformed units');
  /* A generator that produces fewer than 20 distinct problems in 500 draws is
     not really procedural. */
  if (distinct.size < 20) genBad.push(gen.id + ': only ' + distinct.size + ' distinct problems in ' + SAMPLES + ' draws');
});
ok(genBad.length === 0, genBad.length + ' generator problems', genBad.slice(0, 25).join('\n        '));

/* Seeded generation must be reproducible — the daily challenge depends on it. */
const g0 = Calc.GENS[0];
const s1 = Calc.make(g0, 'same'), s2 = Calc.make(g0, 'same');
ok(s1.q === s2.q && s1.answer === s2.answer, 'the same seed produces the same problem');

/* ============================================ 10. shop and economy sanity */
head('10. Shop and economy');
const SHOP = MQ.SHOP;
const shopBad = [];
ok(SHOP.themes.length === 10, '10 themes (§7) — have ' + SHOP.themes.length);
ok(SHOP.avatars.length === 22, '22 avatars (§7) — have ' + SHOP.avatars.length);
ok(SHOP.powerups.length === 7, '7 power-ups (§7) — have ' + SHOP.powerups.length);
ok(SHOP.crates.length === 3, '3 crate tiers (§7) — have ' + SHOP.crates.length);
ok(SHOP.tickets.length === 3 && SHOP.tickets.map(t => t.mins).join() === '5,15,30', 'arcade tickets are 5/15/30 minutes');
SHOP.powerups.forEach(p => {
  if (!State.POWERUPS[p.k]) shopBad.push('shop sells unknown power-up ' + p.k);
  if (p.bulkCost >= p.cost * p.bulk) shopBad.push(p.k + ': bulk pack is not cheaper per unit');
});
/* Every theme in the shop must have a stylesheet block, and vice versa. */
const css = fs.readFileSync(path.join(ROOT, 'css/styles.css'), 'utf8');
SHOP.themes.forEach(t => {
  const has = t.id === 'ledger'
    ? /:root,\s*\[data-theme="ledger"\]/.test(css)
    : css.indexOf('[data-theme="' + t.id + '"]') >= 0;
  if (!has) shopBad.push('theme ' + t.id + ' has no block in styles.css');
});
(css.match(/\[data-theme="([a-z]+)"\]/g) || []).forEach(m => {
  const id = m.match(/"([a-z]+)"/)[1];
  if (!SHOP.themes.some(t => t.id === id)) shopBad.push('styles.css defines theme ' + id + ' which the shop does not sell');
});
/* The default theme and avatar must be free, or a fresh save owns something it
   never bought. */
ok(SHOP.themes[0].cost === 0 && SHOP.themes[0].id === 'ledger', 'the default theme is free');
ok(SHOP.avatars[0].cost === 0 && SHOP.avatars[0].g === '🎓', 'the default avatar is free');
SHOP.crates.forEach(cr => {
  const total = cr.table.reduce((a, r) => a + r[1], 0);
  if (total !== 100) shopBad.push(cr.id + ': roll weights sum to ' + total + ', not 100');
  cr.table.forEach(r => {
    if (r[0] !== 'coins' && !State.POWERUPS[r[0]]) shopBad.push(cr.id + ': rolls unknown item ' + r[0]);
  });
});
ok(shopBad.length === 0, shopBad.length + ' shop problems', shopBad.join('\n        '));

/* --------------------------------------- §I, effort per purchase
   Prices are meaningless as numbers. "1,800 Credits" says nothing about
   whether a theme is a nice reward at the end of a week or a wall, and the
   only way to find out has been for a student to grind into it. So state the
   model, print the table, and bound it.

   The model is one honest Topic Drill: 15 questions, 80% correct, about 20
   seconds a question including reading the worked solution. That pays
   round(12 × 6) = 72 Credits for roughly five minutes — a deliberately
   CONSERVATIVE figure, since the bespoke modes pay two to three times as
   much per minute. If the numbers are comfortable against Rapid Fire they
   are comfortable everywhere.

   I have NOT retuned the economy. The reference app's rebalance was a
   response to their own student saying it felt slow; this bank is a
   different size and this student has not said that. The table exists so
   that if it ever does feel slow, the conversation starts from a number. */
{
  const PER_RUN_CREDITS = Math.round(15 * 0.8) * 6;      // 72
  const RUN_MINUTES = 5;
  const PER_HOUR = PER_RUN_CREDITS * (60 / RUN_MINUTES); // 864
  console.log('  model: one 15-question drill at 80% = ' + PER_RUN_CREDITS +
              ' Credits per ' + RUN_MINUTES + ' min (' + PER_HOUR + '/hour, the slowest mode)');

  const items = []
    .concat(SHOP.powerups.map(p => ({ what: 'power-up ' + p.k, cost: p.cost, lv: p.lv, kind: 'powerup' })))
    .concat(SHOP.themes.filter(t => t.cost > 0).map(t => ({ what: 'theme ' + t.id, cost: t.cost, lv: t.lv, kind: 'theme' })))
    .concat(SHOP.crates.map(c => ({ what: 'crate ' + c.id, cost: c.cost, lv: c.lv, kind: 'crate' })))
    .concat(SHOP.tickets.map(t => ({ what: 'ticket ' + t.mins + 'min', cost: t.cost, lv: 1, kind: 'ticket' })))
    .concat([{ what: 'avatar (dearest)', cost: Math.max(...SHOP.avatars.map(a => a.cost)), lv: 1, kind: 'avatar' }]);

  items.forEach(it => { it.runs = it.cost / PER_RUN_CREDITS; it.hours = it.cost / PER_HOUR; });
  items.sort((a, b) => a.hours - b.hours);
  items.forEach(it => {
    console.log('    ' + it.what.padEnd(20) + String(it.cost).padStart(5) + ' cr  ' +
                it.runs.toFixed(1).padStart(5) + ' drills  ' + it.hours.toFixed(2).padStart(5) + ' h');
  });

  const dearest = items[items.length - 1];
  const cheapest = items[0];
  ok(cheapest.hours <= 0.25,
     'something is buyable inside a quarter hour, so the shop is not a distant promise (' +
     cheapest.what + ' at ' + cheapest.hours.toFixed(2) + ' h)');
  ok(dearest.hours <= 4,
     'nothing costs more than four hours of the SLOWEST mode (' + dearest.what + ' at ' +
     dearest.hours.toFixed(2) + ' h)');

  const powerups = items.filter(i => i.kind === 'powerup');
  ok(Math.max(...powerups.map(p => p.hours)) <= 0.6,
     'every power-up is inside about half an hour, so they are consumable rather than hoarded (worst ' +
     Math.max(...powerups.map(p => p.hours)).toFixed(2) + ' h)');

  /* The level gate and the price must not be two separate walls. Reaching a
     level earns Credits on the way, so by the time an item unlocks it should
     already be affordable from what that climb paid — otherwise the student
     hits the unlock, is told "not enough Credits", and grinds a second time
     for something they already qualified for.

     The gate being the BINDING constraint is fine and intended: a level-30
     theme is a reward for reaching level 30, and its price is a formality by
     then. What must never happen is the reverse. */
  const doubleWall = [];
  const xpPerRun = 12 * 10 + 60;                       // same run, XP side
  items.forEach(it => {
    if (it.lv <= 1 || !State.cumulativeXp) return;
    const runsToLevel = State.cumulativeXp(it.lv) / xpPerRun;
    const creditsByThen = runsToLevel * PER_RUN_CREDITS;
    it.share = it.cost / creditsByThen;
    /* Measured in TIME, not as a ratio. At level 2 a student has earned about
       50 Credits in total, so any price at all is several times that and a
       ratio test just fails the whole early game. What actually matters is
       how long the wait is: a shortfall of 250 Credits is twenty minutes, and
       twenty minutes of wanting something is a reward loop, not a wall. */
    it.shortfallRuns = Math.max(0, (it.cost - creditsByThen) / PER_RUN_CREDITS);
    if (it.shortfallRuns > 6) {
      doubleWall.push(it.what + ': unlocks at level ' + it.lv + ' having earned ~' +
                      Math.round(creditsByThen) + ' cr, but costs ' + it.cost +
                      ' — ' + it.shortfallRuns.toFixed(1) + ' more drills after unlocking');
    }
  });
  const worstWait = Math.max(0, ...items.map(i => i.shortfallRuns || 0));
  console.log('  longest wait between an item unlocking and affording it: ' +
              worstWait.toFixed(1) + ' drills (~' + Math.round(worstWait * RUN_MINUTES) + ' min)');
  ok(doubleWall.length === 0,
     'unlocking an item is never followed by more than half an hour of saving for it',
     doubleWall.join('\n        '));

  /* And the shop must stay worth visiting: if everything is loose change by
     mid-game there is nothing to save for. */
  const gated = items.filter(i => i.lv > 1 && i.share != null);
  ok(gated.some(i => i.share >= 0.02),
     'at least one item still costs something real at the level it unlocks (dearest is ' +
     Math.round(Math.max(...gated.map(i => i.share)) * 100) + '% of Credits earned by then)');
}

/* §D4 — content must be discovered, not hand-listed, and a shared bank must be
   APPENDED to. A data file that assigns `window.MQ.CARDS = [...]` outright
   silently erases anything an earlier-loading file put there: nothing throws,
   no test fails, the deck is simply smaller. Every shared bank uses the
   `(existing || []).concat([...])` idiom, and every data file must be wired
   into both index.html and the precache — a file nobody loads is invisible,
   and a file nobody caches breaks offline. */
{
  const dataDir = path.join(ROOT, 'js/data');
  const files = fs.readdirSync(dataDir).filter(f => f.endsWith('.js'));
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const swSrc = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const unloaded = [], uncached = [], clobbers = [];
  files.forEach(f => {
    const rel = 'js/data/' + f;
    if (html.indexOf(rel) < 0) unloaded.push(rel + ' is not loaded by index.html');
    if (swSrc.indexOf("'" + rel + "'") < 0) uncached.push(rel + ' is not precached');
    const src = fs.readFileSync(path.join(dataDir, f), 'utf8');
    const m = src.match(/^window\.MQ\.([A-Z_]+)\s*=\s*\[/m);
    if (m) clobbers.push(rel + ' assigns MQ.' + m[1] + ' outright instead of appending to it');
  });
  ok(unloaded.length === 0, 'every data file is loaded by index.html', unloaded.join('\n        '));
  ok(uncached.length === 0, 'every data file is in the precache', uncached.join('\n        '));
  ok(clobbers.length === 0, 'no data file overwrites a shared bank (§D4)', clobbers.join('\n        '));
  console.log('  ' + files.length + ' data files, all loaded, precached and appending');
}

/* §H2 — a hover rule that merely repeats the base background is a no-op for
   plain buttons but outranks the variant class on specificity, so it repaints
   .btn.pri flat while the text keeps its dark on-accent colour: dark on dark,
   on every primary button, and on touch it sticks after a tap. This app is
   touch-first and has no such rule; the check is here so adding one is a
   deliberate act rather than an accident. Hover should add lift, not paint. */
{
  const hoverPaint = [];
  const cssAll = fs.readFileSync(path.join(ROOT, 'css/styles.css'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = cssAll.match(/[^{}]+\{[^{}]*\}/g) || [];
  rules.forEach(r => {
    const sel = r.slice(0, r.indexOf('{'));
    if (!/:hover/.test(sel) || !/\.btn/.test(sel)) return;
    const body = r.slice(r.indexOf('{') + 1);
    if (/(^|;)\s*background(-color)?\s*:/.test(body) || /(^|;)\s*color\s*:/.test(body)) {
      hoverPaint.push(sel.trim() + ' repaints instead of lifting');
    }
  });
  ok(hoverPaint.length === 0,
     'no :hover rule repaints a button background or text colour (§H2)',
     hoverPaint.join('\n        '));
}

/* ======================================= 11. anti-farm gates are in place */
head('11. Anti-farm gates (§9.5)');
const uiSrc = fs.readFileSync(path.join(ROOT, 'js/core/ui.js'), 'utf8');
ok(/MIN_BONUS_ACCURACY\s*=\s*0\.5/.test(uiSrc), 'the completion-bonus accuracy gate is 50%');
ok(/MIN_READ_MS\s*=\s*1200/.test(uiSrc), 'the minimum read time is 1,200 ms');
ok(/bonus\s*=\s*0/.test(uiSrc), 'the bonus is withheld entirely below the accuracy gate');
ok(/Math\.max\(0,\s*p\.xp\s*-/.test(uiSrc), 'wrong answers subtract from the run pool, floored at zero');
ok(!/xp\s*=\s*Math\.max\(\s*\d{2,}/.test(uiSrc), 'there is no XP floor');
/* No game mode may call State.addXP directly — everything goes through award. */
const gameFiles = fs.existsSync(path.join(ROOT, 'js/games'))
  ? fs.readdirSync(path.join(ROOT, 'js/games')).map(f => 'js/games/' + f) : [];
const bypass = [];
/* Strip comments first: these files DOCUMENT the rule ("no UI.award() in this
   file"), and a naive scan flags the prose that explains the constraint. */
const stripComments = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
gameFiles.forEach(rel => {
  const src = stripComments(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
  if (/State\.addXP\s*\(/.test(src)) bypass.push(rel + ' calls State.addXP directly');
  if (/State\.addCoins\s*\(/.test(src) && !/arcade/.test(rel)) bypass.push(rel + ' calls State.addCoins directly');
  /* §9.11 — arcade files must never call award() at all. */
  if (/arcade-/.test(rel) && /UI\.award\s*\(/.test(src)) bypass.push(rel + ' calls UI.award — the arcade must pay nothing');
});
ok(bypass.length === 0, bypass.length + ' modes bypass the reward pipeline', bypass.join('\n        '));

/* ============================================ 12. service worker precache */
head('12. Service worker precache (§11)');
const swPath = path.join(ROOT, 'sw.js');
if (!fs.existsSync(swPath)) {
  ok(false, 'sw.js exists');
} else {
  const sw = fs.readFileSync(swPath, 'utf8');
  const m = sw.match(/PRECACHE\s*=\s*\[([\s\S]*?)\]/);
  ok(!!m, 'sw.js declares a PRECACHE array');
  ok(/CACHE\s*=\s*['"][^'"]+['"]/.test(sw), 'sw.js declares a versioned CACHE name');

  /* §E1 — a precached file changed without the version being bumped. Every
     installed student keeps serving the old code, the fix in that commit can
     never reach them, and nothing looks wrong: a dev reload goes to the
     network, so the bug exists only for the people who already have the app.
     Recompute the fingerprint rather than trusting the developer to remember. */
  const { fingerprint } = require('./fingerprint.js');
  const wantFp = fingerprint(sw);
  const haveFp = (sw.match(/PRECACHE_FINGERPRINT\s*=\s*'([^']*)'/) || [])[1];
  ok(!!haveFp, 'sw.js records a PRECACHE_FINGERPRINT');
  ok(wantFp === haveFp,
     'the precached files match the version they were fingerprinted at (§E1)',
     'recorded ' + haveFp + ', actual ' + wantFp +
     '\n        a precached file changed since the last bump — run: node tests/fingerprint.js');

  /* §E2/§E3/§E6 — the update chain. Each of these is a silent failure: the
     app keeps working, it just quietly serves last week's build. */
  const appSrc = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  const cacheName = (sw.match(/CACHE\s*=\s*['"]([^'"]+)['"]/) || [])[1];
  const buildName = (appSrc.match(/MQ\.BUILD\s*=\s*['"]([^'"]+)['"]/) || [])[1];
  ok(!!buildName, 'app.js declares MQ.BUILD so Settings can show the running build');
  ok(cacheName === buildName,
     'the build name matches the service worker cache (' + buildName + ' vs ' + cacheName + ')');
  ok(/updateViaCache:\s*'none'/.test(appSrc),
     'the worker is registered with updateViaCache:none, or sw.js itself can be a day stale (§E3)');
  ok(/if \(reg\.waiting\)/.test(appSrc) && appSrc.indexOf('if (reg.waiting)') < appSrc.indexOf('reg.update()'),
     'reg.waiting is checked BEFORE update(), so an already-downloaded version is not missed (§E2)');
  ok(/visibilitychange/.test(appSrc) && /30 \* 60 \* 1000/.test(appSrc),
     'a resumed install re-checks for updates, throttled to half an hour (§E7)');
  ok(/MQ\.forceRefresh\s*=/.test(appSrc) && /caches\.delete/.test(appSrc) && /unregister\(\)/.test(appSrc),
     'a force refresh exists that drops caches and unregisters workers (§E5)');
  ok(!/localStorage\.clear|removeItem/.test(appSrc.slice(appSrc.indexOf('MQ.forceRefresh'))),
     'force refresh does not touch the save — it clears caches only');
  const setSrc = fs.readFileSync(path.join(ROOT, 'js/screens/settings.js'), 'utf8');
  ok(/MQ\.BUILD/.test(setSrc) && /Force refresh/.test(setSrc),
     'Settings shows the build and offers the refresh (§E6)');
  if (m) {
    const listed = (m[1].match(/'[^']+'|"[^"]+"/g) || []).map(s => s.slice(1, -1));
    /* Everything listed must exist on disk. */
    const missing = listed.filter(f => f !== './' && !fs.existsSync(path.join(ROOT, f)));
    ok(missing.length === 0, 'every precached file exists on disk', missing.join(', '));

    /* Everything index.html loads must be precached, or offline breaks. */
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const refs = [];
    (html.match(/src="([^"]+)"/g) || []).forEach(s => refs.push(s.slice(5, -1)));
    (html.match(/href="([^"]+)"/g) || []).forEach(s => {
      const h = s.slice(6, -1);
      if (!/^#|^http/.test(h)) refs.push(h);
    });
    const notCached = refs.filter(r => listed.indexOf(r) < 0);
    ok(notCached.length === 0, 'every file index.html references is precached', notCached.join(', '));

    /* And every app file on disk must be referenced, or it is dead code. */
    const onDisk = [];
    ['js/core', 'js/data', 'js/games', 'js/screens'].forEach(dir => {
      fs.readdirSync(path.join(ROOT, dir)).forEach(f => { if (f.endsWith('.js')) onDisk.push(dir + '/' + f); });
    });
    onDisk.push('js/app.js');
    const orphans = onDisk.filter(f => html.indexOf(f) < 0);
    ok(orphans.length === 0, 'no app file is missing from index.html', orphans.join(', '));
  }
  ok(/manifest\.webmanifest/.test(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')), 'index.html links the manifest');
}
/* Relative start_url/scope so the app works from a GitHub Pages subpath (§2). */
const manPath = path.join(ROOT, 'manifest.webmanifest');
if (fs.existsSync(manPath)) {
  const man = JSON.parse(fs.readFileSync(manPath, 'utf8'));
  ok(man.start_url && !man.start_url.startsWith('/'), 'manifest start_url is relative (subpath-safe)');
  ok(man.scope && !man.scope.startsWith('/'), 'manifest scope is relative (subpath-safe)');
  ok(Array.isArray(man.icons) && man.icons.length >= 2, 'manifest declares at least two icons');
  man.icons.forEach(i => {
    ok(fs.existsSync(path.join(ROOT, i.src)), 'icon exists: ' + i.src);
  });
} else ok(false, 'manifest.webmanifest exists');

/* ============================================ 13. CSS guards (§9.1, §9.2) */
head('13. Stylesheet guards (§9.1, §9.2)');
ok(/\[hidden\]\s*\{\s*display:\s*none\s*!important/.test(css), '[hidden] beats every later display rule (§9.1)');
const hiddenAt = css.indexOf('[hidden]'), modalAt = css.indexOf('.modal-root');
ok(hiddenAt >= 0 && hiddenAt < modalAt, 'the [hidden] rule comes before .modal-root in source order');
ok(/\.gshell\s*>\s*\*\s*\{[^}]*min-width:\s*0/.test(css), '.gshell children get min-width:0 (§9.2)');
ok(/\.tblwrap\s*\{[^}]*overflow-x:\s*auto/.test(css), 'wide tables scroll inside their own wrapper (§9.2)');
ok(/body\s*\{[^}]*overflow-x:\s*hidden/.test(css), 'the page body never scrolls sideways');
ok(/prefers-reduced-motion/.test(css), 'the stylesheet respects prefers-reduced-motion (§12)');

/* §9.3 — the controllerchange guard must be in place. */
const appSrc = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
ok(/hadController\s*=\s*!!navigator\.serviceWorker\.controller/.test(appSrc), 'app.js captures hadController before registering (§9.3)');
ok(appSrc.indexOf('hadController') < appSrc.indexOf('serviceWorker.register'), 'hadController is captured BEFORE register() is called');
/* The first claim is ignored and the flag then LATCHES, so the next
   controllerchange in the same session is treated as a real update. A plain
   `if (!hadController) return;` reads correct and is not: a session that
   started uncontrolled would suppress every update until the app was closed
   (§E4). tests/update.js is what proves it end to end; this just keeps the
   two halves from being separated by a later edit. */
ok(/if\s*\(!hadController\)\s*\{[\s\S]{0,200}?hadController\s*=\s*true;[\s\S]{0,200}?return;/.test(appSrc),
   'controllerchange is ignored on the first claim and latches for the next (§9.3, §E4)');
/* §9.4 — both flush events. */
ok(/visibilitychange/.test(appSrc) && /pagehide/.test(appSrc), 'State.flush() is wired to visibilitychange and pagehide (§9.4)');

/* ------------------------------------------------------------------ done */
console.log('\n' + '─'.repeat(60));
console.log(fails === 0 ? 'PASS — ' + checks + ' checks' + (warns ? ', ' + warns + ' warnings' : '')
                        : 'FAIL — ' + fails + ' of ' + checks + ' checks failed');
process.exit(fails === 0 ? 0 : 1);
