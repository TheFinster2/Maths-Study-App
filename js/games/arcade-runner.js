/* ============================================================================
   arcade-runner.js — 🏃 Budget Runner. Endless canvas runner: jump the expenses,
   duck under the overheads, collect the payslips.

   PAYS NOTHING (§9.11). No UI.award() in this file. An endless runner that paid
   even 1 XP/second would be a better farm than studying — the reference app
   nearly shipped that.
   ========================================================================== */
window.MQ = window.MQ || {};
window.MQ.Games = window.MQ.Games || {};
(function () {
  'use strict';
  var MQ = window.MQ, U = MQ.U, UI = MQ.UI, Arcade = MQ.Arcade, D = MQ.Draw, Audio = MQ.Audio, FX = MQ.FX;

  MQ.Games.runner = function (root) {
    if (!Arcade.open()) { MQ.Games.arcadeClosed(root, 'runner'); return; }

    var W = Math.min(340, Math.max(280, window.innerWidth - 40));
    var H = 220;
    var ended = false, raf = 0;
    var score = 0, dist = 0, speed = 3.4;
    var ground = H - 34;
    var player = { x: 44, y: ground, vy: 0, h: 26, ducking: false, onGround: true };
    var obstacles = [], coins = [];
    var spawnIn = 60, coinIn = 90;

    var timeChip = UI.chip(Arcade.timeLabel(), 'warn');
    var scoreChip = UI.chip('0');
    var shell = UI.gameShell('🏃 Budget Runner', {
      sub: 'Arcade — no XP',
      meta: [timeChip, scoreChip, UI.chip('best ' + U.commas(Arcade.best('runner')))],
      backTo: '/arcade',
      help: 'Tap the left half of the screen (or press Space / ↑) to jump, the right half (or ↓) to duck. Jump the low expenses, duck under the high overheads, and grab payslips for points. Pays nothing but a high score.'
    });

    var session = Arcade.session(
      function (left) { timeChip.textContent = U.fmtTime(left / 1000); },
      function () { Audio.play('ticketOut'); die('time'); }
    );
    session.start();

    var made = D.make(W, H, 'game');
    var ctx = made.ctx, P = made.P;
    var wrap = U.el('.card.tight', [
      U.el('.center', made.canvas),
      U.el('.row', { style: { marginTop: '6px' } }, [
        U.el('button.btn.sm.grow', { onclick: jump }, '⬆️ Jump'),
        U.el('button.btn.sm.grow', {
          onpointerdown: function () { duck(true); },
          onpointerup: function () { duck(false); },
          onpointerleave: function () { duck(false); }
        }, '⬇️ Duck'),
        U.el('button.btn.sm.ghost', { onclick: function () { die('quit'); } }, 'End')
      ])
    ]);
    U.add(shell.body, [
      U.el('.card.tight', U.el('.tiny.dim', 'Spend Credits, earn nothing but bragging rights.')),
      wrap
    ]);

    made.canvas.addEventListener('pointerdown', function (e) {
      var r = made.canvas.getBoundingClientRect();
      if (e.clientX - r.left < r.width / 2) jump();
      else { duck(true); setTimeout(function () { duck(false); }, 420); }
    });
    UI.keys({
      ' ': jump, ArrowUp: jump,
      ArrowDown: function () { duck(true); setTimeout(function () { duck(false); }, 420); }
    });
    UI.onLeave(function () { ended = true; if (raf) cancelAnimationFrame(raf); session.pause(); });

    function jump() {
      if (ended || !player.onGround) return;
      player.vy = -8.2;
      player.onGround = false;
      Audio.play('jump');
    }
    function duck(on) {
      if (ended) return;
      if (on && !player.ducking) Audio.play('duck');
      player.ducking = on;
    }

    function spawn() {
      /* Two shapes: a low box you jump, and a high beam you duck under.
         Never both at once — an unavoidable pair is the runner equivalent of
         §9.9's unanswerable question. */
      var high = Math.random() < 0.4;
      obstacles.push(high
        ? { x: W + 20, y: ground - 44, w: 26, h: 20, high: true, label: '📉' }
        : { x: W + 20, y: ground - 20, w: 20, h: 20, high: false, label: '💸' });
    }
    function spawnCoin() {
      coins.push({ x: W + 20, y: ground - (Math.random() < 0.5 ? 22 : 52), r: 7, got: false });
    }

    function step() {
      raf = 0;
      if (ended) return;
      /* -- physics ------------------------------------------------------- */
      player.vy += 0.52;
      player.y += player.vy;
      if (player.y >= ground) { player.y = ground; player.vy = 0; player.onGround = true; }
      var ph = player.ducking && player.onGround ? 14 : player.h;

      dist += speed;
      score = Math.floor(dist / 12);
      speed = Math.min(8.5, 3.4 + dist / 2600);

      if (--spawnIn <= 0) { spawn(); spawnIn = Math.round(52 + Math.random() * 46 - speed * 2); }
      if (--coinIn <= 0) { spawnCoin(); coinIn = Math.round(70 + Math.random() * 90); }

      obstacles.forEach(function (o) { o.x -= speed; });
      coins.forEach(function (c) { c.x -= speed; });
      obstacles = obstacles.filter(function (o) { return o.x > -40; });
      coins = coins.filter(function (c) { return c.x > -40 && !c.got; });

      /* -- collisions ---------------------------------------------------- */
      var px = player.x, py = player.y - ph, pw = 18;
      for (var i = 0; i < obstacles.length; i++) {
        var o = obstacles[i];
        if (px + pw > o.x && px < o.x + o.w && py < o.y + o.h && py + ph > o.y) { die('crash'); return; }
      }
      coins.forEach(function (c) {
        if (Math.abs(c.x - (px + pw / 2)) < 14 && Math.abs(c.y - (py + ph / 2)) < 18) {
          c.got = true;
          score += 25;
          Audio.play('coin');
          FX.burst(0, 0, null, 0);          // no-op position; sound carries it
        }
      });

      draw(ph);
      raf = requestAnimationFrame(step);
    }

    function draw(ph) {
      ctx.clearRect(0, 0, W, H);
      /* ground */
      ctx.strokeStyle = P.line; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(0, ground + 2); ctx.lineTo(W, ground + 2); ctx.stroke();
      /* scrolling ticks so the speed reads visually */
      ctx.strokeStyle = P.line; ctx.lineWidth = 1;
      for (var t = -(dist % 40); t < W; t += 40) {
        ctx.beginPath(); ctx.moveTo(t, ground + 6); ctx.lineTo(t + 12, ground + 6); ctx.stroke();
      }
      /* player */
      ctx.fillStyle = P.accent;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(player.x, player.y - ph, 18, ph, 4);
      else ctx.rect(player.x, player.y - ph, 18, ph);
      ctx.fill();
      /* obstacles */
      obstacles.forEach(function (o) {
        ctx.fillStyle = o.high ? P.warn : P.bad;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(o.x, o.y, o.w, o.h, 3);
        else ctx.rect(o.x, o.y, o.w, o.h);
        ctx.fill();
        D.font(ctx, 11);
        ctx.fillStyle = P.panel;
        ctx.textAlign = 'center';
        ctx.fillText(o.high ? '↓' : '↑', o.x + o.w / 2, o.y + o.h / 2);
        ctx.textAlign = 'left';
      });
      /* coins */
      coins.forEach(function (c) {
        ctx.fillStyle = P.good;
        ctx.beginPath(); ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = P.panel;
        D.font(ctx, 9); ctx.textAlign = 'center';
        ctx.fillText('$', c.x, c.y + 0.5);
        ctx.textAlign = 'left';
      });
      D.font(ctx, 12, 800);
      ctx.fillStyle = P.ink;
      ctx.fillText(U.commas(score), 8, 14);
      scoreChip.textContent = U.commas(score);
    }

    /* NOTE: no UI.award() anywhere in this file (§9.11). */
    function die(reason) {
      if (ended) return;
      ended = true;
      if (raf) cancelAnimationFrame(raf);
      session.stop();
      if (reason === 'crash') { Audio.play('crashed'); FX.shake(9); }
      var best = Arcade.submitScore('runner', score);
      if (best) { Audio.play('newBest'); FX.confetti(50); }
      setTimeout(function () {
        UI.modal({
          title: reason === 'time' ? '⏰ Ticket expired' : reason === 'quit' ? '🏃 Run ended' : '💥 Crashed',
          sub: 'Score ' + U.commas(score) + (best ? ' — new personal best!' : ' · best ' + U.commas(Arcade.best('runner'))),
          body: U.el('.stack', [
            U.el('.why', 'No XP, no Credits, no achievements — only the number. That is deliberate: a runner that paid XP would be a better farm than studying.'),
            U.el('.spread', [U.el('span.sub', 'Distance'), U.el('strong', U.commas(Math.round(dist / 12)) + ' m')]),
            U.el('.spread', [U.el('span.sub', 'Ticket left'), U.el('strong', Arcade.timeLabel())])
          ]),
          dismissable: false,
          buttons: [
            Arcade.open() ? { label: '↻ Again', pri: true, onclick: function () { UI.go('/arcade/runner'); UI.handleRoute(); } } : null,
            { label: 'Back to the arcade', onclick: function () { UI.go('/arcade'); } }
          ].filter(Boolean)
        });
      }, 380);
    }

    Audio.play('arcadeIn');
    step();
  };
})();
