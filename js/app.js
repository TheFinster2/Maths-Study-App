/* ============================================================================
   app.js — route registration and bootstrap. Loaded last.
   ========================================================================== */
(function () {
  'use strict';
  var MQ = window.MQ, U = MQ.U, State = MQ.State, UI = MQ.UI, Audio = MQ.Audio, FX = MQ.FX;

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
    var hadController = !!navigator.serviceWorker.controller;

    navigator.serviceWorker.register('sw.js').then(function (reg) {
      reg.addEventListener('updatefound', function () { /* new version downloading */ });
    }).catch(function (e) {
      console.warn('service worker registration failed:', e && e.message);
    });

    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (!hadController) return;                   // first load — nothing to refresh
      UI.toast('Updated — reloading', 'good', 1200);
      setTimeout(function () { location.reload(); }, 900);
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  window.MQ.boot = boot;
})();
