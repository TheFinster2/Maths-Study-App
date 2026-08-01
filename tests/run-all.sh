#!/bin/sh
# Runs the whole regime in dependency order (§8). Stops at the first failure —
# a content problem makes the browser tests meaningless.
#
#   sh tests/run-all.sh
#
# Playwright lives in the global node_modules in this environment.
#
# break.js is last and takes by far the longest: it deletes each guard in turn
# and re-runs the test that is supposed to catch it, so it runs the rest of the
# suite many times over. Skip it while iterating with SKIP_BREAK=1 — but never
# before a deploy. It is the only thing that can tell you which of these tests
# would still pass with the fix they cover removed.
set -e
cd "$(dirname "$0")/.."
export NODE_PATH=${NODE_PATH:-/opt/node22/lib/node_modules}

echo "=== 1/8 validate.js — content invariants ==="
node tests/validate.js
echo
echo "=== 2/8 smoke.js — every screen and mode, 390px and 360px ==="
node tests/smoke.js
echo
echo "=== 3/8 exploit.js — the spam bot and the honest bot ==="
node tests/exploit.js
echo
echo "=== 4/8 arcade.js — the arcade pays nothing ==="
node tests/arcade.js
echo
echo "=== 5/8 offline.js — subpath, service worker, no network ==="
node tests/offline.js
echo
echo "=== 6/8 update.js — deploy a new version to a running install ==="
node tests/update.js
echo
echo "=== 7/8 perf.js — interaction cost at 6x CPU throttling ==="
node tests/perf.js
echo

if [ -n "$SKIP_BREAK" ]; then
  echo "=== 8/8 break.js — SKIPPED (SKIP_BREAK is set) ==="
else
  echo "=== 8/8 break.js — every guard proven load-bearing ==="
  node tests/break.js
fi
echo
echo "ALL GREEN"
