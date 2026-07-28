/* ============================================================================
   arcade-tower.js — 🔢 Power Tower 2048. 4×4 merge up the powers of 2.

   PAYS NOTHING (§9.11). No UI.award() in this file.
   ========================================================================== */
window.MQ = window.MQ || {};
window.MQ.Games = window.MQ.Games || {};
(function () {
  'use strict';
  var MQ = window.MQ, U = MQ.U, UI = MQ.UI, Arcade = MQ.Arcade, Audio = MQ.Audio, FX = MQ.FX;

  var N = 4;

  MQ.Games.tower = function (root) {
    if (!Arcade.open()) { MQ.Games.arcadeClosed(root, 'tower'); return; }

    var g = [], score = 0, ended = false, best = 0;

    var timeChip = UI.chip(Arcade.timeLabel(), 'warn');
    var scoreChip = UI.chip('0');
    var shell = UI.gameShell('🔢 Power Tower 2048', {
      sub: 'Arcade — no XP',
      meta: [timeChip, scoreChip, UI.chip('best ' + U.commas(Arcade.best('tower')))],
      backTo: '/arcade',
      help: 'Swipe or use the arrow keys to slide every tile. Equal tiles merge and double. Reach 2048 — or just keep going. Pays nothing but a high score.'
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
      boardHost,
      U.el('.card.tight', U.el('.row', [
        U.el('button.btn.sm.grow', { onclick: function () { move('up'); } }, '↑'),
        U.el('button.btn.sm.grow', { onclick: function () { move('down'); } }, '↓'),
        U.el('button.btn.sm.grow', { onclick: function () { move('left'); } }, '←'),
        U.el('button.btn.sm.grow', { onclick: function () { move('right'); } }, '→'),
        U.el('button.btn.sm.ghost', { onclick: function () { finish('quit'); } }, 'End')
      ]))
    ]);

    UI.keys({
      ArrowUp: function () { move('up'); }, ArrowDown: function () { move('down'); },
      ArrowLeft: function () { move('left'); }, ArrowRight: function () { move('right'); },
      w: function () { move('up'); }, s: function () { move('down'); },
      a: function () { move('left'); }, d: function () { move('right'); }
    });

    /* swipe */
    var t0 = null;
    boardHost.addEventListener('pointerdown', function (e) { t0 = { x: e.clientX, y: e.clientY }; });
    boardHost.addEventListener('pointerup', function (e) {
      if (!t0) return;
      var dx = e.clientX - t0.x, dy = e.clientY - t0.y;
      t0 = null;
      if (Math.abs(dx) < 24 && Math.abs(dy) < 24) return;
      if (Math.abs(dx) > Math.abs(dy)) move(dx > 0 ? 'right' : 'left');
      else move(dy > 0 ? 'down' : 'up');
    });

    /* ------------------------------------------------------------- mechanics */
    function blank() {
      g = [];
      for (var r = 0; r < N; r++) { g.push([]); for (var c = 0; c < N; c++) g[r].push(0); }
    }
    function addTile() {
      var free = [];
      for (var r = 0; r < N; r++) for (var c = 0; c < N; c++) if (!g[r][c]) free.push([r, c]);
      if (!free.length) return false;
      var p = U.pick(free);
      g[p[0]][p[1]] = Math.random() < 0.88 ? 2 : 4;
      return true;
    }

    function slideLine(line) {
      var vals = line.filter(function (v) { return v; });
      var out = [], gained = 0;
      for (var i = 0; i < vals.length; i++) {
        if (vals[i] === vals[i + 1]) {
          out.push(vals[i] * 2);
          gained += vals[i] * 2;
          i++;
        } else out.push(vals[i]);
      }
      while (out.length < N) out.push(0);
      return { line: out, gained: gained };
    }

    function move(dir) {
      if (ended) return;
      var before = JSON.stringify(g);
      var gained = 0, r, c, res;
      if (dir === 'left' || dir === 'right') {
        for (r = 0; r < N; r++) {
          var row = g[r].slice();
          if (dir === 'right') row.reverse();
          res = slideLine(row);
          gained += res.gained;
          if (dir === 'right') res.line.reverse();
          g[r] = res.line;
        }
      } else {
        for (c = 0; c < N; c++) {
          var col = [];
          for (r = 0; r < N; r++) col.push(g[r][c]);
          if (dir === 'down') col.reverse();
          res = slideLine(col);
          gained += res.gained;
          if (dir === 'down') res.line.reverse();
          for (r = 0; r < N; r++) g[r][c] = res.line[r];
        }
      }
      if (JSON.stringify(g) === before) { Audio.play('refused'); return; }
      score += gained;
      if (gained) Audio.play('merge'); else Audio.play('slideTile');
      addTile();
      render();
      if (!canMove()) { Audio.play('gameOver'); finish('stuck'); }
    }

    function canMove() {
      for (var r = 0; r < N; r++) for (var c = 0; c < N; c++) {
        if (!g[r][c]) return true;
        if (c + 1 < N && g[r][c] === g[r][c + 1]) return true;
        if (r + 1 < N && g[r][c] === g[r + 1][c]) return true;
      }
      return false;
    }

    /* -------------------------------------------------------------- render */
    var TINTS = { 2: 0.12, 4: 0.2, 8: 0.3, 16: 0.4, 32: 0.5, 64: 0.6, 128: 0.7, 256: 0.8, 512: 0.88, 1024: 0.94, 2048: 1 };
    function render() {
      U.clear(boardHost);
      scoreChip.textContent = U.commas(score);
      best = 0;
      var grid = U.el('.gridgame', { style: { gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px' } });
      for (var r = 0; r < N; r++) {
        for (var c = 0; c < N; c++) {
          var v = g[r][c];
          best = Math.max(best, v);
          var alpha = TINTS[v] || 0;
          U.add(grid, U.el('.cell', {
            style: {
              minHeight: '62px',
              fontSize: v >= 1024 ? '15px' : v >= 128 ? '17px' : '19px',
              fontWeight: '800',
              background: v ? 'color-mix(in srgb, var(--accent) ' + Math.round(alpha * 100) + '%, var(--panel2))' : 'var(--panel2)',
              color: alpha > 0.55 ? 'var(--panel)' : 'var(--ink)',
              borderColor: v ? 'transparent' : 'var(--line)'
            }
          }, v ? String(v) : ''));
        }
      }
      U.add(boardHost, grid);
      U.add(boardHost, U.el('.spread', { style: { marginTop: '6px' } }, [
        U.el('.tiny.dim', 'Highest tile: ' + (best || '—')),
        U.el('.tiny.dim', best >= 2048 ? '2048 reached 🎉' : '')
      ]));
    }

    /* NOTE: no UI.award() anywhere in this file (§9.11). */
    function finish(reason) {
      if (ended) return;
      ended = true;
      session.stop();
      var isBest = Arcade.submitScore('tower', score);
      if (isBest) { Audio.play('newBest'); FX.confetti(50); }
      UI.modal({
        title: reason === 'time' ? '⏰ Ticket expired' : reason === 'stuck' ? '🔢 No moves left' : '🔢 Run ended',
        sub: 'Score ' + U.commas(score) + (isBest ? ' — new personal best!' : ' · best ' + U.commas(Arcade.best('tower'))),
        body: U.el('.stack', [
          U.el('.why', 'Highest tile: ' + best + '. The arcade pays no XP, no Credits and no achievements — that is what keeps studying the better use of your time.'),
          U.el('.spread', [U.el('span.sub', 'Ticket left'), U.el('strong', Arcade.timeLabel())])
        ]),
        dismissable: false,
        buttons: [
          Arcade.open() ? { label: '↻ Again', pri: true, onclick: function () { UI.go('/arcade/tower'); UI.handleRoute(); } } : null,
          { label: 'Back to the arcade', onclick: function () { UI.go('/arcade'); } }
        ].filter(Boolean)
      });
    }

    Audio.play('arcadeIn');
    blank(); addTile(); addTile(); render();
  };
})();
