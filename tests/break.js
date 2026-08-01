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

const ROOT = path.join(__dirname, '..');
let fails = 0, checks = 0;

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
    find: /if \(!hadController\) return;/,
    replace: '',
    test: 'tests/offline.js'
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
  const caught = exit !== 0;
  const firstFail = (out.match(/^ +FAIL {2}.*$/m) || ['(no FAIL line)'])[0].trim();
  ok(caught, '[' + m.id + '] ' + path.basename(m.test) + ' catches removing ' + m.what,
     caught ? '' : 'the test still PASSED with the guard gone — it is not covering this');
  if (caught) console.log('          → ' + firstFail.slice(0, 118));
  fs.rmSync(dir, { recursive: true, force: true });
}

fs.rmSync(tmpBase, { recursive: true, force: true });
console.log('\n' + '─'.repeat(60));
console.log(fails === 0 ? 'PASS — ' + checks + ' guards proven load-bearing'
                        : 'FAIL — ' + fails + ' of ' + checks + ' guards are NOT actually covered');
process.exit(fails === 0 ? 0 : 1);
