/* ============================================================================
   ui.js — hash router, game chrome, modals, toasts, AND THE REWARD PIPELINE.

   Two conventions hold this app together (§3):
     1. Every reward flows through UI.award(). Level-ups, achievements, the XP
        multiplier and the §9.5 anti-farm gates live in exactly one place, so
        no game mode can forget them and no game mode can bypass them.
     2. Every game takes its chrome from UI.gameShell() and registers teardown
        with UI.onLeave(). The router runs teardown before swapping screens —
        it is the only thing stopping timers and rAF loops leaking.
   Namespace: window.MQ.UI
   ========================================================================== */
window.MQ = window.MQ || {};
(function () {
  'use strict';
  var U = window.MQ.U, State = window.MQ.State, Audio = window.MQ.Audio, FX = window.MQ.FX;
  var UI = {};

  /* §9.5.3 — answers faster than a human can read the question pay nothing.
     Standard 2 stems carry context paragraphs and tables, so the floor scales
     with length: 1200ms + 12ms/word, capped at 4s. */
  UI.MIN_READ_MS = 1200;
  UI.MIN_BONUS_ACCURACY = 0.5;
  /* An accuracy gate alone is not enough: over a two-question run, ONE lucky
     guess is 50% and clears it. Survival ends on the first wrong answer, so a
     spam bot that fluked question 1 and died on question 2 collected the whole
     completion bonus — 54 XP for guessing. A run that ended after two questions
     has not completed anything, so the bonus needs a sample-size floor as well. */
  UI.MIN_BONUS_ANSWERS = 5;
  UI.readMs = function (text) {
    if (!text) return UI.MIN_READ_MS;
    return U.clamp(UI.MIN_READ_MS + 12 * U.words(text), UI.MIN_READ_MS, 4000);
  };

  /* =============================================================== routing */
  var routes = [], leavers = [], current = null, keyMap = null;

  UI.route = function (pattern, handler, opts) {
    var names = [];
    var rx = new RegExp('^' + pattern.replace(/\/:([A-Za-z0-9_]+)/g, function (_, n) {
      names.push(n); return '/([^/]+)';
    }).replace(/\*/g, '.*') + '$');
    routes.push({ rx: rx, names: names, handler: handler, pattern: pattern, opts: opts || {} });
  };

  UI.go = function (path, replace) {
    var h = '#' + path;
    if (location.hash === h) { UI.handleRoute(); return; }
    if (replace) location.replace(h); else location.hash = h;
    /* §9.12 — an unchanged hash fires no hashchange, so tests must call
       UI.go()/UI.handleRoute() directly rather than assigning location.hash. */
  };
  UI.back = function () { if (history.length > 1) history.back(); else UI.go('/'); };

  UI.onLeave = function (fn) { leavers.push(fn); };
  function runLeavers() {
    var list = leavers; leavers = [];
    list.forEach(function (f) { try { f(); } catch (e) { console.error('teardown', e); } });
    keyMap = null;
    if (FX) FX.clear();
  }

  UI.path = function () { return (location.hash || '#/').slice(1) || '/'; };

  UI.handleRoute = function () {
    var path = UI.path();
    runLeavers();
    var root = U.$('#screen');
    if (!root) return;
    U.clear(root);
    root.scrollTop = 0;
    window.scrollTo(0, 0);
    for (var i = 0; i < routes.length; i++) {
      var m = routes[i].rx.exec(path);
      if (!m) continue;
      var params = {};
      routes[i].names.forEach(function (n, k) { params[n] = decodeURIComponent(m[k + 1]); });
      current = routes[i];
      try { routes[i].handler(root, params); }
      catch (e) {
        console.error('route ' + path, e);
        U.add(root, U.el('.card', [U.el('h2', 'Something broke'), U.el('.sub', String(e && e.message || e)),
          U.el('button.btn.pri', { onclick: function () { UI.go('/'); } }, 'Back to home')]));
      }
      UI.syncNav(path);
      UI.syncHeader();
      return;
    }
    U.add(root, U.el('.card', [U.el('h2', 'Nothing here'), U.el('.sub', path),
      U.el('button.btn.pri', { onclick: function () { UI.go('/'); } }, 'Home')]));
    UI.syncNav(path);
  };

  UI.syncNav = function (path) {
    U.$$('.nav a').forEach(function (a) {
      var to = a.getAttribute('data-to');
      var on = to === '/' ? path === '/' : path.indexOf(to) === 0;
      a.classList.toggle('on', on);
    });
  };

  /* =============================================================== header */
  UI.syncHeader = function () {
    var d = State.data, p = State.levelProgress();
    var av = U.$('#hAvatar'), lv = U.$('#hLevel'), tt = U.$('#hTitle'), bar = U.$('#hXp'), cn = U.$('#hCoins'), sk = U.$('#hStreak');
    if (av) av.textContent = d.avatar || '🎓';
    if (lv) lv.textContent = 'Lv ' + p.level + (d.ascensions ? ' ✦' + d.ascensions : '');
    if (tt) tt.textContent = State.levelTitle(p.level) + (p.need ? ' · ' + U.commas(p.into) + '/' + U.commas(p.need) + ' XP' : ' · MAX');
    if (bar) bar.style.width = (p.need ? U.clamp(100 * p.into / p.need, 0, 100) : 100) + '%';
    if (cn) cn.textContent = U.commas(d.coins);
    if (sk) {
      sk.textContent = '🔥 ' + (d.streak.count || 0);
      sk.classList.toggle('warn', (d.streak.count || 0) > 0);
    }
  };
  UI.applyTheme = function (id) {
    document.documentElement.setAttribute('data-theme', id || State.data.theme || 'ledger');
    if (window.MQ.Draw && window.MQ.Draw.invalidatePalette) window.MQ.Draw.invalidatePalette();
  };

  /* §H3 — publish the real height of the fixed chrome as CSS custom
     properties. These are not constants: the safe-area inset changes them on
     a notched phone and again on rotation, so anything positioned against
     them with a hard-coded number slides underneath sooner or later.
     Measure, publish, and let the stylesheet do the arithmetic. */
  UI.measureChrome = function () {
    var root = document.documentElement;
    var nav = U.$('.nav'), hdr = U.$('.hdr');
    if (nav) root.style.setProperty('--nav-h', Math.round(nav.getBoundingClientRect().height) + 'px');
    if (hdr) root.style.setProperty('--topbar-h', Math.round(hdr.getBoundingClientRect().height) + 'px');
  };

  /* §G4 — the other half of the motion setting. FX.enabled stops particles
     and confetti, but a CSS transition never asks JavaScript for permission,
     so the toggle has to become a selector the stylesheet can see. The system
     preference wins on its own via @media; this covers the student who wants
     less movement without changing their whole phone. */
  UI.applyMotion = function () {
    var off = State.data.motion === false || U.reducedMotion();
    document.documentElement.setAttribute('data-motion', off ? 'off' : 'on');
  };

  /* =============================================================== toasts */
  UI.toast = function (msg, kind, ms) {
    var host = U.$('#toasts');
    if (!host) return;
    var t = U.el('.toast' + (kind ? '.' + kind : ''), { html: U.mathHtml(msg) });
    host.appendChild(t);
    setTimeout(function () {
      t.style.transition = 'opacity .3s, transform .3s';
      t.style.opacity = '0'; t.style.transform = 'translateY(-8px)';
      setTimeout(function () { t.remove(); }, 320);
    }, ms || 1900);
  };

  /* =============================================================== modals */
  var modalStack = [];
  UI.modal = function (spec) {
    var root = U.$('#modalRoot');
    if (!root) return null;
    var box = U.el('.modal-box');
    if (spec.title) U.add(box, U.el('.modal-title', { html: U.mathHtml(spec.title) }));
    if (spec.sub) U.add(box, U.el('.sub', { html: U.mathHtml(spec.sub) }));
    if (spec.body) U.add(box, spec.body);
    if (spec.buttons) {
      var row = U.el('.stack', { style: { marginTop: '14px' } });
      spec.buttons.forEach(function (b) {
        U.add(row, U.el('button.btn' + (b.pri ? '.pri' : '') + (b.danger ? '.danger' : '') + '.wide', {
          onclick: function () {
            Audio.play('tap');
            if (b.keep !== true) UI.closeModal();
            if (b.onclick) b.onclick();
          }
        }, b.label));
      });
      U.add(box, row);
    }
    var scrim = U.el('.scrim', {
      onclick: function () { if (spec.dismissable !== false) UI.closeModal(); }
    });
    U.clear(root);
    U.add(root, [scrim, box]);
    root.hidden = false;
    modalStack.push(spec);
    Audio.play(spec.silent ? 'tapSoft' : 'open');
    return box;
  };
  UI.closeModal = function () {
    var root = U.$('#modalRoot');
    if (!root || root.hidden) return;
    /* §9.1 — [hidden]{display:none!important} at the top of styles.css is what
       makes this actually stop swallowing clicks. Do not remove either half. */
    root.hidden = true;
    U.clear(root);
    modalStack.pop();
    Audio.play('close');
  };
  UI.modalOpen = function () { var r = U.$('#modalRoot'); return !!(r && !r.hidden); };
  UI.confirmDialog = function (title, sub, onYes, yesLabel) {
    UI.modal({
      title: title, sub: sub,
      buttons: [
        { label: yesLabel || 'Yes, do it', pri: true, onclick: onYes },
        { label: 'Cancel' }
      ]
    });
  };

  /* ========================================================= REWARD PIPELINE
     award({xp, coins, bonus, accuracy, mode, node, quiet})

     §9.5, all four fixes, enforced here so no mode can skip them:
       1. The completion bonus is accuracy-gated: withheld entirely below 50%,
          otherwise scaled by accuracy.
       2. `xp` arrives already net of wrong-answer penalties, floored at zero
          by the caller; we floor again defensively.
       3. Answers under MIN_READ_MS contribute nothing — the caller drops them
          before they reach the pool.
       4. There is no floor. A bad run pays nothing, and that is correct.
     ====================================================================== */
  UI.award = function (o) {
    o = o || {};
    var acc = o.accuracy == null ? 1 : U.clamp(o.accuracy, 0, 1);
    var base = Math.max(0, Math.round(o.xp || 0));

    var bonus = Math.max(0, Math.round(o.bonus || 0));
    var answered = o.answered == null ? null : o.answered;
    if (bonus) {
      if (acc < UI.MIN_BONUS_ACCURACY) bonus = 0;         // gate 1a: withheld below 50%
      /* gate 1b: and withheld on a run too short for that accuracy to mean
         anything. Callers pass `answered`; a caller that forgets is treated as
         a short run rather than trusted, so the safe default is no bonus. */
      else if (answered == null || answered < UI.MIN_BONUS_ANSWERS) bonus = 0;
      else bonus = Math.round(bonus * acc);                // then scaled by accuracy
    }

    var streakBonus = 0;
    if (o.streakBonus !== false && base + bonus > 0) {
      State.touchStreak();
      streakBonus = State.streakBonus();
    }

    var mult = State.xpMultiplier();
    var xp = Math.round((base + bonus + streakBonus) * mult);
    var coins = Math.max(0, Math.round((o.coins || 0) * 0.6));   // §7: payouts at 60%
    if (coins && acc < UI.MIN_BONUS_ACCURACY) coins = Math.round(coins * 0.35);

    var res = State.addXP(xp);
    if (coins) State.addCoins(coins);
    if (o.mode) State.markMode(o.mode);

    /* feedback */
    if (!o.quiet) {
      if (xp > 0) {
        var at = FX.centreOf(o.node || U.$('#hXp'));
        FX.floatText('+' + U.commas(xp) + ' XP', at.x, at.y, null);
        Audio.play(xp >= 400 ? 'xpBig' : 'xp');
      }
      if (coins > 0) Audio.play('coin');
    }
    res.levelUps.forEach(function (lv) {
      Audio.play('levelUp');
      FX.confetti(60);
      UI.toast('⬆️ Level ' + lv + ' — ' + State.levelTitle(lv), 'good', 2600);
    });

    var newAch = State.checkAchievements();
    newAch.forEach(function (a, i) {
      setTimeout(function () {
        Audio.play('achieve');
        UI.toast(a.ic + ' ' + a.nm, 'warn', 2400);
        if (a.coins) State.addCoins(a.coins);
      }, 400 + i * 700);
    });

    UI.syncHeader();
    return { xp: xp, coins: coins, bonus: bonus, streakBonus: streakBonus, mult: mult, levelUps: res.levelUps, achievements: newAch };
  };

  /* A run-scoped XP pool that implements the §9.5 rules for the caller, so
     every mode gets them the same way. Modes do: pool.right(diff, ms) etc. */
  UI.pool = function () {
    /* NOTE the naming: `correct` is the COUNTER and `right()` is the METHOD.
       They must not share a name — `p.right++` on a function turns it into NaN
       and destroys the method for the rest of the run. */
    var p = {
      xp: 0, correct: 0, wrong: 0, skipped: 0, fast: 0, streak: 0, bestStreak: 0,
      boost: 1, mult: 1
    };
    p.stepMult = function () {
      // ×1 → ×3 in half-steps every 5 correct (§7)
      return Math.min(3, 1 + Math.floor(p.streak / 5) * 0.5);
    };
    /* diff 0 is the foundation band. It pays 0.6 of a diff-1 question rather
       than 10 × 0 = nothing, so easy questions are still worth doing — but
       grinding the easy tier is strictly worse per question than the real
       thing, which is the point. */
    function weight(diff) { return diff ? diff : 0.6; }
    p.right = function (diff, ms, minMs) {
      p.correct++;
      p.streak++;
      p.bestStreak = Math.max(p.bestStreak, p.streak);
      var floor = minMs == null ? UI.MIN_READ_MS : minMs;
      if (ms != null && ms < floor) { p.fast++; return 0; }     // gate 3: too fast to have read it
      var gain = Math.round(10 * weight(diff) * p.stepMult() * p.boost);
      p.xp += gain;
      return gain;
    };
    p.wrongAnswer = function (diff) {
      p.wrong++;
      p.streak = 0;
      p.xp = Math.max(0, p.xp - Math.round(6 * weight(diff)));   // gate 2: wrong subtracts
      return p.xp;
    };
    p.skip = function () { p.skipped++; p.streak = 0; };
    p.accuracy = function () {
      var n = p.correct + p.wrong;
      return n ? p.correct / n : 0;
    };
    p.answered = function () { return p.correct + p.wrong; };
    return p;
  };

  /* ====================================================== the formula sheet
     Available from INSIDE every game, because that is how the exam works — you
     get the reference sheet, you just have to know what to reach for.

     The clock keeps running while it is open. Pausing it would turn the sheet
     into a free Time Freeze, and the header says so rather than leaving the
     student to discover it. */
  /* §C3 — a latch, not a meter. It records that the sheet was opened during
     the current run so the results can say so, and it is deliberately worth
     ZERO XP.

     The addendum suggested charging for it. I have not, and the reason is
     the exam itself: NESA hands every Mathematics Standard 2 candidate the
     same reference sheet. Looking a formula up is not a shortcut around the
     course, it is the course — the skill being examined is knowing WHICH
     formula and what to substitute. Charging XP would teach a habit that
     costs marks in the room. Surfacing it is still useful: a student who
     needed the sheet on nine of ten questions has found their next drill,
     which is why the results say so and the reference screen keeps a count. */
  UI.sheetUsed = false;
  UI.resetSheetLatch = function () { UI.sheetUsed = false; };

  UI.formulaSheet = function (opts) {
    opts = opts || {};
    UI.sheetUsed = true;
    var pages = (window.MQ.REFERENCE || []);
    var sheet = null;
    pages.forEach(function (p) { if (p.id === (opts.page || 'formulae')) sheet = p; });
    if (!sheet) return null;

    var body = U.el('.stack');

    /* A jump bar, because the sheet is long and a run is timed. */
    var quick = U.el('.scrollx', { style: { marginBottom: '4px' } });
    var sections = U.el('.stack');
    (sheet.sections || []).forEach(function (s, i) {
      if (!s.h) return;
      U.add(quick, U.el('button.chip.acc', {
        onclick: function () {
          var target = U.$('#fsec' + i, sections);
          if (target) target.scrollIntoView({ block: 'start', behavior: 'smooth' });
          Audio.play('tapSoft');
        }
      }, s.h.replace(/^[^—]*— /, '')));
    });

    /* Other reference pages are one tap away too — units, tax, the annuity
       tables, the normal distribution. */
    var others = U.el('.row', { style: { marginTop: '6px' } });
    pages.forEach(function (p) {
      if (p.id === sheet.id) return;
      U.add(others, U.el('button.btn.sm.ghost', {
        onclick: function () { UI.closeModal(); UI.formulaSheet({ page: p.id, from: opts.from }); }
      }, p.ic + ' ' + p.nm));
    });

    (sheet.sections || []).forEach(function (s, i) {
      var block = U.el('.stack#fsec' + i, { style: { scrollMarginTop: '8px' } });
      if (s.h) U.add(block, U.el('strong', { html: U.mathHtml(s.h) }));
      if (s.kind === 'table') U.add(block, UI.table({ head: s.head, rows: s.rows }));
      else if (s.kind === 'list') {
        U.add(block, U.el('ul', (s.items || []).map(function (it) {
          return U.el('li', { style: { marginBottom: '4px', fontSize: '13px', lineHeight: '1.5' }, html: U.mathHtml(it) });
        })));
      } else if (s.kind === 'note') U.add(block, U.el('.why', { html: U.mathHtml(s.text) }));
      else if (s.kind === 'annuity') U.add(block, annuityTableNode(s.which));
      U.add(sections, block);
    });

    U.add(body, [
      U.el('.tiny.dim', opts.timed === false
        ? 'Everything you are allowed to look up.'
        : '⏱️ The clock keeps running — the sheet is not a pause button.'),
      quick, sections, U.el('.hr'), U.el('.tiny.dim', 'Other reference pages'), others
    ]);

    return UI.modal({
      title: sheet.ic + ' ' + sheet.nm,
      body: body,
      silent: true,
      buttons: [{ label: 'Back to the question', pri: true }]
    });
  };

  function annuityTableNode(which) {
    var A = window.MQ.ANNUITY;
    if (!A) return U.el('.sub', 'tables unavailable');
    var tbl = U.el('table');
    var hr = U.el('tr');
    U.add(hr, U.el('th', 'n'));
    A.rateLabels.forEach(function (l) { U.add(hr, U.el('th', l)); });
    U.add(tbl, U.el('thead', hr));
    var tb = U.el('tbody');
    A[which].forEach(function (row) {
      var tr = U.el('tr');
      U.add(tr, U.el('td', String(row[0])));
      for (var i = 1; i < row.length; i++) U.add(tr, U.el('td', row[i].toFixed(4)));
      U.add(tb, tr);
    });
    U.add(tbl, tb);
    return U.el('.tblwrap.tall', tbl);
  }

  /* ============================================================ game shell */
  /* gameShell(title, {sub, meta:[nodes], onQuit, help, sheet:false})
     -> {shell, body, meta}
     Every game gets the formula-sheet button here, in one place, so no mode can
     forget it. Pass sheet:false only where a reference sheet makes no sense. */
  UI.gameShell = function (title, opts) {
    opts = opts || {};
    UI.resetSheetLatch();                     // §C3 — one latch per run
    var root = U.$('#screen');
    var meta = U.el('.gmeta');
    var body = U.el('.stack');
    var tools = U.el('.row.nowrap', { style: { gap: '4px' } });

    if (opts.sheet !== false) {
      U.add(tools, U.el('button.btn.sm.ghost', {
        onclick: function () { Audio.play('open'); UI.formulaSheet({ from: title }); },
        'aria-label': 'Open the formula sheet',
        title: 'Formula sheet (F)'
      }, '📄'));
    }
    if (opts.help) {
      U.add(tools, U.el('button.btn.sm.ghost', {
        onclick: function () { UI.modal({ title: title, sub: opts.help, buttons: [{ label: 'Got it', pri: true }] }); },
        'aria-label': 'How this works'
      }, '?'));
    }

    var shell = U.el('.gshell', [
      U.el('.gtop', [
        U.el('button.btn.sm.ghost', {
          onclick: function () { Audio.play('close'); if (opts.onQuit) opts.onQuit(); else UI.go(opts.backTo || '/play'); },
          'aria-label': 'Leave'
        }, '‹'),
        U.el('.gname', { html: U.mathHtml(title) }),
        tools
      ]),
      meta,
      body
    ]);
    U.clear(root);
    U.add(root, shell);
    if (opts.sub) U.add(meta, U.el('.chip', { html: U.mathHtml(opts.sub) }));
    (opts.meta || []).forEach(function (m) { U.add(meta, m); });
    return { shell: shell, body: body, meta: meta, root: root };
  };

  UI.chip = function (text, cls) { return U.el('.chip' + (cls ? '.' + cls : ''), { html: U.mathHtml(String(text)) }); };
  UI.pulse = function (node, cls) {
    if (!node) return;
    node.classList.add(cls || 'hit');
    setTimeout(function () { node.classList.remove(cls || 'hit'); }, 220);
  };

  /* ------------------------------------------------------------------ rank */
  var RANKS = [
    { at: 1.0,  g: 'S',  blurb: 'Perfect. Nothing to fix.' },
    { at: 0.9,  g: 'A+', blurb: 'Band 6 shape.' },
    { at: 0.8,  g: 'A',  blurb: 'Solid. The method is there.' },
    { at: 0.7,  g: 'B',  blurb: 'Working. Tighten the careless ones.' },
    { at: 0.55, g: 'C',  blurb: 'Half of it landed. Worth a second pass.' },
    { at: 0.35, g: 'D',  blurb: 'Rough run. Try Topic Drill on the weak spot.' },
    { at: 0,    g: 'E',  blurb: 'That one goes in Mistake Rehab.' }
  ];
  UI.rank = function (accuracy) {
    for (var i = 0; i < RANKS.length; i++) if (accuracy >= RANKS[i].at - 1e-9) return RANKS[i];
    return RANKS[RANKS.length - 1];
  };

  /* --------------------------------------------------------------- results */
  /* §9.12 — results modals open on a delay; tests use one dismissModal()
     helper that waits for it rather than racing the animation. */
  UI.results = function (spec) {
    var acc = spec.accuracy == null ? 0 : spec.accuracy;
    var r = UI.rank(acc);
    /* §C3 — report it, never charge for it. The exam supplies this sheet. */
    if (UI.sheetUsed && spec.rows) {
      spec.rows = spec.rows.concat([['Formula sheet', 'used — no XP cost']]);
      State.bump('sheetRuns');
    }
    var rows = U.el('.stack');
    (spec.rows || []).forEach(function (row) {
      U.add(rows, U.el('.spread', [
        U.el('span.sub', { html: U.mathHtml(row[0]) }),
        U.el('strong', { html: U.mathHtml(String(row[1])) })
      ]));
    });
    /* §H1 — the last worked solution is the most valuable thing on the screen,
       and the results modal used to land on top of it 700ms later, right as
       the student started reading. The run is over, so there is no clock to
       protect: the modal offers a way back to the working, and reopens from a
       button rather than making the student replay the run to see it again. */
    var working = U.$('.gshell .why');
    var reopenBtn = null;

    /* §H4 — a triumphant title over a poor grade tells the student two
       opposite things at once. A boss dies when its health runs out, which a
       student can manage at 55% accuracy, and "Boss defeated" above a rank D
       reads as a scoring bug. Say which one is the real result. */
    var reconcile = null;
    if (spec.outcome === 'win' && acc < 0.7) {
      reconcile = 'You won on health, not on accuracy — ' + Math.round(acc * 100) +
                  '% would not carry an exam paper. The grade above is the honest number.';
    } else if (spec.outcome === 'loss' && acc >= 0.8) {
      reconcile = 'The run ended early, but ' + Math.round(acc * 100) +
                  '% is exam-standard accuracy. It was the clock or the lives, not the maths.';
    }

    function open() {
      var body = U.el('.stack', [
        U.el('.center', [
          U.el('.huge' + (acc >= 0.8 ? '.good' : acc >= 0.55 ? '.warn' : '.bad'), r.g),
          U.el('.sub', r.blurb)
        ]),
        reconcile ? U.el('.why.warn', reconcile) : null,
        U.el('.hr'),
        rows,
        spec.note ? U.el('.why', { html: U.mathHtml(spec.note) }) : null
      ]);
      var buttons = [];
      if (spec.again) buttons.push({ label: '↻ Again', pri: true, onclick: spec.again });
      if (working) buttons.push({ label: '📖 Review the working', onclick: review });
      (spec.extraButtons || []).forEach(function (b) { buttons.push(b); });
      buttons.push({ label: 'Done', onclick: function () { if (reopenBtn) reopenBtn.remove(); UI.go(spec.backTo || '/play'); } });
      UI.modal({ title: spec.title || 'Run complete', body: body, buttons: buttons, dismissable: false, silent: true });
    }

    function review() {
      UI.closeModal();
      if (!reopenBtn) {
        reopenBtn = U.el('button.btn.pri.reopen', { onclick: function () { Audio.play('open'); open(); } }, 'Results →');
        document.body.appendChild(reopenBtn);
        UI.onLeave(function () { if (reopenBtn) { reopenBtn.remove(); reopenBtn = null; } });
      }
      working.scrollIntoView({ block: 'center', behavior: 'smooth' });
      working.classList.add('flash');
      setTimeout(function () { working.classList.remove('flash'); }, 1400);
    }

    setTimeout(function () {
      Audio.play(acc >= 1 ? 'rankS' : acc >= 0.7 ? 'resultsIn' : 'gameOver');
      if (acc >= 0.9) FX.confetti(70);
      open();
    }, spec.delay == null ? 700 : spec.delay);
  };

  /* ------------------------------------------------------- keyboard support */
  /* Games register a map: {'1':fn, 'Enter':fn, 'Escape':fn}. Cleared on leave. */
  UI.keys = function (map) { keyMap = map; };
  document.addEventListener('keydown', function (e) {
    if (e.target && /input|textarea|select/i.test(e.target.tagName)) {
      if (e.key === 'Escape') e.target.blur();
      if (!(e.key === 'Enter' && keyMap && keyMap.Enter)) return;
    }
    if (e.key === 'Escape' && UI.modalOpen()) { UI.closeModal(); e.preventDefault(); return; }
    if (!State.data.kbd) return;
    /* F opens the formula sheet from anywhere inside a game — handled globally
       rather than in each mode's key map, so no mode can forget it. */
    if ((e.key === 'f' || e.key === 'F') && !UI.modalOpen() && U.$('.gshell')) {
      e.preventDefault();
      Audio.play('open');
      UI.formulaSheet({ from: 'keyboard' });
      return;
    }
    if (!keyMap) return;
    var fn = keyMap[e.key];
    if (fn) { e.preventDefault(); fn(e); }
  });

  /* --------------------------------------------------------- shared widgets */
  /* A stem + optional table + optional figure block, used by every quiz mode. */
  UI.questionBlock = function (q) {
    var wrap = U.el('.stack');
    if (q.stem) U.add(wrap, U.el('.qstem', { html: U.mathHtml(q.stem) }));
    if (q.table) U.add(wrap, UI.table(q.table));
    if (q.figure && window.MQ.Figures) {
      var fig = window.MQ.Figures.build(q.figure);
      if (fig) U.add(wrap, U.el('.center', fig));
    }
    U.add(wrap, U.el('.qtext', { html: U.mathHtml(q.q) }));
    return wrap;
  };

  /* A horizontally scrollable table (§9.2 — the wrapper scrolls, not the page). */
  UI.table = function (spec) {
    var tbl = U.el('table');
    if (spec.head) {
      var tr = U.el('tr');
      spec.head.forEach(function (h) { U.add(tr, U.el('th', { html: U.mathHtml(h) })); });
      U.add(tbl, U.el('thead', tr));
    }
    var tb = U.el('tbody');
    (spec.rows || []).forEach(function (row, ri) {
      var tr2 = U.el('tr');
      row.forEach(function (c, ci) {
        var hit = spec.hit && spec.hit[0] === ri && spec.hit[1] === ci;
        U.add(tr2, U.el('td' + (hit ? '.hit' : ''), { html: U.mathHtml(String(c)) }));
      });
      U.add(tb, tr2);
    });
    U.add(tbl, tb);
    return U.el('.tblwrap' + (spec.tall ? '.tall' : ''), tbl);
  };

  /* Multiple-choice renderer shared by Rapid Fire, Drill, Survival, Rehab,
     Read the Display and the bosses. Owns the MIN_READ_MS timing (§9.5.3). */
  UI.choiceBlock = function (opts) {
    // opts: {q, onPick(idx, node, ms), letters, disabled}
    var q = opts.q;
    var shown = Date.now();
    var minMs = UI.readMs((q.stem || '') + ' ' + q.q);
    var wrap = U.el('.choices');
    var buttons = [];
    var done = false;
    (q.choices || []).forEach(function (c, i) {
      var b = U.el('button.choice', {
        onclick: function () {
          if (done) return;
          done = true;
          var ms = Date.now() - shown;
          opts.onPick(i, b, ms, minMs);
        }
      }, [
        U.el('.k', 'ABCD'[i] || String(i + 1)),
        U.el('.v', { html: U.mathHtml(String(c)) })
      ]);
      buttons.push(b);
      U.add(wrap, b);
    });
    if (State.data.kbd) {
      var map = {};
      ['1', '2', '3', '4'].forEach(function (k, i) {
        map[k] = function () { if (buttons[i] && !done) buttons[i].click(); };
      });
      UI.keys(map);
    }
    return {
      node: wrap, buttons: buttons, minMs: minMs,
      shownAt: shown,
      lock: function () { done = true; buttons.forEach(function (b) { b.disabled = true; }); },
      mark: function (picked, correct) {
        buttons.forEach(function (b, i) {
          if (i === correct) b.classList.add('right');
          else if (i === picked) b.classList.add('wrong');
          b.disabled = true;
        });
      },
      fifty: function (correct) {
        var wrongIdx = buttons.map(function (_, i) { return i; }).filter(function (i) { return i !== correct; });
        U.shuffle(wrongIdx).slice(0, 2).forEach(function (i) {
          buttons[i].classList.add('dead');
          buttons[i].disabled = true;
        });
      }
    };
  };

  /* Standard "why" reveal used after every answer. */
  UI.whyBlock = function (q) {
    return U.el('.why', { html: U.mathHtml(q.why || '') });
  };

  /* Numeric answer field with parse feedback — never eval (§6.3). */
  UI.numberField = function (opts) {
    var input = U.el('input.fld', {
      type: 'text', inputmode: 'decimal', autocomplete: 'off',
      placeholder: opts.placeholder || 'your answer',
      'aria-label': opts.label || 'Answer'
    });
    var hint = U.el('.tiny.dim', opts.hint || '');
    input.addEventListener('input', function () {
      Audio.throttled('typing', 45);
      var raw = input.value.trim();
      input.classList.remove('ok', 'no');
      if (!raw) { hint.textContent = opts.hint || ''; return; }
      var n = U.parseNumber(raw, opts);
      if (isFinite(n)) { hint.textContent = '= ' + U.round(n, 6); hint.className = 'tiny dim'; }
      else {
        var e = window.MQ.Expr.evalSafe(raw.replace(/[$,%\s]/g, ''));
        hint.textContent = e.ok ? '' : e.error;
        hint.className = 'tiny bad';
      }
    });
    return { node: U.el('.stack', [opts.label ? U.el('label.lbl', opts.label) : null, input, hint]), input: input, hint: hint };
  };

  /* ---------------------------------------------------------------- init */
  UI.init = function () {
    UI.applyTheme();
    UI.applyMotion();
    UI.measureChrome();
    window.addEventListener('resize', UI.measureChrome);
    window.addEventListener('orientationchange', function () { setTimeout(UI.measureChrome, 120); });
    window.addEventListener('hashchange', UI.handleRoute);
    State.onChange(function () { UI.syncHeader(); });
    UI.syncHeader();
  };

  window.MQ.UI = UI;
  window.UI = UI;
})();
