#!/bin/sh
# Runs the whole regime in dependency order (§8). Stops at the first failure —
# a content problem makes the browser tests meaningless.
#
#   sh tests/run-all.sh
#
# Playwright lives in the global node_modules in this environment.
set -e
cd "$(dirname "$0")/.."
export NODE_PATH=${NODE_PATH:-/opt/node22/lib/node_modules}

echo "=== 1/5 validate.js — content invariants ==="
node tests/validate.js
echo
echo "=== 2/5 smoke.js — every screen and mode, 390px and 360px ==="
node tests/smoke.js
echo
echo "=== 3/5 exploit.js — the spam bot and the honest bot ==="
node tests/exploit.js
echo
echo "=== 4/5 arcade.js — the arcade pays nothing ==="
node tests/arcade.js
echo
echo "=== 5/5 offline.js — subpath, service worker, no network ==="
node tests/offline.js
echo
echo "ALL GREEN"
