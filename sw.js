/* ============================================================================
   sw.js — cache-first service worker. Offline is the point (§2): the student
   opens this on a train with no signal.

   BUMP `CACHE` ON EVERY DEPLOY. Otherwise offline users keep serving the old
   version forever. tests/validate.js fails the build if PRECACHE drifts from
   the files on disk or from what index.html actually loads.

   Everything is relative so the app works from a GitHub Pages subpath
   (https://user.github.io/repo/) with no server configuration.
   ========================================================================== */
const CACHE = 'numbercrunch-v2';

const PRECACHE = [
  './',
  'index.html',
  'manifest.webmanifest',
  'assets/icon.svg',
  'assets/apple-touch-icon.png',
  'css/styles.css',
  'js/core/util.js',
  'js/core/expr.js',
  'js/core/units.js',
  'js/core/draw.js',
  'js/core/audio.js',
  'js/core/fx.js',
  'js/data/topics.js',
  'js/data/q-warmup.js',
  'js/data/q-a1.js',
  'js/data/q-a2.js',
  'js/data/q-m1.js',
  'js/data/q-m2.js',
  'js/data/q-f1.js',
  'js/data/q-s1.js',
  'js/data/q-s2.js',
  'js/data/q-a4.js',
  'js/data/q-m6.js',
  'js/data/q-m7.js',
  'js/data/q-f4.js',
  'js/data/q-f5.js',
  'js/data/q-s4.js',
  'js/data/q-s5.js',
  'js/data/q-n1.js',
  'js/data/q-n2.js',
  'js/data/flashcards.js',
  'js/data/annuity.js',
  'js/data/reference.js',
  'js/data/achievements.js',
  'js/data/shop.js',
  'js/data/networks.js',
  'js/data/pairs.js',
  'js/data/bosses.js',
  'js/core/state.js',
  'js/core/bank.js',
  'js/core/money.js',
  'js/core/net.js',
  'js/core/figures.js',
  'js/core/calc.js',
  'js/core/ui.js',
  'js/core/arcade.js',
  'js/games/rapid.js',
  'js/games/drill.js',
  'js/games/survival.js',
  'js/games/rehab.js',
  'js/games/pairs.js',
  'js/games/display.js',
  'js/games/crunch.js',
  'js/games/chain.js',
  'js/games/panic.js',
  'js/games/trek.js',
  'js/games/loanlab.js',
  'js/games/bearings.js',
  'js/games/critpath.js',
  'js/games/boss.js',
  'js/games/arcade-crush.js',
  'js/games/arcade-runner.js',
  'js/games/arcade-tower.js',
  'js/screens/home.js',
  'js/screens/play.js',
  'js/screens/study.js',
  'js/screens/progress.js',
  'js/screens/shop.js',
  'js/screens/reference.js',
  'js/screens/settings.js',
  'js/screens/extras.js',
  'js/app.js'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      /* Individually, so one 404 cannot fail the whole install. */
      .then(cache => Promise.all(PRECACHE.map(url =>
        cache.add(new Request(url, { cache: 'reload' })).catch(err => {
          console.warn('[sw] precache miss:', url, err && err.message);
        })
      )))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      /* §9.3 — this fires controllerchange even on a first visit, which is why
         js/app.js captures hadController BEFORE registering and ignores the
         event when there was no previous controller. */
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;   /* never touch third parties */

  /* Navigations: serve the shell so any #/route works offline, including a
     cold start straight into a deep link. */
  if (req.mode === 'navigate') {
    event.respondWith(
      caches.match('index.html')
        .then(hit => hit || caches.match('./'))
        .then(hit => hit || fetch(req))
        .catch(() => caches.match('index.html'))
    );
    return;
  }

  /* Everything else: cache first, then network, and cache what comes back so a
     file added after install still ends up available offline. */
  event.respondWith(
    caches.match(req).then(hit => {
      if (hit) return hit;
      return fetch(req).then(res => {
        if (res && res.status === 200 && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(() => hit);
    })
  );
});

/* Lets a future update prompt skip the wait without a reload race. */
self.addEventListener('message', event => {
  if (event.data === 'skipWaiting') self.skipWaiting();
});
