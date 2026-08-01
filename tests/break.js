/* ============================================================================
   break.js — prove every guard actually fails without its fix (addendum §A).

   A test that passes with the guard removed is worthless, and you cannot know
   which of your tests those are without checking. This script copies the app to
   a temp directory, deletes ONE specific guard with a regex, runs the test that
   is supposed to catch it, and asserts the test FAILS.

   Two safety rails, both from the addendum:
     · assert the regex actually matched — otherwise "the test failed" might just
       mean the patch did nothing and the failure is unrelated
     · assert the patched file still PARSES (new Function on the source) —
       otherwise you get a syntax error and congratulate yourself on coverage

   Run: NODE_PATH=/opt/node22/lib/node_modules node tests/break.js
   ========================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
let fails = 0, checks = 0;

/* Same computation as tests/fingerprint.js, but rooted at an arbitrary tree so
   it can be applied to the mutated copy. */
function fingerprintIn(root, swSrc) {
  const m = swSrc.match(/PRECACHE\s*=\s*\[([\s\S]*?)\]/);
  if (!m) return null;
  const listed = (m[1].match(/'[^']+'|"[^"]+"/g) || []).map(s => s.slice(1, -1));
  const h = crypto.createHash('sha256');
  listed.slice().sort().forEach(rel => {
    if (rel === './') return;
    const p = path.join(root, rel);
    h.update(rel + '\0');
    h.update(fs.existsSync(p) ? fs.readFileSync(p) : Buffer.from('MISSING'));
    h.update('\0');
  });
  return h.digest('hex').slice(0, 16);
}

function ok(cond, msg, detail) {
  checks++;
  if (cond) console.log('  ok    ' + msg);
  else { fails++; console.log('  FAIL  ' + msg + (detail ? '\n        ' + detail : '')); }
}

/* ------------------------------------------------------------------ copying */
function copyTree(src, dst, skip) {
  fs.mkdirSync(dst, { recursive: true });
  for (const name of fs.readdirSync(src)) {
    if (skip.includes(name)) continue;
    const s = path.join(src, name), d = path.join(dst, name);
    const st = fs.statSync(s);
    if (st.isDirectory()) copyTree(s, d, skip);
    else fs.copyFileSync(s, d);
  }
}

/* ============================================================ the mutations
   Each entry removes exactly one guard and names the test that must notice.
   `find` must match, `parses` keeps us honest about syntax errors.            */
const MUTATIONS = [
  {
    id: 'accuracy-gate',
    what: 'the 50% accuracy gate on the completion bonus (§9.5.1)',
    file: 'js/core/ui.js',
    find: /if \(acc < UI\.MIN_BONUS_ACCURACY\) bonus = 0;/,
    replace: 'if (false) bonus = 0;',
    test: 'tests/exploit.js'
  },
  {
    id: 'sample-size-gate',
    what: 'the minimum-questions gate on the completion bonus',
    file: 'js/core/ui.js',
    find: /else if \(answered == null \|\| answered < UI\.MIN_BONUS_ANSWERS\) bonus = 0;/,
    replace: 'else if (false) bonus = 0;',
    test: 'tests/exploit.js'
  },
  {
    id: 'read-time-gate',
    what: 'the minimum read time, so instant answers pay (§9.5.3)',
    file: 'js/core/ui.js',
    find: /if \(ms != null && ms < floor\) \{ p\.fast\+\+; return 0; \}/,
    replace: 'if (false) { p.fast++; return 0; }',
    test: 'tests/exploit.js'
  },
  {
    id: 'wrong-answer-penalty',
    what: 'the XP penalty for wrong answers (§9.5.2)',
    file: 'js/core/ui.js',
    find: /p\.xp = Math\.max\(0, p\.xp - Math\.round\(6 \* weight\(diff\)\)\);/,
    replace: 'p.xp = p.xp;',
    test: 'tests/exploit.js'
  },
  {
    id: 'panic-net-scoring',
    what: 'net scoring on the Conversion Panic grid (§9.6)',
    file: 'js/games/panic.js',
    find: /for \(var i = 0; i < net; i\+\+\) pool\.right\(1, 9999, 0\);/,
    replace: 'for (var i = 0; i < right; i++) pool.right(1, 9999, 0);',
    test: 'tests/exploit.js'
  },
  {
    id: 'hidden-override',
    what: '[hidden]{display:none!important}, so a closed modal keeps eating clicks (§9.1)',
    file: 'css/styles.css',
    find: /\[hidden\] \{ display: none !important; \}/,
    replace: '/* removed */',
    test: 'tests/smoke.js'
  },
  {
    id: 'controllerchange-guard',
    what: 'the hadController check, so a first load reloads itself (§9.3)',
    file: 'js/app.js',
    find: /if \(!hadController\) \{\n        hadController = true;[^\n]*\n        return;[^\n]*\n      \}/,
    replace: '',
    test: 'tests/offline.js'
  },
  {
    id: 'controllerchange-latch',
    what: 'the latch, so a session that started uncontrolled never applies an update (§E4)',
    file: 'js/app.js',
    find: /hadController = true;(\s*\/\/ claimed for the first time)/,
    replace: '',
    test: 'tests/update.js'
  },
  {
    id: 'arcade-pays',
    what: 'the arcade paying nothing — make Prime Crush award XP (§9.11)',
    file: 'js/games/arcade-crush.js',
    find: /var best = Arcade\.submitScore\('crush', score\);/,
    replace: "var best = Arcade.submitScore('crush', score); window.MQ.UI.award({ xp: score, accuracy: 1, answered: 20, quiet: true });",
    test: 'tests/arcade.js'
  },
  {
    id: 'tier-filter',
    what: 'the question-tier filter, so Warm-up serves the whole bank',
    file: 'js/core/bank.js',
    find: /if \(t\.diffMax < 3\) out = out\.filter\(function \(q\) \{ return q\.diff <= t\.diffMax; \}\);/,
    replace: '',
    test: 'tests/smoke.js'
  },
  {
    id: 'object-object',
    what: 'passing html as ATTRS in Conversion Panic, so every cell stringifies again',
    file: 'js/games/panic.js',
    /* Reproduce the bug, do not merely delete the fix: move html back to the
       third argument, where U.el treats it as a CHILD and stringifies it. */
    find: /html: U\.mathHtml\(opt\),\n        style: \{ minHeight: '48px' \},\n        onclick: function \(\) \{ answer\(opt\); \}\n      \}\)\);/,
    replace: "style: { minHeight: '48px' },\n        onclick: function () { answer(opt); }\n      }, { html: U.mathHtml(opt) }));",
    test: 'tests/smoke.js'
  },
  {
    id: 'results-review',
    what: 'the way back to the worked solution from the results modal (§H1)',
    file: 'js/core/ui.js',
    find: /if \(working\) buttons\.push\(\{ label: '📖 Review the working', onclick: review \}\);/,
    replace: '',
    test: 'tests/smoke.js'
  },
  {
    id: 'rank-reconcile',
    what: 'the line reconciling a cheerful title with a poor grade (§H4)',
    file: 'js/core/ui.js',
    find: /if \(spec\.outcome === 'win' && acc < 0\.7\) \{/,
    replace: 'if (false) {',
    test: 'tests/smoke.js'
  },
  {
    id: 'motion-css',
    what: 'the data-motion rules, so the in-app switch stops reaching CSS (§G4)',
    file: 'css/styles.css',
    find: /:root\[data-motion="off"\] \*,\n:root\[data-motion="off"\] \*::before,\n:root\[data-motion="off"\] \*::after \{[^}]*\}/,
    replace: '/* removed */',
    test: 'tests/smoke.js'
  },
  {
    id: 'webkit-flip',
    what: 'the -webkit- 3D properties, so Safari renders the card flat (§G3)',
    file: 'css/styles.css',
    find: /-webkit-perspective: 1000px; /,
    replace: '',
    test: 'tests/smoke.js'
  },
  {
    id: 'palette-cache',
    what: 'the palette cache, so every figure forces a style recalculation (§G1)',
    file: 'js/core/draw.js',
    find: /if \(paletteCache\) return paletteCache;/,
    replace: '',
    test: 'tests/perf.js'
  },
  {
    id: 'stale-precache',
    what: 'the version bump — change a precached file and leave CACHE alone (§E1)',
    file: 'css/styles.css',
    find: /^\/\* /,
    replace: '/* a change that ships without a version bump\n/* ',
    test: 'tests/validate.js',
    /* Applied AFTER the copy is re-fingerprinted, so this is genuinely "the
       file changed and the recorded fingerprint did not". */
    after: function (dir) {
      const p = path.join(dir, 'sw.js');
      const s = fs.readFileSync(p, 'utf8');
      fs.writeFileSync(p, s.replace(/PRECACHE_FINGERPRINT\s*=\s*'[^']*'/, "PRECACHE_FINGERPRINT = '0000000000000000'"));
    }
  },
  {
    id: 'answer-index',
    what: 'the stored-key convention, by moving one answer off index 0',
    file: 'js/data/q-f1.js',
    find: /choices: \['\$1,041\.20', '\$1,141\.20', '\$1,038\.60', '\$1,096\.00'\], a: 0,/,
    replace: "choices: ['$1,141.20', '$1,041.20', '$1,038.60', '$1,096.00'], a: 0,",
    test: 'tests/validate.js'
  }
];

