/* ============================================================================
   app.js — route registration and bootstrap. Loaded last.
   ========================================================================== */
(function () {
  'use strict';
  var MQ = window.MQ, U = MQ.U, State = MQ.State, UI = MQ.UI, Audio = MQ.Audio, FX = MQ.FX;

  /* §E6 — the build the page is RUNNING. Settings shows this next to the
     cache the service worker is SERVING, because "did my update land?" is
     otherwise unanswerable from inside the app, and a mismatch between the
     two is the exact symptom of a stale install. Bump it with the sw.js
     CACHE name; validate.js fails if they drift apart. */
  MQ.BUILD = 'numbercrunch-v3';

  /* ------------------------------------------------------------- routes --- */
  function reg(path, fn) { UI.route(path, fn); }

  reg('/', MQ.Screens.home);
  reg('/play', MQ.Screens.play);
  reg('/study', MQ.Screens.study);
  reg('/study/deck/:topic', MQ.Screens.deck);
  reg('/progress', MQ.Screens.progress);
  reg('/progress/:topic', MQ.Screens.topicDetail);
  reg('/shop', MQ.Screens.shop);
  reg('/reference', MQ.Screens.reference);
  reg('/reference/:id', MQ.Screens.referencePage);
  reg('/settings', MQ.Screens.settings);
  reg('/achievements', MQ.Screens.achievements);
  reg('/quests', MQ.Screens.quests);
  reg('/daily', MQ.Screens.daily);
  reg('/ascend', MQ.Screens.ascend);
  reg('/bosses', MQ.Screens.bosses);
  reg('/arcade', MQ.Screens.arcade);
  reg('/about', MQ.Screens.about);

  /* game modes */
  reg('/game/rapid', MQ.Games.rapid);
  reg('/game/drill', MQ.Games.drillPick);
  reg('/game/drill/:topic', MQ.Games.drill);
  reg('/game/survival', MQ.Games.survival);
  reg('/game/rehab', MQ.Games.rehab);
  reg('/game/pairs', MQ.Games.pairs);
  reg('/game/display', MQ.Games.display);
  reg('/game/crunch', MQ.Games.crunch);
  reg('/game/chain', MQ.Games.chain);
  reg('/game/panic', MQ.Games.panic);
  reg('/game/trek', MQ.Games.trek);
  reg('/game/loanlab', MQ.Games.loanlab);
  reg('/game/bearings', MQ.Games.bearings);
  reg('/game/critpath', MQ.Games.critpath);
  reg('/game/boss/:id', MQ.Games.boss);
  reg('/arcade/crush', MQ.Games.crush);
  reg('/arcade/runner', MQ.Games.runner);
  reg('/arcade/tower', MQ.Games.tower);

  /* -------------------------------------------------------------- boot --- */
  function boot() {
    State.load();
    Audio.on = State.data.sfx !== false;
    Audio.setVolume(State.data.vol == null ? 0.5 : State.data.vol);
    FX.enabled = State.data.fx !== false;
    UI.init();
    UI.handleRoute();

    /* §9.4 — a 200ms debounce with no flush loses progress when a mobile
       browser reclaims the tab. visibilitychange is the only event that fires
       reliably before that happens; pagehide covers the desktop/back cases. */
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') State.flush();
    });
    window.addEventListener('pagehide', function () { State.flush(); });

    /* WebAudio needs a user gesture before it will make a sound. */
    ['pointerdown', 'keydown'].forEach(function (evt) {
      window.addEventListener(evt, function once() {
        Audio.unlock();
        window.removeEventListener(evt, once);
      }, { once: true });
    });

    /* Nav taps get a click sound without every nav link knowing about audio. */
    U.$$('.nav a').forEach(function (a) {
      a.addEventListener('click', function () { Audio.play('nav'); });
    });

    State.touchStreakOnFirstPlay = true;
    registerSW();
  }

  /* --------------------------------------------------------------- PWA --- */
  function registerSW() {
    if (!('serviceWorker' in navigator)) return;
    if (location.protocol === 'file:') return;      // SWs never register from file://

    /* §9.3 — clients.claim() fires controllerchange even on a first visit, so
       a naive "reload on controllerchange" reloads every first load. Capture
       whether there was a controller BEFORE registering, and ignore the event
       when there wasn't one. */
    /* §9.3 vs §E4 — this flag has to be able to CHANGE. Capturing it once at
       boot suppresses the first-load self-reload correctly, but it also
       suppresses every later update for the rest of that session: a student
       who installs the app and keeps it open sees a new version download,
       install and claim the page, and the reload never comes because
       hadController is still false from ten minutes ago. The first claim is
       the one to ignore; after it, the page IS controlled, and the next
       controllerchange is a real update. tests/update.js caught this. */
    var hadController = !!navigator.serviceWorker.controller;

    /* §E3 — updateViaCache:'none'. Browsers will happily serve sw.js itself
       from the HTTP cache for up to 24 hours, so a student can be a day
       behind an update while the app looks perfectly healthy. */
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(function (reg) {
      MQ.swReg = reg;

      /* §E2 — check reg.waiting BEFORE calling update(). A worker that
         finished downloading on the PREVIOUS visit is already sitting in
         `waiting` at boot, and update() does not re-announce it: no
         updatefound fires, so a chain that only listens for the event never
         notices the update it already has. Look first, then poll. */
      if (reg.waiting) activate(reg.waiting);

      reg.addEventListener('updatefound', function () {
        var sw = reg.installing;
        if (!sw) return;
        sw.addEventListener('statechange', function () {
          if (sw.state === 'installed' && navigator.serviceWorker.controller) activate(sw);
        });
      });

      reg.update().catch(function () { /* offline — nothing to check against */ });
    }).catch(function (e) {
      console.warn('service worker registration failed:', e && e.message);
    });

    function activate(worker) {
      UI.toast('A new version is ready', 'good', 2000);
      try { worker.postMessage('skipWaiting'); } catch (e) { /* older browsers */ }
    }

    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (!hadController) {
        hadController = true;                       // claimed for the first time
        return;                                     // nothing to refresh yet
      }
      UI.toast('Updated — reloading', 'good', 1200);
      setTimeout(function () { location.reload(); }, 900);
    });

    /* §E7 — a PWA on a phone is rarely reloaded; it is backgrounded and
       resumed for weeks. Check on resume, throttled, so a long-lived install
       still finds updates without hammering the network on every tab switch. */
    var lastCheck = Date.now();
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastCheck < 30 * 60 * 1000) return;
      lastCheck = Date.now();
      if (MQ.swReg) MQ.swReg.update().catch(function () {});
    });
  }

  /* §E5 — the escape hatch. When a student is looking at a stale build and
     nothing above has rescued them, this is the one button that always works:
     drop every cache, unregister every worker, reload from the network. */
  MQ.forceRefresh = function () {
    var jobs = [];
    if (window.caches && caches.keys) {
      jobs.push(caches.keys().then(function (names) {
        return Promise.all(names.map(function (n) { return caches.delete(n); }));
      }));
    }
    if ('serviceWorker' in navigator && navigator.serviceWorker.getRegistrations) {
      jobs.push(navigator.serviceWorker.getRegistrations().then(function (rs) {
        return Promise.all(rs.map(function (r) { return r.unregister(); }));
      }));
    }
    return Promise.all(jobs).catch(function () {}).then(function () {
      /* State lives in localStorage, which none of the above touches — a
         force refresh costs the student nothing but the download. */
      location.reload();
    });
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  window.MQ.boot = boot;
})();
