/* ============================================================================
   fingerprint.js — bump the service worker cache version (addendum §E1).

   Shipping a change to a precached file without bumping CACHE leaves every
   installed student serving the old code forever, and nothing about that is
   visible while developing: a dev reload goes to the network, so the bug only
   exists for the people who already have the app.

   So the version bump is not a thing to remember. validate.js recomputes the
   fingerprint of every precached file and fails when it no longer matches the
   one recorded in sw.js. This script is how you clear that failure: it bumps
   CACHE to the next version and records the new fingerprint, in one edit, so
   the two can never drift apart.

   Run: node tests/fingerprint.js          (bump and record)
        node tests/fingerprint.js --check  (report only, exit 1 on drift)
   ========================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const SW = path.join(ROOT, 'sw.js');

/* Shared with validate.js so both sides compute it the same way. */
function fingerprint(swSrc) {
  const m = swSrc.match(/PRECACHE\s*=\s*\[([\s\S]*?)\]/);
  if (!m) return null;
  const listed = (m[1].match(/'[^']+'|"[^"]+"/g) || []).map(s => s.slice(1, -1));
  const h = crypto.createHash('sha256');
  listed.slice().sort().forEach(rel => {
    if (rel === './') return;                       // an alias for index.html
    const p = path.join(ROOT, rel);
    h.update(rel + '\0');
    h.update(fs.existsSync(p) ? fs.readFileSync(p) : Buffer.from('MISSING'));
    h.update('\0');
  });
  return h.digest('hex').slice(0, 16);
}
module.exports = { fingerprint };

if (require.main !== module) return;

const src = fs.readFileSync(SW, 'utf8');
const want = fingerprint(src);
const have = (src.match(/PRECACHE_FINGERPRINT\s*=\s*'([^']*)'/) || [])[1];
const version = (src.match(/CACHE\s*=\s*'([^']+)'/) || [])[1];

if (want === have) {
  console.log('up to date — ' + version + ' @ ' + have);
  process.exit(0);
}

if (process.argv.includes('--check')) {
  console.log('DRIFT: precached files have changed since ' + version);
  console.log('  recorded: ' + have + '\n  actual:   ' + want);
  console.log('  fix: node tests/fingerprint.js');
  process.exit(1);
}

/* --record re-hashes without bumping, for when the version is already correct
   for what is about to ship and only the recorded hash is behind. */
const bumped = process.argv.includes('--record')
  ? version
  : version.replace(/v(\d+)$/, (_, n) => 'v' + (Number(n) + 1));
if (bumped === version && !process.argv.includes('--record')) {
  console.error('cannot bump "' + version + '" — it must end in v<number>');
  process.exit(1);
}

/* MQ.BUILD is what Settings shows the student, and validate.js asserts the two
   agree — so bump it in the same breath rather than in a later commit.

   This has to happen BEFORE the fingerprint is computed: js/app.js is itself
   precached, so writing it afterwards would leave the recorded hash stale by
   exactly this edit, and the check would fail the moment it was written. */
const appPath = path.join(ROOT, 'js', 'app.js');
const app = fs.readFileSync(appPath, 'utf8');
if (/MQ\.BUILD\s*=\s*'[^']*'/.test(app)) {
  fs.writeFileSync(appPath, app.replace(/MQ\.BUILD\s*=\s*'[^']*'/, "MQ.BUILD = '" + bumped + "'"));
  console.log('js/app.js MQ.BUILD → ' + bumped);
}

const settled = fingerprint(src);
let out = src.replace(/CACHE\s*=\s*'[^']+'/, "CACHE = '" + bumped + "'");
out = out.replace(/PRECACHE_FINGERPRINT\s*=\s*'[^']*'/, "PRECACHE_FINGERPRINT = '" + settled + "'");
fs.writeFileSync(SW, out);
console.log(version + ' → ' + bumped);
console.log('fingerprint ' + (have || '(none)') + ' → ' + settled);