/* --------------------------------------------------------------------- run */
console.log('Proving each guard is load-bearing (' + MUTATIONS.length + ' mutations)\n');

const only = process.argv[2];
const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-break-'));

for (const m of MUTATIONS) {
  if (only && m.id !== only) continue;
  const dir = path.join(tmpBase, m.id);
  copyTree(ROOT, dir, ['.git', 'node_modules']);

  const target = path.join(dir, m.file);
  const src = fs.readFileSync(target, 'utf8');

  /* Rail 1: the patch must actually match something. */
  if (!m.find.test(src)) {
    fails++; checks++;
    console.log('  FAIL  [' + m.id + '] the mutation pattern did not match ' + m.file +
                ' — the guard may have been renamed, so this mutation is not testing anything');
    continue;
  }
  const patched = src.replace(m.find, m.replace);
  fs.writeFileSync(target, patched);

  /* Rail 2: the patched file must still parse, or we would "fail" on a syntax
     error and wrongly believe the guard is covered. */
  if (/\.js$/.test(m.file)) {
    try { new Function(patched); }
    catch (e) {
      fails++; checks++;
      console.log('  FAIL  [' + m.id + '] the patched ' + m.file + ' no longer parses (' + e.message + ')');
      continue;
    }
  }

  /* Re-record the precache fingerprint in the COPY. Every mutation edits a
     precached file, so without this the §E1 drift check fires for all of
     them and validate.js would "catch" mutations it knows nothing about —
     the exact false confidence this script exists to prevent. Re-recording
     leaves the mutation as the only real difference. */
  const swFile = path.join(dir, 'sw.js');
  if (fs.existsSync(swFile)) {
    const swSrc = fs.readFileSync(swFile, 'utf8');
    const fp = fingerprintIn(dir, swSrc);
    if (fp) fs.writeFileSync(swFile, swSrc.replace(/PRECACHE_FINGERPRINT\s*=\s*'[^']*'/, "PRECACHE_FINGERPRINT = '" + fp + "'"));
  }
  /* Mutations that target the fingerprint itself have to land after that. */
  if (m.after) m.after(dir);

  /* Now the test must FAIL. */
  let exit = 0, out = '';
  try {
    out = execFileSync(process.execPath, [m.test], {
      cwd: dir,
      env: Object.assign({}, process.env, { NODE_PATH: process.env.NODE_PATH || '/opt/node22/lib/node_modules' }),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 600000
    });
  } catch (e) {
    exit = e.status == null ? 1 : e.status;
    out = (e.stdout || '') + (e.stderr || '');
  }
  /* Rail 3: a non-zero exit is not proof. A mutation can make the suite
     CRASH — a throw, a hang, a timeout — and then "the test failed" says
     nothing about whether any check covers the guard. Demand a reported FAIL
     line, so we know a specific assertion noticed. */
  const failLine = out.match(/^ +FAIL {2}.*$/m);
  const caught = exit !== 0 && !!failLine;
  const why = !failLine && exit !== 0
    ? 'the suite exited ' + exit + ' but reported no FAIL — it crashed rather than caught this:\n        ' +
      (out.trim().split('\n').filter(l => /Error|error:|at /.test(l))[0] || out.trim().slice(-160))
    : 'the test still PASSED with the guard gone — it is not covering this';
  ok(caught, '[' + m.id + '] ' + path.basename(m.test) + ' catches removing ' + m.what, caught ? '' : why);
  if (caught) console.log('          → ' + failLine[0].trim().slice(0, 118));
  fs.rmSync(dir, { recursive: true, force: true });
}

fs.rmSync(tmpBase, { recursive: true, force: true });
console.log('\n' + '─'.repeat(60));
console.log(fails === 0 ? 'PASS — ' + checks + ' guards proven load-bearing'
                        : 'FAIL — ' + fails + ' of ' + checks + ' guards are NOT actually covered');
process.exit(fails === 0 ? 0 : 1);
