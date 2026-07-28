/* ============================================================================
   arcade-crush.js — 💠 Prime Crush. 8×8 match-3 on number tiles.
   Match three or more equal values in a line. A × tile clears its whole row.

   PAYS NOTHING. No UI.award() call appears in this file, by design (§9.11).
   ========================================================================== */
window.MQ = window.MQ || {};
window.MQ.Games = window.MQ.Games || {};
(function () {
  'use strict';
  var MQ = window.MQ, U = MQ.U, UI = MQ.UI, Arcade = MQ.Arcade, Audio = MQ.Audio, FX = MQ.FX;

  var N = 8;
  var VALUES = [2, 3, 5, 7, 11, 13];        // primes, hence the name
  var WILD = '×';

  MQ.Games.crush = function (root) {
    if (!Arcade.open()) { MQ.Games.arcadeClosed(root, 'crush'); return; }

    var grid = [], score = 0, moves = 0, ended = false;
    var sel = null, busy = false;

    var timeChip = UI.chip(Arcade.timeLabel(), 'warn');
    var scoreChip = UI.chip('0');
    var shell = UI.gameShell('💠 Prime Crush', {
      sub: 'Arcade — no XP',
      meta: [timeChip, scoreChip, UI.chip('best ' + U.commas(Arcade.best('crush')))],
      backTo: '/arcade',
      help: 'Swap two neighbouring tiles to line up three or more equal numbers. A × tile clears its entire row. Pure time-wasting: the arcade pays no XP and no Credits, only a high score.'
    });

    var session = Arcade.session(
      function (left) { timeChip.textContent = U.fmtTime(left / 1000); },
      function () { Audio.play('ticketOut'); finish('time'); }
    );
    session.start();
    UI.onLeave(function () { ended = true; session.pause(); });

    var boardHost = U.el('.card.tight');
    U.add(shell.body, [
      U.el('.card.tight', U.el('.tiny.dim', 'Spend Credits, earn nothing but bragging rights.')),
      boardHost
    ]);

    /* ---------------------------------------------------------- board setup */
    function newTile() { return Math.random() < 0.035 ? WILD : U.pick(VALUES); }
    function build() {
      grid = [];
      for (var r = 0; r < N; r++) {
        grid.push([]);
        for (var c = 0; c < N; c++) grid[r].push(newTile());
      }
      /* Clear any accidental starting matches so the first move is the
         player's, not the board's. */
      var guard = 0;
      while (findMatches().length && guard++ < 60) {
        findMatches().forEach(function (m) { grid[m.r][m.c] = newTile(); });
      }
    }

    function findMatches() {
      var hits = {}, r, c;
      for (r = 0; r < N; r++) {
        for (c = 0; c < N - 2; c++) {
          var v = grid[r][c];
          if (v === WILD || v == null) continue;
          if (grid[r][c + 1] === v && grid[r][c + 2] === v) {
            var k = c;
            while (k < N && grid[r][k] === v) { hits[r + ',' + k] = 1; k++; }
          }
        }
      }
      for (c = 0; c < N; c++) {
        for (r = 0; r < N - 2; r++) {
          var v2 = grid[r][c];
          if (v2 === WILD || v2 == null) continue;
          if (grid[r + 1][c] === v2 && grid[r + 2][c] === v2) {
            var k2 = r;
            while (k2 < N && grid[k2][c] === v2) { hits[k2 + ',' + c] = 1; k2++; }
          }
        }
      }
      return Object.keys(hits).map(function (k) {
        var p = k.split(',');
        return { r: Number(p[0]), c: Number(p[1]) };
      });
    }

    function resolve(cascade) {
      var hits = findMatches();
      if (!hits.length) { busy = false; render(); return; }
      cascade = cascade || 1;
      score += hits.length * 10 * cascade;
      Audio.play(cascade > 1 ? 'cascade' : 'crush');
      hits.forEach(function (h) { grid[h.r][h.c] = null; });
      render();
      setTimeout(function () {
        if (ended) return;
        collapse();
        render();
        setTimeout(function () { if (!ended) resolve(cascade + 1); }, 130);
      }, 150);
    }

    function collapse() {
      for (var c = 0; c < N; c++) {
        var col = [];
        for (var r = N - 1; r >= 0; r--) if (grid[r][c] != null) col.push(grid[r][c]);
        for (var r2 = N - 1; r2 >= 0; r2--) {
          grid[r2][c] = col.length ? col.shift() : newTile();
        }
      }
    }

    function clearRow(r) {
      Audio.play('cascade');
      for (var c = 0; c < N; c++) grid[r][c] = null;
      score += N * 15;
      render();
      setTimeout(function () { if (!ended) { collapse(); resolve(2); } }, 160);
    }

    function tap(r, c) {
      if (ended || busy) return;
      if (grid[r][c] === WILD) {
        busy = true;
        sel = null;
        clearRow(r);
        moves++;
        return;
      }
      if (!sel) { sel = { r: r, c: c }; Audio.play('tapSoft'); render(); return; }
      if (sel.r === r && sel.c === c) { sel = null; render(); return; }
      var adjacent = Math.abs(sel.r - r) + Math.abs(sel.c - c) === 1;
      if (!adjacent) { sel = { r: r, c: c }; Audio.play('tapSoft'); render(); return; }

      var a = sel;
      swap(a, { r: r, c: c });
      if (!findMatches().length) {
        swap(a, { r: r, c: c });                 // illegal move: swap back
        Audio.play('refused');
        sel = null;
        render();
        return;
      }
      moves++;
      Audio.play('slideTile');
      sel = null;
      busy = true;
      render();
      setTimeout(function () { if (!ended) resolve(1); }, 140);
    }
    function swap(a, b) {
      var t = grid[a.r][a.c];
      grid[a.r][a.c] = grid[b.r][b.c];
      grid[b.r][b.c] = t;
    }

    /* -------------------------------------------------------------- render */
    function render() {
      U.clear(boardHost);
      scoreChip.textContent = U.commas(score);
      var g = U.el('.gridgame', { style: { gridTemplateColumns: 'repeat(' + N + ', 1fr)', gap: '3px' } });
      for (var r = 0; r < N; r++) {
        for (var c = 0; c < N; c++) {
          var v = grid[r][c];
          var on = sel && sel.r === r && sel.c === c;
          (function (rr, cc) {
            U.add(g, U.el('button.cell' + (on ? '.on' : '') + (v == null ? '.gone' : ''), {
              style: { minHeight: '34px', fontSize: v === WILD ? '15px' : '12px', padding: '2px' },
              onclick: function () { tap(rr, cc); }
            }, v == null ? '' : String(v)));
          })(r, c);
        }
      }
      U.add(boardHost, g);
      U.add(boardHost, U.el('.spread', { style: { marginTop: '6px' } }, [
        U.el('.tiny.dim', moves + ' moves'),
        U.el('button.btn.sm.ghost', { onclick: function () { finish('quit'); } }, 'End run')
      ]));
    }

    /* --------------------------------------------------------------- finish
       NOTE: no UI.award(), no State.addXP, no achievements. A high score is
       the entire payout, and that is the point (§9.11). */
    function finish(reason) {
      if (ended) return;
      ended = true;
      session.stop();
      var best = Arcade.submitScore('crush', score);
      if (best) { Audio.play('newBest'); FX.confetti(50); }
      UI.modal({
        title: reason === 'time' ? '⏰ Ticket expired' : '💠 Run over',
        sub: 'Score ' + U.commas(score) + (best ? ' — new personal best!' : ' · best ' + U.commas(Arcade.best('crush'))),
        body: U.el('.stack', [
          U.el('.why', 'The arcade pays no XP, no Credits and no achievements. You spent Credits and got a number. That is the deal.'),
          U.el('.spread', [U.el('span.sub', 'Moves'), U.el('strong', String(moves))]),
          U.el('.spread', [U.el('span.sub', 'Ticket left'), U.el('strong', Arcade.timeLabel())])
        ]),
        dismissable: false,
        buttons: [
          Arcade.open() ? { label: '↻ Play again', pri: true, onclick: function () { UI.go('/arcade/crush'); UI.handleRoute(); } } : null,
          { label: 'Back to the arcade', onclick: function () { UI.go('/arcade'); } }
        ].filter(Boolean)
      });
    }

    build();
    render();
  };

  /* Shared "you have no ticket" screen for all three arcade games. */
  MQ.Games.arcadeClosed = function (root, id) {
    var game = Arcade.byId(id);
    U.clear(root);
    U.add(root, U.el('.card', [
      U.el('strong', '🎫 No ticket'),
      U.el('.sub', (game ? game.nm : 'This game') + ' needs arcade playtime. Buy a ticket with Credits — the clock only runs while you are actually playing.'),
      U.el('button.btn.pri.wide', { onclick: function () { UI.go('/arcade'); } }, 'Buy a ticket →')
    ]));
  };
})();
