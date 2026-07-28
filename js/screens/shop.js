/* ============================================================================
   shop.js — 🛒 the Credits shop and the arcade foyer.
   Power-ups, themes, avatars, supply crates and arcade tickets. Good items are
   level-gated as well as priced (§7).

   §9.12 note for tests: do NOT assert "coins must decrease" across a purchase.
   An achievement can pay out mid-purchase for more than the item cost. Assert
   that spendCoins was called and the inventory changed.
   ========================================================================== */
window.MQ = window.MQ || {};
window.MQ.Screens = window.MQ.Screens || {};
(function () {
  'use strict';
  var MQ = window.MQ, U = MQ.U, UI = MQ.UI, State = MQ.State, Arcade = MQ.Arcade, Audio = MQ.Audio, FX = MQ.FX;

  MQ.Screens.shop = function (root) {
    var SHOP = MQ.SHOP;
    var lvl = State.level();

    U.add(root, U.el('.card', [
      U.el('.spread', [
        U.el('strong', '🛒 Shop'),
        U.el('.big', '💵 ' + U.commas(State.data.coins))
      ]),
      U.el('.tiny.dim', 'Credits come from answering questions. Game payouts are scaled to 60%, so they stay worth spending carefully.')
    ]));

    /* ------------------------------------------------------------ powerups */
    var pu = U.el('.stack');
    SHOP.powerups.forEach(function (item) {
      var def = State.POWERUPS[item.k];
      var owned = State.powerupCount(item.k);
      var locked = lvl < item.lv;
      U.add(pu, U.el('.shopitem', [
        U.el('.ic', locked ? '🔒' : def.ic),
        U.el('div', [
          U.el('.nm', def.nm + (owned ? '  ×' + owned : '')),
          U.el('.ds', locked ? 'Unlocks at level ' + item.lv : def.ds)
        ]),
        locked ? U.el('.chip.dim', 'Lv ' + item.lv) : U.el('.stack', { style: { gap: '4px' } }, [
          buyBtn(item.cost, '×1', function () { grantPow(item.k, 1, item.cost); }),
          buyBtn(item.bulkCost, '×' + item.bulk, function () { grantPow(item.k, item.bulk, item.bulkCost); })
        ])
      ]));
    });
    U.add(root, U.el('.card', [U.el('strong', '⚡ Power-ups'),
      U.el('.tiny.dim', { style: { marginBottom: '8px' } }, 'Nightmare difficulty disables 50/50 and Skip.'), pu]));

    /* --------------------------------------------------------------- crates */
    var cr = U.el('.stack');
    SHOP.crates.forEach(function (c) {
      var locked = lvl < c.lv;
      U.add(cr, U.el('.shopitem', [
        U.el('.ic', locked ? '🔒' : c.ic),
        U.el('div', [
          U.el('.nm', c.nm),
          U.el('.ds', locked ? 'Unlocks at level ' + c.lv : c.ds)
        ]),
        locked ? U.el('.chip.dim', 'Lv ' + c.lv) : buyBtn(c.cost, 'Open', function () { openCrate(c); })
      ]));
    });
    U.add(root, U.el('.card', [U.el('strong', '📦 Supply crates'),
      U.el('.tiny.dim', { style: { marginBottom: '8px' } }, 'Random power-ups. The top tier can roll Credits back, so it is never a total loss.'), cr]));

    /* --------------------------------------------------------------- themes */
    var th = U.el('.stack');
    SHOP.themes.forEach(function (t) {
      var owned = State.ownsTheme(t.id);
      var active = State.data.theme === t.id;
      var locked = lvl < t.lv;
      U.add(th, U.el('.shopitem', [
        U.el('.ic', active ? '🎨' : owned ? '✓' : locked ? '🔒' : '🖌️'),
        U.el('div', [
          U.el('.nm', t.nm),
          U.el('.ds', locked && !owned ? 'Unlocks at level ' + t.lv : t.ds)
        ]),
        active ? U.el('.owned', 'Active')
          : owned ? U.el('button.btn.sm', { onclick: function () { State.setTheme(t.id); UI.applyTheme(t.id); Audio.play('theme'); UI.toast('Theme: ' + t.nm, 'good'); UI.handleRoute(); } }, 'Use')
          : locked ? U.el('.chip.dim', 'Lv ' + t.lv)
          : buyBtn(t.cost, 'Buy', function () {
              if (!spend(t.cost)) return;
              State.grantTheme(t.id);
              State.setTheme(t.id);
              UI.applyTheme(t.id);
              Audio.play('theme'); FX.confetti(30);
              UI.toast('🎨 ' + t.nm + ' unlocked', 'good');
              UI.handleRoute();
            })
      ]));
    });
    U.add(root, U.el('.card', [U.el('strong', '🎨 Themes'), th]));

    /* -------------------------------------------------------------- avatars */
    var av = U.el('.gridgame', { style: { gridTemplateColumns: 'repeat(5, 1fr)' } });
    SHOP.avatars.forEach(function (a) {
      var owned = State.ownsAvatar(a.g);
      var active = State.data.avatar === a.g;
      var locked = lvl < a.lv;
      U.add(av, U.el('button.cell' + (active ? '.right' : owned ? '.on' : locked ? '.gone' : ''), {
        style: { minHeight: '54px', fontSize: '22px' },
        title: owned ? (active ? 'in use' : 'tap to use') : locked ? 'level ' + a.lv : U.commas(a.cost) + ' Credits',
        onclick: function () {
          if (active) return;
          if (owned) { State.setAvatar(a.g); Audio.play('toggle'); UI.handleRoute(); return; }
          if (locked) { Audio.play('refused'); UI.toast('🔒 Unlocks at level ' + a.lv, 'warn'); return; }
          if (!spend(a.cost)) return;
          State.grantAvatar(a.g);
          State.setAvatar(a.g);
          Audio.play('purchase');
          UI.toast(a.g + ' unlocked', 'good');
          UI.handleRoute();
        }
      }, locked && !owned ? '🔒' : a.g));
    });
    U.add(root, U.el('.card', [
      U.el('.spread', [U.el('strong', '🎭 Avatars'), U.el('.tiny.dim', State.data.avatars.length + '/' + SHOP.avatars.length)]),
      U.el('.tiny.dim', { style: { margin: '4px 0 8px' } }, 'Locked ones show their level; unlocked ones you can tap to wear.'),
      av
    ]));

    /* -------------------------------------------------------------- tickets */
    var tk = U.el('.stack');
    SHOP.tickets.forEach(function (t) {
      U.add(tk, U.el('.shopitem', [
        U.el('.ic', '🎫'),
        U.el('div', [
          U.el('.nm', t.mins + ' minutes'),
          U.el('.ds', 'Arcade playtime. The clock only runs while a game is on screen.')
        ]),
        buyBtn(t.cost, 'Buy', function () {
          var r = Arcade.buyTicket(t.mins);
          if (!r.ok) { Audio.play('refused'); UI.toast(r.why, 'bad', 2400); return; }
          Audio.play('ticketBuy');
          UI.toast('🎫 ' + t.mins + ' minutes added', 'good');
          UI.handleRoute();
        })
      ]));
    });
    U.add(root, U.el('.card', [
      U.el('.spread', [
        U.el('strong', '🕹️ Arcade tickets'),
        UI.chip(Arcade.open() ? Arcade.timeLabel() + ' left' : 'none', Arcade.open() ? 'good' : 'dim')
      ]),
      U.el('.tiny.dim', { style: { margin: '4px 0 8px' } }, 'The arcade pays no XP, no Credits and no achievements — spend Credits, earn nothing but bragging rights.'),
      tk,
      U.el('button.btn.wide', { style: { marginTop: '10px' }, onclick: function () { UI.go('/arcade'); } }, 'Open the arcade →')
    ]));

    /* ---------------------------------------------------------- helpers */
    function buyBtn(cost, label, fn) {
      var afford = State.data.coins >= cost;
      return U.el('button.btn.sm' + (afford ? '.pri' : ''), {
        onclick: function () {
          if (!afford) { Audio.play('refused'); UI.toast('Need ' + U.commas(cost - State.data.coins) + ' more Credits', 'bad'); return; }
          fn();
        }
      }, label + ' · ' + U.commas(cost));
    }
    function spend(cost) {
      if (!State.spendCoins(cost)) { Audio.play('refused'); UI.toast('Not enough Credits', 'bad'); return false; }
      return true;
    }
    function grantPow(k, n, cost) {
      if (!spend(cost)) return;
      State.grantPowerup(k, n);
      Audio.play('purchase');
      UI.toast(State.POWERUPS[k].ic + ' ' + State.POWERUPS[k].nm + ' ×' + n, 'good');
      UI.handleRoute();
    }
    function openCrate(c) {
      if (!spend(c.cost)) return;
      var won = [], coins = 0;
      for (var i = 0; i < c.rolls; i++) {
        var roll = Math.random() * 100, acc = 0, got = c.table[0][0];
        for (var j = 0; j < c.table.length; j++) {
          acc += c.table[j][1];
          if (roll <= acc) { got = c.table[j][0]; break; }
        }
        if (got === 'coins') { var amt = 80 + Math.floor(Math.random() * 6) * 40; coins += amt; won.push('💵 ' + amt + ' Credits'); }
        else { State.grantPowerup(got, 1); won.push(State.POWERUPS[got].ic + ' ' + State.POWERUPS[got].nm); }
      }
      if (coins) State.addCoins(coins);
      State.bump('cratesOpened');
      Audio.play('crate');
      FX.rain(26);
      var rare = won.some(function (w) { return /Boost|Adrenaline/.test(w); });
      if (rare) Audio.play('rare');
      UI.modal({
        title: c.ic + ' ' + c.nm,
        sub: c.rolls + ' rolls',
        body: U.el('.stack', won.map(function (w) { return U.el('.chip' + (/Credits/.test(w) ? '.warn' : '.acc'), w); })),
        buttons: [{ label: 'Nice', pri: true, onclick: function () { UI.handleRoute(); } }]
      });
      State.checkAchievements().forEach(function (a) {
        Audio.play('achieve');
        UI.toast(a.ic + ' ' + a.nm, 'warn', 2200);
        if (a.coins) State.addCoins(a.coins);
      });
    }
  };

  /* =============================================================== arcade */
  MQ.Screens.arcade = function (root) {
    U.add(root, U.el('.card', [
      U.el('.spread', [
        U.el('strong', '🕹️ Arcade'),
        UI.chip(Arcade.open() ? Arcade.timeLabel() + ' left' : 'Closed', Arcade.open() ? 'good' : 'dim')
      ]),
      U.el('.sub', 'Three games rented with Credits. They pay no XP, no Credits and no achievements — only a high score. That is not a bug: a game that paid XP would be a better use of your time than studying, which would defeat the point of the app.'),
      Arcade.open() ? null : U.el('.row', MQ.SHOP.tickets.map(function (t) {
        return U.el('button.btn.sm' + (State.data.coins >= t.cost ? '.pri' : ''), {
          onclick: function () {
            var r = Arcade.buyTicket(t.mins);
            if (!r.ok) { Audio.play('refused'); UI.toast(r.why, 'bad', 2400); return; }
            Audio.play('ticketBuy');
            UI.toast('🎫 ' + t.mins + ' minutes', 'good');
            UI.handleRoute();
          }
        }, t.mins + ' min · ' + U.commas(t.cost));
      }))
    ]));

    var grid = U.el('.tiles.one');
    Arcade.GAMES.forEach(function (g) {
      U.add(grid, U.el('button.tile', {
        onclick: function () {
          if (!Arcade.open()) { Audio.play('refused'); UI.toast('Buy a ticket first', 'warn'); return; }
          Audio.play('arcadeIn');
          UI.go(g.route);
        }
      }, [
        U.el('.spread', [
          U.el('div', [U.el('.nm', g.ic + ' ' + g.nm), U.el('.ds', g.ds)]),
          U.el('.chip' + (Arcade.best(g.id) ? '.acc' : '.dim'), Arcade.best(g.id) ? U.commas(Arcade.best(g.id)) : '—')
        ])
      ]));
    });
    U.add(root, grid);
    U.add(root, U.el('.card.tight', U.el('.tiny.dim',
      'High scores are the only thing the arcade writes to your save. Your XP, level and Credits are provably untouched by playing — there is no code path from these games to the reward pipeline.')));
  };
})();
