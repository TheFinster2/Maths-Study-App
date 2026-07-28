/* ============================================================================
   arcade.js — the ticket economy for the paid arcade (§5, §9.11).

   THE ARCADE PAYS NOTHING. No XP, no Credits, no achievements — only a high
   score. An endless runner paying even 1 XP/second beats studying, and the
   reference app nearly shipped exactly that. It is enforced structurally: this
   file and js/games/arcade-*.js never call UI.award(), and tests/validate.js
   fails the build if they ever do.

   The ticket clock runs only while an arcade game is on screen, so quitting to
   study does not burn the time you paid for.
   Namespace: window.MQ.Arcade
   ========================================================================== */
window.MQ = window.MQ || {};
(function () {
  'use strict';
  var U = window.MQ.U, State = window.MQ.State;
  var A = {};

  A.GAMES = [
    { id: 'crush', nm: 'Prime Crush', ic: '💠', route: '/arcade/crush',
      ds: '8×8 match-3 on number tiles. Match three equal values; a × tile clears its row.' },
    { id: 'runner', nm: 'Budget Runner', ic: '🏃', route: '/arcade/runner',
      ds: 'Endless runner. Jump the expenses, duck the overheads, collect the payslips.' },
    { id: 'tower', nm: 'Power Tower 2048', ic: '🔢', route: '/arcade/tower',
      ds: '4×4 merge up the powers of 2. Yes, it is that game.' }
  ];
  A.byId = function (id) {
    for (var i = 0; i < A.GAMES.length; i++) if (A.GAMES[i].id === id) return A.GAMES[i];
    return null;
  };

  A.msLeft = function () { return State.ticketLeft(); };
  A.open = function () { return A.msLeft() > 0; };
  A.timeLabel = function () { return U.fmtTime(A.msLeft() / 1000); };

  /* Buy playtime. Returns {ok} or {ok:false, why}. A broke player is refused
     and told why, rather than silently doing nothing (§8.5). */
  A.buyTicket = function (mins) {
    var t = null;
    window.MQ.SHOP.tickets.forEach(function (x) { if (x.mins === mins) t = x; });
    if (!t) return { ok: false, why: 'no such ticket' };
    if (State.data.coins < t.cost) {
      return { ok: false, why: 'You need ' + U.commas(t.cost - State.data.coins) + ' more Credits.' };
    }
    if (!State.spendCoins(t.cost)) return { ok: false, why: 'Not enough Credits.' };
    State.grantTicket(t.mins);
    return { ok: true, mins: t.mins, cost: t.cost };
  };

  /* A session ticker an arcade game starts on entry and stops on teardown.
     While it is not running, no time is consumed. onExpire fires once. */
  A.session = function (onTick, onExpire) {
    var timer = 0, lastAt = Date.now(), fired = false;
    /* State.ticket.until is an absolute deadline, so time passes whether the
       game is on screen or not. We compensate by crediting back any wall-clock
       time that elapsed while this session was NOT running. */
    function tick() {
      var now = Date.now();
      lastAt = now;
      var left = State.ticketLeft();
      if (onTick) onTick(left);
      if (left <= 0 && !fired) { fired = true; stop(); if (onExpire) onExpire(); }
    }
    function start() {
      if (timer) return;
      lastAt = Date.now();
      timer = setInterval(tick, 250);
      tick();
    }
    function stop() {
      if (!timer) return;
      clearInterval(timer);
      timer = 0;
      State.flush();
    }
    /* Pausing credits back the wall-clock time spent away from the screen. */
    var pausedAt = 0;
    function pause() {
      if (!timer) return;
      pausedAt = Date.now();
      stop();
    }
    function resume() {
      if (pausedAt) {
        State.pauseTicket(Date.now() - pausedAt);
        pausedAt = 0;
      }
      start();
    }
    return { start: start, stop: stop, pause: pause, resume: resume, left: State.ticketLeft };
  };

  /* High scores are the ONLY thing the arcade writes. */
  A.submitScore = function (gameId, score) {
    return State.hiscore(gameId, Math.round(score));
  };
  A.best = function (gameId) { return (State.data.hi || {})[gameId] || 0; };

  window.MQ.Arcade = A;
})();
