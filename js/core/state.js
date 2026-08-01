/* ============================================================================
   state.js — the save file and every rule that touches it.
   localStorage, debounced write + explicit flush (§9.4 — the flush is not
   optional; mobile reclaims backgrounded tabs mid-write).
   Namespace: window.MQ.State
   ========================================================================== */
window.MQ = window.MQ || {};
(function () {
  'use strict';
  var U = window.MQ.U;
  var KEY = 'numbercrunch.save.v1';
  var State = {};
  var d = null, timer = 0, listeners = [];

  State.MAX_LEVEL = 60;
  State.SRS_INTERVALS = [1, 2, 4, 8, 16];          // 5-box Leitner (§7)

  /* ------------------------------------------------------ level titles (§12) */
  var TITLES = [
    'Enrolled', 'Pencil Case', 'Rounding Up', 'Unit Aware', 'Substituter',
    'Formula Reader', 'Timetable Literate', 'Payslip Reader', 'Gross Earner', 'Net Earner',
    'Budget Keeper', 'GST Inclusive', 'Tally Marker', 'Frequency Filler', 'Mean Spirited',
    'Median Finder', 'Quartile Cutter', 'Box Plotter', 'Outlier Spotter', 'Data Analyst',
    'Sample Spacer', 'Tree Diagrammer', 'Complement Taker', 'Odds Reader', 'Expected Value',
    'Simple Interest', 'Compounder', 'Appreciator', 'Straight-Liner', 'Declining Balance',
    'Dividend Collector', 'Inflation Adjusted', 'Table Reader', 'Present Value', 'Future Value',
    'Annuitant', 'Superannuated', 'Amortiser', 'Refinancer', 'Debt Free',
    'Right Triangle', 'Sine Ruler', 'Cosine Ruler', 'Area Ruler', 'Bearing Taker',
    'Radial Surveyor', 'Ambiguous Case', 'Scale Drawer', 'Rate Setter', 'Unit Converter',
    'Fuel Efficient', 'Correlator', 'Least Squares', 'Extrapolation Sceptic', 'Z-Scorer',
    'Empirical Ruler', 'Quality Controller', 'Spanning Tree', 'Critical Path', 'Band Six'
  ];
  State.TITLES = TITLES;
  State.levelTitle = function (lv) { return TITLES[U.clamp((lv | 0) - 1, 0, TITLES.length - 1)]; };

  /* XP to go from level n to n+1. Tuned in the reference app; §7 says do not
     soften it. Level 20 ≈ 87k cumulative, level 60 ≈ 1.42M. */
  State.xpNeeded = function (n) { return Math.round(130 * Math.pow(n, 1.5)); };
  State.levelFromXp = function (total) {
    var lv = 1, left = total;
    while (lv < State.MAX_LEVEL && left >= State.xpNeeded(lv)) { left -= State.xpNeeded(lv); lv++; }
    return { level: lv, into: left, need: lv >= State.MAX_LEVEL ? 0 : State.xpNeeded(lv) };
  };
  State.cumulativeXp = function (level) {
    var t = 0;
    for (var i = 1; i < level; i++) t += State.xpNeeded(i);
    return t;
  };

  /* --------------------------------------------------------------- defaults */
  function fresh() {
    return {
      v: 1,
      created: U.dayKey(),
      name: 'Student',
      avatar: '🎓',
      theme: 'ledger',
      difficulty: 'standard',
      qtier: 'mixed',                              // which questions you see (§ tier)
      sfx: true, fx: true, vol: 0.5, kbd: true,
      motion: true,                                // false = reduce animation (§G4)
      xp: 0, coins: 0, ascensions: 0,
      streak: { count: 0, last: null, best: 0 },
      stats: {
        answered: 0, correct: 0, wrong: 0, runs: 0, bestStreak: 0, playSecs: 0,
        xpEarned: 0, coinsEarned: 0, coinsSpent: 0, cardsReviewed: 0, cardsPaid: 0,
        bossWins: 0, perfect: 0, cratesOpened: 0, crunchSolved: 0, chainsDone: 0,
        pathsSolved: 0, labsPassed: 0, tablesRead: 0, pairsCleared: 0, daysActive: 1,
        fastest: 0, questsDone: 0, dailiesDone: 0, gamesFinished: 0,
        sheetRuns: 0                              // runs where the sheet was opened (§C3)
      },
      topics: {},                                  // code -> {seen, right}
      q: {},                                       // question id -> {s, r, w, lw}
      modes: {},                                   // mode key -> {plays, best, last}
      cards: {},                                   // card id -> {box, due, paid}
      pow: { fifty: 1, skip: 1, freeze: 0, buffer: 0, boost: 0, insight: 0, adrenaline: 0 },
      themes: ['ledger'],
      avatars: ['🎓'],
      ach: {},                                     // id -> dayKey unlocked
      daily: { day: null, prog: 0, claimed: false },
      weekly: { week: null, base: null, claimed: [] },
      bosses: {},                                  // boss id -> true
      hi: {},                                      // arcade high scores
      ticket: { until: 0, game: null },
      seen: {}                                     // one-off tutorial flags
    };
  }

  /* Merge a loaded save over defaults so new fields appear on old saves. */
  function hydrate(raw) {
    var base = fresh();
    if (!raw || typeof raw !== 'object') return base;
    Object.keys(base).forEach(function (k) {
      if (raw[k] == null) return;
      if (typeof base[k] === 'object' && !Array.isArray(base[k]) && typeof raw[k] === 'object') {
        var merged = {};
        Object.keys(base[k]).forEach(function (kk) { merged[kk] = base[k][kk]; });
        Object.keys(raw[k]).forEach(function (kk) { merged[kk] = raw[k][kk]; });
        base[k] = merged;
      } else base[k] = raw[k];
    });
    return base;
  }

  /* -------------------------------------------------------------- load/save */
  State.load = function () {
    try {
      var raw = localStorage.getItem(KEY);
      d = hydrate(raw ? JSON.parse(raw) : null);
    } catch (e) {
      d = fresh();
    }
    State.rollDay();
    State.rollWeek();
    return d;
  };
  Object.defineProperty(State, 'data', { get: function () { return d || State.load(); } });

  State.save = function () {
    if (timer) return;
    timer = setTimeout(function () { timer = 0; write(); }, 200);
  };
  /* §9.4 — call this from visibilitychange and pagehide. */
  State.flush = function () {
    if (timer) { clearTimeout(timer); timer = 0; }
    write();
  };
  function write() {
    try { localStorage.setItem(KEY, JSON.stringify(d)); }
    catch (e) { /* quota / private mode — the app must keep working */ }
  }
  State.onChange = function (fn) { listeners.push(fn); return function () { listeners = listeners.filter(function (f) { return f !== fn; }); }; };
  State.emit = function () {
    listeners.forEach(function (f) { try { f(d); } catch (e) { console.error(e); } });
    State.save();
  };
  State.reset = function () {
    d = fresh();
    write();
    State.emit();
  };
  State.export = function () { return JSON.stringify(d, null, 2); };
  /* An import replaces everything the student has, so it has to be certain
     before it touches anything. `typeof [] === 'object'` is true, and so is
     `typeof null === 'object'` — the old check let an array through, hydrate
     filled it entirely with defaults, and a wrong clipboard paste silently
     wiped the save. Validate first, assign last. */
  var SAVE_KEYS = ['xp', 'coins', 'name', 'stats', 'streak', 'cards', 'ach', 'created', 'theme'];
  State.import = function (json) {
    var parsed;
    try { parsed = JSON.parse(json); }
    catch (e) { throw new Error('That is not valid JSON — copy the whole export, including the braces.'); }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('That is not a NumberCrunch save.');
    }
    var known = SAVE_KEYS.filter(function (k) {
      return Object.prototype.hasOwnProperty.call(parsed, k);
    });
    if (!known.length) {
      throw new Error('That JSON has none of the fields a NumberCrunch save has, so importing it would wipe your progress for nothing.');
    }
    /* hydrate() deep-merges against the current default shape (§F2), so a
       save exported by an older build gains any new fields rather than
       carrying holes into a screen that assumes they exist. */
    var next = hydrate(parsed);
    d = next;
    /* §F1 — flush, do not just write. A debounced save may already be queued
       from before the import; leaving it pending means an unrelated timer is
       the last thing to touch the file. Cancel it and put the imported save
       on disk now, so a reload one second later cannot lose it. */
    State.flush();
    State.emit();
    State.flush();
    return true;
  };

  /* ------------------------------------------------------------- difficulty */
  var DIFFS = {
    standard:  { nm: 'Standard',  xp: 1,    time: 1,    note: 'The course as examined.' },
    hard:      { nm: 'Hard',      xp: 1.45, time: 0.75, note: '×1.45 XP, 25% less time.' },
    nightmare: { nm: 'Nightmare', xp: 2.1,  time: 0.55, note: '×2.1 XP, 45% less time, no 50/50 or Skip.' }
  };
  State.DIFFS = DIFFS;
  State.difficulty = function () { return DIFFS[d.difficulty] || DIFFS.standard; };
  State.setDifficulty = function (k) { if (DIFFS[k]) { d.difficulty = k; State.emit(); } };
  State.timeScale = function () { return State.difficulty().time; };
  State.powerupsAllowed = function () { return d.difficulty !== 'nightmare'; };

  /* ------------------------------------------------------- question tier ---
     SEPARATE from `difficulty` above, and deliberately so. Difficulty changes
     the clock and the XP multiplier; the TIER changes which questions you are
     shown. A student starting out wants easier questions at a normal pace, not
     harder questions with more time.

     Applied centrally in Bank.filter() and Calc.filter(), so every mode, boss
     and daily challenge respects it without knowing it exists. */
  var TIERS = {
    warmup: {
      nm: 'Warm-up', ic: '🌱', diffMax: 1,
      ds: 'Foundation and easy questions only. One step, small numbers, and the definitions.',
      note: 'Good for a new topic or a tired brain.'
    },
    mixed: {
      nm: 'Mixed', ic: '⚖️', ds: 'The whole bank, from foundation to hardest.',
      note: 'The default, and what the exam actually looks like.'
    },
    exam: {
      nm: 'Exam', ic: '🎯', diffMin: 2,
      ds: 'Nothing below exam standard. Multi-step questions with context.',
      note: 'Harder questions are worth more XP.'
    }
  };
  State.TIERS = TIERS;
  State.TIER_ORDER = ['warmup', 'mixed', 'exam'];
  State.tierKey = function () { return TIERS[d.qtier] ? d.qtier : 'mixed'; };
  State.tier = function () { return TIERS[State.tierKey()]; };
  State.setTier = function (k) {
    if (!TIERS[k]) return false;
    d.qtier = k;
    State.emit();
    return true;
  };
  /* The {diffMin, diffMax} pair the current tier implies. */
  State.tierRange = function () {
    var t = State.tier();
    return { diffMin: t.diffMin || 0, diffMax: t.diffMax == null ? 3 : t.diffMax };
  };
  /* Total XP multiplier: difficulty × ascension bonus (+12% each, §7). */
  State.xpMultiplier = function () { return State.difficulty().xp * (1 + 0.12 * (d.ascensions || 0)); };

  /* ------------------------------------------------------------- xp / coins */
  State.addXP = function (n) {
    n = Math.max(0, Math.round(n));
    if (!n) return { gained: 0, levelUps: [] };
    var before = State.levelFromXp(d.xp).level;
    d.xp += n;
    d.stats.xpEarned += n;
    var after = State.levelFromXp(d.xp).level;
    var ups = [];
    for (var lv = before + 1; lv <= after; lv++) ups.push(lv);
    State.emit();
    return { gained: n, levelUps: ups };
  };
  State.level = function () { return State.levelFromXp(d.xp).level; };
  State.levelProgress = function () { return State.levelFromXp(d.xp); };
  State.addCoins = function (n) {
    n = Math.max(0, Math.round(n));
    d.coins += n; d.stats.coinsEarned += n;
    State.emit();
    return n;
  };
  State.spendCoins = function (n) {
    n = Math.round(n);
    if (n > d.coins) return false;
    d.coins -= n; d.stats.coinsSpent += n;
    State.emit();
    return true;
  };

  /* ------------------------------------------------------------- ascension */
  State.canPrestige = function () { return State.level() >= State.MAX_LEVEL; };
  State.doPrestige = function () {
    if (!State.canPrestige()) return false;
    d.ascensions = (d.ascensions || 0) + 1;
    d.xp = 0;                                  // level and XP reset; everything else stays
    State.emit();
    return true;
  };

  /* --------------------------------------------------------------- streaks */
  State.touchStreak = function () {
    var today = U.dayKey();
    if (d.streak.last === today) return d.streak.count;
    var gap = d.streak.last ? U.daysBetween(d.streak.last, today) : Infinity;
    if (gap === 1) d.streak.count += 1;
    else d.streak.count = 1;
    d.streak.last = today;
    d.streak.best = Math.max(d.streak.best || 0, d.streak.count);
    d.stats.daysActive = (d.stats.daysActive || 0) + 1;
    State.emit();
    return d.streak.count;
  };
  /* Grows to +60 XP per run (§7). */
  State.streakBonus = function () {
    var c = d.streak.count || 0;
    return Math.min(60, Math.round(c * 4));
  };

  /* --------------------------------------------------------- answer records */
  State.recordAnswer = function (id, right, topic, ms) {
    var st = d.stats;
    st.answered++;
    if (right) st.correct++; else st.wrong++;
    if (right && ms && (!st.fastest || ms < st.fastest)) st.fastest = ms;
    if (topic) {
      var t = d.topics[topic] || (d.topics[topic] = { seen: 0, right: 0 });
      t.seen++; if (right) t.right++;
    }
    if (id) {
      var q = d.q[id] || (d.q[id] = { s: 0, r: 0, w: 0, lw: null });
      q.s++;
      if (right) q.r++; else { q.w++; q.lw = U.dayKey(); }
    }
    State.save();
  };
  State.noteStreak = function (n) {
    if (n > (d.stats.bestStreak || 0)) { d.stats.bestStreak = n; State.save(); }
  };
  State.bump = function (stat, by) {
    d.stats[stat] = (d.stats[stat] || 0) + (by == null ? 1 : by);
    State.save();
  };
  State.markMode = function (key) {
    var m = d.modes[key] || (d.modes[key] = { plays: 0, best: 0, last: null });
    m.plays++; m.last = U.dayKey();
    d.stats.gamesFinished = (d.stats.gamesFinished || 0) + 1;
    State.save();
    return m;
  };
  State.recordScore = function (key, score) {
    var m = d.modes[key] || (d.modes[key] = { plays: 0, best: 0, last: null });
    var best = score > (m.best || 0);
    if (best) m.best = score;
    State.save();
    return best;
  };
  State.bestScore = function (key) { return (d.modes[key] && d.modes[key].best) || 0; };
  State.hiscore = function (key, score) {
    var best = score > (d.hi[key] || 0);
    if (best) { d.hi[key] = score; State.emit(); }
    return best;
  };

  State.overallAccuracy = function () {
    return d.stats.answered ? d.stats.correct / d.stats.answered : 0;
  };
  /* Confidence-weighted mastery (§7) — a perfect 3-question run is not mastery. */
  State.mastery = function (topic) {
    var t = d.topics[topic];
    if (!t || !t.seen) return 0;
    return (t.right / t.seen) * Math.min(1, t.seen / 25);
  };
  State.masteryTier = function (m) {
    if (m >= 0.9) return { nm: 'Mastered', cls: 'good', ic: '★★★' };
    if (m >= 0.7) return { nm: 'Strong', cls: 'good', ic: '★★☆' };
    if (m >= 0.45) return { nm: 'Developing', cls: 'warn', ic: '★☆☆' };
    if (m > 0) return { nm: 'Shaky', cls: 'bad', ic: '☆☆☆' };
    return { nm: 'Untouched', cls: 'dim', ic: '—' };
  };
  State.weakestTopics = function (codes, n) {
    return codes.slice().sort(function (a, b) { return State.mastery(a) - State.mastery(b); }).slice(0, n || 3);
  };

  /* --------------------------------------------------------------- powerups */
  var POWERUPS = {
    fifty:      { nm: '50/50',      ic: '✂️', ds: 'Removes two wrong options.' },
    skip:       { nm: 'Skip',       ic: '⏭️', ds: 'Next question, no penalty.' },
    freeze:     { nm: 'Time Freeze', ic: '❄️', ds: 'Stops the clock for 10 seconds.' },
    buffer:     { nm: 'Buffer',     ic: '🛡️', ds: 'Absorbs one wrong answer.' },
    boost:      { nm: 'Boost',      ic: '⚡', ds: 'Double XP for the rest of the run.' },
    insight:    { nm: 'Insight',    ic: '💡', ds: 'Shows a hint for this question.' },
    adrenaline: { nm: 'Adrenaline', ic: '🩸', ds: '+50% XP but the clock runs 25% faster.' }
  };
  State.POWERUPS = POWERUPS;
  State.grantPowerup = function (k, n) {
    if (!POWERUPS[k]) return false;
    d.pow[k] = (d.pow[k] || 0) + (n || 1);
    State.emit();
    return true;
  };
  State.usePowerup = function (k) {
    if (!State.powerupsAllowed() && (k === 'fifty' || k === 'skip')) return false;
    if (!d.pow[k]) return false;
    d.pow[k]--;
    State.emit();
    return true;
  };
  State.powerupCount = function (k) { return d.pow[k] || 0; };

  /* ----------------------------------------------------------- inventory */
  State.ownsTheme = function (id) { return (d.themes || []).indexOf(id) >= 0; };
  State.ownsAvatar = function (g) { return (d.avatars || []).indexOf(g) >= 0; };
  State.grantTheme = function (id) { if (!State.ownsTheme(id)) { d.themes.push(id); State.emit(); return true; } return false; };
  State.grantAvatar = function (g) { if (!State.ownsAvatar(g)) { d.avatars.push(g); State.emit(); return true; } return false; };
  State.setTheme = function (id) { if (State.ownsTheme(id)) { d.theme = id; State.emit(); } };
  State.setAvatar = function (g) { if (State.ownsAvatar(g)) { d.avatar = g; State.emit(); } };

  /* ============================================ spaced repetition (§7, §9.8) */
  State.cardState = function (id) {
    return d.cards[id] || (d.cards[id] = { box: 1, due: U.dayKey(), paid: null });
  };
  State.cardDue = function (id) {
    var c = State.cardState(id);
    return U.daysBetween(c.due, U.dayKey()) >= 0;
  };
  State.dueCards = function (ids) { return ids.filter(State.cardDue); };
  /* §9.8: a card pays at most once per day, and only when genuinely due. */
  State.cardXpEligible = function (id) {
    var c = State.cardState(id);
    return State.cardDue(id) && c.paid !== U.dayKey();
  };
  State.markCardXp = function (id) {
    State.cardState(id).paid = U.dayKey();
    d.stats.cardsPaid = (d.stats.cardsPaid || 0) + 1;
    State.save();
  };
  State.reviewCard = function (id, got) {
    var c = State.cardState(id);
    var oldBox = c.box;
    c.box = got ? Math.min(5, c.box + 1) : 1;      // a miss drops straight to box 1
    var days = State.SRS_INTERVALS[c.box - 1];
    var due = new Date();
    due.setDate(due.getDate() + days);
    c.due = U.dayKey(due);
    d.stats.cardsReviewed = (d.stats.cardsReviewed || 0) + 1;
    State.save();
    return { from: oldBox, to: c.box, days: days };
  };
  State.deckSpread = function (ids) {
    var out = [0, 0, 0, 0, 0];
    ids.forEach(function (id) { out[State.cardState(id).box - 1]++; });
    return out;
  };

  /* ================================================= daily challenge (§7) */
  var DAILY_KINDS = [
    { mode: 'rapid',   nm: 'Rapid Fire',       target: 14, verb: 'correct answers' },
    { mode: 'drill',   nm: 'Topic Drill',      target: 12, verb: 'correct answers' },
    { mode: 'crunch',  nm: 'Calculation Crunch', target: 8, verb: 'solved' },
    { mode: 'survival', nm: 'Survival',        target: 10, verb: 'correct answers' },
    { mode: 'panic',   nm: 'Conversion Panic', target: 16, verb: 'net cells' },
    { mode: 'display', nm: 'Read the Display', target: 10, verb: 'correct reads' },
    { mode: 'chain',   nm: 'Unit Chain',       target: 5,  verb: 'chains' },
    { mode: 'trek',    nm: 'Table Trek',       target: 8,  verb: 'lookups' }
  ];
  State.DAILY_KINDS = DAILY_KINDS;
  /* Derived from the date, so it's stable all day and the same for everyone. */
  State.dailySpec = function (day) {
    day = day || U.dayKey();
    var rnd = U.seededRandom('daily|' + day);
    var kind = DAILY_KINDS[Math.floor(rnd() * DAILY_KINDS.length)];
    var topics = (window.MQ.Bank && window.MQ.Bank.TOPIC_CODES) || ['MS-F1'];
    var topic = topics[Math.floor(rnd() * topics.length)];
    return {
      day: day, mode: kind.mode, nm: kind.nm, verb: kind.verb,
      target: kind.target, topic: topic,
      xp: 400 + Math.floor(rnd() * 8) * 50,
      coins: 60 + Math.floor(rnd() * 6) * 10
    };
  };
  State.rollDay = function () {
    var today = U.dayKey();
    if (d.daily.day !== today) d.daily = { day: today, prog: 0, claimed: false };
  };
  State.daily = function () { State.rollDay(); return d.daily; };
  State.progressDaily = function (mode, n) {
    State.rollDay();
    var spec = State.dailySpec();
    if (spec.mode !== mode || d.daily.claimed) return false;
    d.daily.prog = Math.min(spec.target, d.daily.prog + (n || 1));
    State.save();
    return d.daily.prog >= spec.target;
  };
  State.dailyReady = function () {
    State.rollDay();
    var spec = State.dailySpec();
    return !d.daily.claimed && d.daily.prog >= spec.target;
  };
  State.claimDaily = function () {
    if (!State.dailyReady()) return null;
    var spec = State.dailySpec();
    d.daily.claimed = true;
    d.stats.dailiesDone = (d.stats.dailiesDone || 0) + 1;
    State.emit();
    return spec;
  };

  /* ================================================== weekly quests (§7) ==
     3 of 12 per ISO week by seeded shuffle. Progress is derived by diffing
     cumulative stats against a baseline snapshot — no per-event bookkeeping. */
  var QUEST_POOL = [
    { id: 'q-answer', nm: 'Put in the reps', ds: 'Answer 120 questions', stat: 'answered', need: 120, xp: 1600, coins: 220 },
    { id: 'q-correct', nm: 'Get them right', ds: 'Answer 80 correctly', stat: 'correct', need: 80, xp: 1800, coins: 240 },
    { id: 'q-runs', nm: 'Clock on', ds: 'Finish 12 games', stat: 'gamesFinished', need: 12, xp: 1400, coins: 200 },
    { id: 'q-cards', nm: 'Deck maintenance', ds: 'Review 60 flashcards', stat: 'cardsReviewed', need: 60, xp: 1300, coins: 190 },
    { id: 'q-crunch', nm: 'Show your working', ds: 'Solve 40 Crunch problems', stat: 'crunchSolved', need: 40, xp: 1700, coins: 230 },
    { id: 'q-boss', nm: 'Pick a fight', ds: 'Beat 2 bosses', stat: 'bossWins', need: 2, xp: 2200, coins: 300 },
    { id: 'q-perfect', nm: 'Flawless', ds: 'Finish 3 perfect runs', stat: 'perfect', need: 3, xp: 2000, coins: 280 },
    { id: 'q-paths', nm: 'Trace the path', ds: 'Solve 8 network puzzles', stat: 'pathsSolved', need: 8, xp: 1750, coins: 240 },
    { id: 'q-chain', nm: 'Cancel it down', ds: 'Complete 15 unit chains', stat: 'chainsDone', need: 15, xp: 1500, coins: 210 },
    { id: 'q-tables', nm: 'Read the table', ds: 'Make 30 table lookups', stat: 'tablesRead', need: 30, xp: 1450, coins: 205 },
    { id: 'q-labs', nm: 'Lab work', ds: 'Pass 6 lab challenges', stat: 'labsPassed', need: 6, xp: 1900, coins: 260 },
    { id: 'q-pairs', nm: 'Matched up', ds: 'Clear 6 Match Pairs boards', stat: 'pairsCleared', need: 6, xp: 1350, coins: 195 }
  ];
  State.QUEST_POOL = QUEST_POOL;
  function snapshot() {
    var out = {};
    QUEST_POOL.forEach(function (q) { out[q.stat] = d.stats[q.stat] || 0; });
    return out;
  }
  State.weekKey = function () { return U.weekKey(); };
  State.rollWeek = function () {
    var wk = U.weekKey();
    if (d.weekly.week !== wk) d.weekly = { week: wk, base: snapshot(), claimed: [] };
    if (!d.weekly.base) d.weekly.base = snapshot();
  };
  State.weekly = function () { State.rollWeek(); return d.weekly; };
  State.weeklyQuests = function () {
    State.rollWeek();
    var picks = U.seededShuffle(QUEST_POOL, 'week|' + d.weekly.week).slice(0, 3);
    return picks.map(function (q) {
      var base = (d.weekly.base && d.weekly.base[q.stat]) || 0;
      var got = Math.max(0, (d.stats[q.stat] || 0) - base);
      return {
        id: q.id, nm: q.nm, ds: q.ds, need: q.need, xp: q.xp, coins: q.coins,
        prog: Math.min(q.need, got), done: got >= q.need,
        claimed: d.weekly.claimed.indexOf(q.id) >= 0
      };
    });
  };
  State.claimQuest = function (id) {
    State.rollWeek();
    var q = State.weeklyQuests().filter(function (x) { return x.id === id; })[0];
    if (!q || !q.done || q.claimed) return null;
    d.weekly.claimed.push(id);
    d.stats.questsDone = (d.stats.questsDone || 0) + 1;
    State.emit();
    return q;
  };

  /* ============================================================ achievements */
  /* Flat stat map that achievement definitions test against. */
  State.achievementStats = function () {
    var s = d.stats, lvl = State.level();
    var topicCodes = Object.keys(d.topics);
    var mastered = topicCodes.filter(function (c) { return State.mastery(c) >= 0.9; }).length;
    var strong = topicCodes.filter(function (c) { return State.mastery(c) >= 0.7; }).length;
    var box5 = Object.keys(d.cards).filter(function (id) { return d.cards[id].box === 5; }).length;
    return {
      answered: s.answered || 0, correct: s.correct || 0, wrong: s.wrong || 0,
      level: lvl, coins: d.coins || 0, coinsEarned: s.coinsEarned || 0,
      xpEarned: s.xpEarned || 0, streak: d.streak.count || 0, bestStreak: s.bestStreak || 0,
      dayStreak: d.streak.count || 0, bestDayStreak: d.streak.best || 0,
      runs: s.gamesFinished || 0, perfect: s.perfect || 0, bossWins: s.bossWins || 0,
      cardsReviewed: s.cardsReviewed || 0, cardsPaid: s.cardsPaid || 0, box5: box5,
      crunchSolved: s.crunchSolved || 0, chainsDone: s.chainsDone || 0,
      pathsSolved: s.pathsSolved || 0, labsPassed: s.labsPassed || 0,
      tablesRead: s.tablesRead || 0, pairsCleared: s.pairsCleared || 0,
      cratesOpened: s.cratesOpened || 0, questsDone: s.questsDone || 0,
      dailiesDone: s.dailiesDone || 0, daysActive: s.daysActive || 0,
      themes: (d.themes || []).length, avatars: (d.avatars || []).length,
      ascensions: d.ascensions || 0, mastered: mastered, strong: strong,
      topicsTouched: topicCodes.length, accuracy: Math.round(State.overallAccuracy() * 100),
      hiscores: Object.keys(d.hi || {}).length,
      bossesBeaten: Object.keys(d.bosses || {}).length
    };
  };
  State.hasAch = function (id) { return !!d.ach[id]; };
  /* Returns newly unlocked achievement definitions (never re-awards). */
  State.checkAchievements = function () {
    var defs = window.MQ.ACHIEVEMENTS || [];
    var st = State.achievementStats();
    var fresh = [];
    for (var i = 0; i < defs.length; i++) {
      var a = defs[i];
      if (d.ach[a.id]) continue;
      var hit = false;
      if (a.stat) hit = (st[a.stat] || 0) >= a.at;
      else if (typeof a.fn === 'function') { try { hit = !!a.fn(st, d); } catch (e) { hit = false; } }
      if (hit) { d.ach[a.id] = U.dayKey(); fresh.push(a); }
    }
    if (fresh.length) State.emit();
    return fresh;
  };
  State.achProgress = function (a) {
    var st = State.achievementStats();
    if (!a.stat) return d.ach[a.id] ? 1 : 0;
    return U.clamp((st[a.stat] || 0) / a.at, 0, 1);
  };

  /* ------------------------------------------------------------------ boss */
  State.bossBeaten = function (id) { return !!d.bosses[id]; };
  State.beatBoss = function (id) {
    if (d.bosses[id]) return false;
    d.bosses[id] = U.dayKey();
    d.stats.bossWins = (d.stats.bossWins || 0) + 1;
    State.emit();
    return true;
  };

  /* --------------------------------------------------------- arcade ticket */
  State.ticketLeft = function () {
    var t = d.ticket || {};
    return Math.max(0, (t.until || 0) - Date.now());
  };
  State.grantTicket = function (mins, game) {
    var left = State.ticketLeft();
    d.ticket = { until: Date.now() + left + mins * 60000, game: game || null };
    State.emit();
  };
  /* The clock only runs while an arcade game is on screen (§8.5). */
  State.burnTicket = function (ms) {
    if (!d.ticket || !d.ticket.until) return;
    d.ticket.until = Math.max(Date.now(), d.ticket.until);
    State.save();
  };
  State.pauseTicket = function (ms) {
    if (!d.ticket || !d.ticket.until) return;
    d.ticket.until += ms;                        // credit back time spent off-screen
    State.save();
  };

  /* -------------------------------------------------------------- one-offs */
  State.seenOnce = function (key) {
    if (d.seen[key]) return true;
    d.seen[key] = 1; State.save();
    return false;
  };

  window.MQ.State = State;
  window.State = State;
})();
