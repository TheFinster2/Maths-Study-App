/* ============================================================================
   extras.js — achievements, weekly quests, the daily challenge detail, the
   ascension screen and the boss ladder.
   ========================================================================== */
window.MQ = window.MQ || {};
window.MQ.Screens = window.MQ.Screens || {};
(function () {
  'use strict';
  var MQ = window.MQ, U = MQ.U, UI = MQ.UI, State = MQ.State, Bank = MQ.Bank, Audio = MQ.Audio, FX = MQ.FX;

  /* ========================================================= achievements */
  MQ.Screens.achievements = function (root) {
    var defs = MQ.ACHIEVEMENTS;
    var d = State.data;
    var unlocked = defs.filter(function (a) { return d.ach[a.id]; });

    U.add(root, U.el('.card', [
      U.el('.spread', [
        U.el('strong', '🏆 Achievements'),
        UI.chip(unlocked.length + ' / ' + defs.length, unlocked.length ? 'good' : 'dim')
      ]),
      U.el('.bar' + (unlocked.length === defs.length ? '.good' : ''), U.el('i', { style: { width: Math.round(100 * unlocked.length / defs.length) + '%' } })),
      U.el('.tiny.dim', { style: { marginTop: '6px' } }, 'Each one pays Credits the moment it unlocks.')
    ]));

    var filterRow = U.el('.switch');
    var mode = 'all';
    var list = U.el('.stack');
    ['all', 'unlocked', 'locked'].forEach(function (m) {
      U.add(filterRow, U.el('button' + (m === mode ? '.on' : ''), {
        onclick: function () {
          mode = m;
          Audio.play('toggle');
          U.$$('button', filterRow).forEach(function (b) { b.classList.remove('on'); });
          U.$$('button', filterRow).forEach(function (b) { if (b.textContent.toLowerCase() === m) b.classList.add('on'); });
          render();
        }
      }, m.charAt(0).toUpperCase() + m.slice(1)));
    });
    U.add(root, U.el('.card', [filterRow, U.el('.hr'), list]));

    function render() {
      U.clear(list);
      defs.forEach(function (a) {
        var got = !!d.ach[a.id];
        if (mode === 'unlocked' && !got) return;
        if (mode === 'locked' && got) return;
        var prog = State.achProgress(a);
        U.add(list, U.el('.ach' + (got ? '' : '.locked'), [
          U.el('.ic', got ? a.ic : '🔒'),
          U.el('div', [
            U.el('.nm', a.nm),
            U.el('.ds', a.ds + (got ? ' · ' + d.ach[a.id] : a.stat ? ' · ' + Math.round(prog * 100) + '%' : '')),
            !got && a.stat ? U.el('.bar', { style: { marginTop: '4px', height: '4px' } }, U.el('i', { style: { width: Math.round(prog * 100) + '%' } })) : null
          ]),
          U.el('.chip' + (got ? '.good' : '.dim'), got ? '✓' : '💵' + a.coins)
        ]));
      });
      if (!list.children.length) U.add(list, U.el('.sub.center', 'Nothing here yet.'));
    }
    render();
  };

  /* ========================================================= weekly quests */
  MQ.Screens.quests = function (root) {
    var quests = State.weeklyQuests();
    var wk = State.weekly();

    U.add(root, U.el('.card', [
      U.el('.spread', [
        U.el('strong', '🗓️ Weekly quests'),
        UI.chip(wk.week)
      ]),
      U.el('.sub', 'Three quests, drawn from a pool of twelve by a seeded shuffle of the week number — so they are the same for everyone and they change on Monday.')
    ]));

    quests.forEach(function (q) {
      U.add(root, U.el('.card', [
        U.el('.spread', [
          U.el('strong', q.nm),
          UI.chip(q.claimed ? 'Claimed' : q.done ? 'Ready!' : q.prog + '/' + q.need, q.claimed ? 'dim' : q.done ? 'good' : null)
        ]),
        U.el('.sub', q.ds),
        U.el('.bar' + (q.done ? '.good' : ''), U.el('i', { style: { width: U.clamp(100 * q.prog / q.need, 0, 100) + '%' } })),
        U.el('.row', [UI.chip('+' + U.commas(q.xp) + ' XP', 'acc'), UI.chip('+' + q.coins + ' 💵', 'warn')]),
        q.claimed ? U.el('.tiny.dim', 'Done for this week.')
          : q.done ? U.el('button.btn.pri.wide', {
              onclick: function () {
                var got = State.claimQuest(q.id);
                if (!got) return;
                Audio.play('questDone');
                FX.confetti(60);
                UI.award({ xp: got.xp, coins: Math.round(got.coins / 0.6), accuracy: 1, streakBonus: false });
                UI.handleRoute();
              }
            }, '🎁 Claim')
          : U.el('.tiny.dim', 'Progress is measured against a snapshot taken when the week rolled over.')
      ]));
    });

    U.add(root, U.el('.card.tight', U.el('.tiny.dim',
      'Quest progress is derived by diffing your cumulative stats against that snapshot, so nothing can be lost or double-counted.')));
  };

  /* ======================================================= daily challenge */
  MQ.Screens.daily = function (root) {
    var spec = State.dailySpec();
    var dy = State.daily();
    var ready = State.dailyReady();

    U.add(root, U.el('.card', [
      U.el('.spread', [
        U.el('strong', '📅 Daily challenge'),
        UI.chip(spec.day)
      ]),
      U.el('.big', spec.nm),
      U.el('.sub', 'Reach ' + spec.target + ' ' + spec.verb + ' in ' + spec.nm + ' today.'),
      U.el('.bar' + (ready ? '.good' : ''), U.el('i', { style: { width: U.clamp(100 * dy.prog / spec.target, 0, 100) + '%' } })),
      U.el('.spread', [
        U.el('.tiny.dim', dy.prog + ' / ' + spec.target),
        U.el('.tiny.dim', dy.claimed ? 'claimed' : ready ? 'ready to claim' : 'in progress')
      ]),
      U.el('.row', [UI.chip('+' + U.commas(spec.xp) + ' XP', 'acc'), UI.chip('+' + spec.coins + ' 💵', 'warn')]),
      dy.claimed ? U.el('.why', 'Back tomorrow — the challenge is derived from the date, so everyone gets the same one.')
        : ready ? U.el('button.btn.pri.wide', {
            onclick: function () {
              var got = State.claimDaily();
              if (!got) return;
              Audio.play('dailyClaim');
              FX.confetti(60);
              UI.award({ xp: got.xp, coins: Math.round(got.coins / 0.6), accuracy: 1, streakBonus: false });
              UI.handleRoute();
            }
          }, '🎁 Claim reward')
        : U.el('button.btn.pri.wide', { onclick: function () { UI.go('/game/' + spec.mode); } }, 'Play ' + spec.nm + ' →')
    ]));
    U.add(root, U.el('.card.tight', U.el('.tiny.dim',
      'Generated from today\'s date with a seeded PRNG, so it is stable all day and identical for every player.')));
  };

  /* ============================================================== ascension */
  MQ.Screens.ascend = function (root) {
    var can = State.canPrestige();
    var d = State.data;
    U.add(root, U.el('.card', [
      U.el('.big', '✦ Ascension'),
      U.el('.sub', can
        ? 'You are at level 60. Ascending resets your level and XP but keeps every unlock, achievement, flashcard box and statistic — and grants a permanent +12% XP that stacks with each ascension.'
        : 'Available at level 60. You are level ' + State.level() + '.'),
      U.el('.hr'),
      U.el('.stack', [
        U.el('.spread', [U.el('span.sub', 'Ascensions so far'), U.el('strong', String(d.ascensions || 0))]),
        U.el('.spread', [U.el('span.sub', 'Permanent XP bonus'), U.el('strong', '+' + ((d.ascensions || 0) * 12) + '%')]),
        U.el('.spread', [U.el('span.sub', 'After ascending'), U.el('strong', '+' + (((d.ascensions || 0) + 1) * 12) + '%')]),
        U.el('.spread', [U.el('span.sub', 'Current level'), U.el('strong', String(State.level()) + ' / 60')])
      ]),
      U.el('.why', { style: { marginTop: '10px' } }, 'Kept: themes, avatars, achievements, flashcard boxes, boss victories, high scores and every statistic. Reset: level and XP only.'),
      can ? U.el('button.btn.pri.wide', {
        onclick: function () {
          UI.confirmDialog('Ascend now?',
            'Your level goes back to 1 and your XP to zero. Everything else stays, and you keep a permanent +' + (((d.ascensions || 0) + 1) * 12) + '% XP.',
            function () {
              if (!State.doPrestige()) return;
              Audio.play('prestige');
              FX.confetti(140);
              UI.toast('✦ Ascended — +12% XP forever', 'good', 3200);
              UI.go('/');
              UI.handleRoute();
            }, '✦ Ascend');
        }
      }, '✦ Ascend') : U.el('.bar', U.el('i', { style: { width: Math.round(100 * State.level() / 60) + '%' } }))
    ]));
  };

  /* ============================================================ boss ladder */
  MQ.Screens.bosses = function (root) {
    var beaten = Object.keys(State.data.bosses || {}).length;
    U.add(root, U.el('.card', [
      U.el('.spread', [
        U.el('strong', '💀 Boss ladder'),
        UI.chip(beaten + ' beaten', beaten ? 'good' : 'dim')
      ]),
      U.el('.sub', 'Five HP duels, each with one gimmick you can read before you commit. Beat one to unlock the next; all five open The Final Paper.')
    ]));

    MQ.BOSSES.forEach(function (b) {
      var won = State.bossBeaten(b.id);
      var open = MQ.Games.bossUnlocked(b);
      U.add(root, U.el('.card' + (open ? '' : '.tight'), [
        U.el('.spread', [
          U.el('div', [
            U.el('.big', (open ? b.face : '🔒') + ' ' + b.nm),
            U.el('.sub', b.final ? 'The whole course' : b.mods.map(Bank.topicName).join(' · '))
          ]),
          U.el('.chip' + (won ? '.good' : open ? '.bad' : '.dim'), won ? 'Beaten' : open ? 'Open' : 'Locked')
        ]),
        open ? U.el('.stack', [
          U.el('.why', b.gimmickDs),
          U.el('.row', [
            UI.chip(b.hp + ' HP', 'bad'),
            UI.chip(b.yourHp + (b.yourHp === 1 ? ' life' : ' lives'), 'good'),
            UI.chip(b.perQuestion + 's/question', 'warn'),
            UI.chip('+' + U.commas(b.reward.xp) + ' XP', 'acc')
          ]),
          U.el('button.btn' + (won ? '' : '.pri') + '.wide', {
            onclick: function () { Audio.play('tap'); UI.go('/game/boss/' + b.id); }
          }, won ? '↻ Fight again' : '⚔️ Fight ' + b.nm)
        ]) : U.el('.tiny.dim', b.final ? 'Beat all five bosses to unlock.' : 'Beat the previous boss and reach level ' + b.lv + '.')
      ]));
    });
  };
})();
