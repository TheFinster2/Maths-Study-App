/* ============================================================================
   settings.js — ⚙️ difficulty, sound, motion, and save export/import.
   localStorage is per-device, so export/import is the only way to move a save
   between a phone and a laptop (§11).
   ========================================================================== */
window.MQ = window.MQ || {};
window.MQ.Screens = window.MQ.Screens || {};
(function () {
  'use strict';
  var MQ = window.MQ, U = MQ.U, UI = MQ.UI, State = MQ.State, Audio = MQ.Audio, FX = MQ.FX;

  MQ.Screens.settings = function (root) {
    var d = State.data;

    /* -------------------------------------------------------------- name */
    var nameIn = U.el('input.fld', { type: 'text', value: d.name, maxlength: '18', 'aria-label': 'Your name' });
    nameIn.addEventListener('change', function () {
      d.name = nameIn.value.trim().slice(0, 18) || 'Student';
      State.emit();
      UI.toast('Name saved', 'good');
    });
    U.add(root, U.el('.card', [
      U.el('strong', '👤 You'),
      U.el('label.lbl', { style: { marginTop: '8px' } }, 'Display name'),
      nameIn,
      U.el('.tiny.dim', { style: { marginTop: '6px' } }, 'Avatar and theme live in the shop.')
    ]));

    /* -------------------------------------------------------- difficulty */
    var diffRow = U.el('.switch');
    Object.keys(State.DIFFS).forEach(function (k) {
      var def = State.DIFFS[k];
      U.add(diffRow, U.el('button' + (d.difficulty === k ? '.on' : ''), {
        onclick: function () {
          State.setDifficulty(k);
          Audio.play('toggle');
          UI.toast(def.nm + ' — ' + def.note, 'acc', 2600);
          UI.handleRoute();
        }
      }, def.nm));
    });
    /* ------------------------------------------------------- question tier */
    var tierRow = U.el('.switch');
    State.TIER_ORDER.forEach(function (k) {
      var t = State.TIERS[k];
      U.add(tierRow, U.el('button' + (State.tierKey() === k ? '.on' : ''), {
        onclick: function () {
          State.setTier(k);
          Audio.play('toggle');
          UI.toast(t.ic + ' ' + t.nm, 'acc', 2000);
          UI.handleRoute();
        }
      }, t.ic + ' ' + t.nm));
    });
    U.add(root, U.el('.card', [
      U.el('strong', '📚 Question level'),
      U.el('.tiny.dim', { style: { margin: '4px 0 8px' } },
        'Which questions you are shown, in every mode, boss and daily challenge.'),
      tierRow,
      U.el('.why', { style: { marginTop: '8px' } },
        State.tier().ic + ' ' + State.tier().nm + ' — ' + State.tier().ds + ' ' + State.tier().note),
      U.el('.stack', { style: { marginTop: '8px' } }, State.TIER_ORDER.map(function (k) {
        var t = State.TIERS[k];
        var lo = t.diffMin || 0, hi = t.diffMax == null ? 3 : t.diffMax;
        var n = MQ.Bank.all().filter(function (q) { return q.diff >= lo && q.diff <= hi; }).length;
        return U.el('.spread', [
          U.el('span.tiny' + (State.tierKey() === k ? '.acc' : '.dim'), t.ic + ' ' + t.nm),
          U.el('span.tiny.dim', U.commas(n) + ' questions')
        ]);
      })),
      U.el('.tiny.dim', { style: { marginTop: '6px' } },
        'Foundation questions pay a little less XP than harder ones, so working at your own level costs you nothing but grinding the easy band is not a shortcut.')
    ]));

    U.add(root, U.el('.card', [
      U.el('strong', '🎚️ Difficulty'),
      U.el('.tiny.dim', { style: { margin: '4px 0 8px' } }, 'A separate setting: this one changes the clock, the XP multiplier and whether 50/50 and Skip work — not which questions you get.'),
      diffRow,
      U.el('.why', { style: { marginTop: '8px' } }, State.difficulty().note + ' Current XP multiplier: ×' + U.round(State.xpMultiplier(), 2) +
        (d.ascensions ? ' (includes +' + (d.ascensions * 12) + '% from ' + d.ascensions + ' ascension' + (d.ascensions > 1 ? 's' : '') + ')' : ''))
    ]));

    /* -------------------------------------------------- sound and motion */
    var volIn = U.el('input', { type: 'range', min: '0', max: '100', step: '5', value: String(Math.round((d.vol == null ? 0.5 : d.vol) * 100)), 'aria-label': 'Volume' });
    volIn.addEventListener('input', function () {
      d.vol = Number(volIn.value) / 100;
      Audio.setVolume(d.vol);
      Audio.throttled('tapSoft', 120);
      State.save();
    });
    U.add(root, U.el('.card', [
      U.el('strong', '🔊 Sound and motion'),
      toggle('Sound effects', d.sfx !== false, function (on) {
        d.sfx = on; Audio.on = on; State.emit();
        if (on) Audio.play('correct');
      }),
      U.el('label.lbl', { style: { marginTop: '6px' } }, 'Volume'),
      volIn,
      toggle('Particles and confetti', d.fx !== false, function (on) {
        d.fx = on; FX.enabled = on; State.emit();
        if (on) FX.confetti(24);
      }),
      /* §G4 — this one has to reach the STYLESHEET, not just FX.enabled.
         Turning it off used to leave every CSS transition running. */
      toggle('Reduce animation', d.motion === false, function (on) {
        d.motion = on ? false : true;
        UI.applyMotion();
        State.emit();
      }),
      U.el('.tiny.dim', 'Stops card flips, slides and screen movement. Particles are the setting above.'),
      toggle('Keyboard shortcuts', d.kbd !== false, function (on) { d.kbd = on; State.emit(); }),
      U.el('.tiny.dim', { style: { marginTop: '8px' } },
        'Keys: ' ),
      U.el('.kbdhint', { html: '<kbd>1</kbd>–<kbd>4</kbd> answer · <kbd>Enter</kbd> advance · <kbd>Space</kbd> flip a card · <kbd>Esc</kbd> close · arrows in the arcade' }),
      U.el('.tiny.dim', { style: { marginTop: '8px' } },
        U.reducedMotion() ? 'Your system asks for reduced motion, so animation is off regardless of this setting.' : 'The app also respects your system "reduce motion" setting.')
    ]));

    /* ------------------------------------------------------------- save */
    U.add(root, U.el('.card', [
      U.el('strong', '💾 Your save'),
      U.el('.tiny.dim', { style: { margin: '4px 0 8px' } },
        'Everything is stored in this browser only — no account, no server. That also means it does not follow you to another device unless you export it.'),
      U.el('.stack', [
        U.el('button.btn.wide', { onclick: exportSave }, '⬇️ Export save (JSON)'),
        U.el('button.btn.wide', { onclick: importSave }, '⬆️ Import save'),
        U.el('button.btn.wide.danger', { onclick: resetSave }, '🗑️ Reset everything')
      ]),
      U.el('.hr'),
      U.el('.stack', [
        line('Save created', d.created),
        line('Level', State.level() + ' · ' + State.levelTitle(State.level())),
        line('Total XP', U.commas(d.stats.xpEarned || 0)),
        line('Credits', U.commas(d.coins)),
        line('Achievements', Object.keys(d.ach || {}).length + '/' + MQ.ACHIEVEMENTS.length)
      ])
    ]));

    /* ------------------------------------------------- §E5/§E6 the build */
    var cacheLine = line('Cache being served', 'checking…');
    var buildCard = U.el('.card', [
      U.el('strong', '🔄 App version'),
      U.el('.tiny.dim', { style: { margin: '4px 0 8px' } },
        'The app updates itself in the background. If something looks stale or a fix you expected is missing, compare these two lines — they should match.'),
      U.el('.stack', [line('Build running', MQ.BUILD || 'unknown'), cacheLine]),
      U.el('button.btn.wide', { style: { marginTop: '10px' }, onclick: forceRefresh }, '♻️ Force refresh'),
      U.el('.tiny.dim', { style: { marginTop: '6px' } },
        'Clears the offline cache and reloads from scratch. Your save, streak and progress are untouched — they live somewhere else.')
    ]);
    U.add(root, buildCard);
    if (window.caches && caches.keys) {
      caches.keys().then(function (names) {
        var v = cacheLine.querySelector('strong') || cacheLine.lastChild;
        var txt = names.length ? names.join(', ') : 'none yet (offline mode not set up)';
        if (v) v.textContent = txt;
        if (names.length && MQ.BUILD && names.indexOf(MQ.BUILD) < 0) {
          U.add(buildCard, U.el('.why.warn', 'These do not match, which means an update is downloaded but not in use yet. Force refresh will finish it.'));
        }
      }).catch(function () {});
    } else {
      var v0 = cacheLine.querySelector('strong');
      if (v0) v0.textContent = 'not available on this browser';
    }

    function forceRefresh() {
      UI.modal({
        title: '♻️ Force refresh',
        sub: 'This clears the offline cache and downloads the app again. Your save, XP, streak and flashcard schedule are stored separately and will not be touched. You need to be online.',
        buttons: [
          { label: 'Refresh now', pri: true, onclick: function () { UI.toast('Clearing the cache…', 'acc', 1500); MQ.forceRefresh(); } },
          { label: 'Cancel' }
        ]
      });
    }

    U.add(root, U.el('.card.tight', U.el('.row', [
      U.el('button.btn.sm.ghost', { onclick: function () { UI.go('/about'); } }, 'ℹ️ About'),
      U.el('button.btn.sm.ghost', { onclick: function () { UI.go('/ascend'); } }, '✦ Ascension'),
      U.el('button.btn.sm.ghost', { onclick: function () { UI.go('/reference'); } }, '📖 Reference')
    ])));

    function toggle(label, on, fn) {
      var btn = U.el('button.btn.sm' + (on ? '.pri' : ''), { style: { minWidth: '62px' } }, on ? 'On' : 'Off');
      btn.addEventListener('click', function () {
        on = !on;
        btn.className = 'btn sm' + (on ? ' pri' : '');
        btn.textContent = on ? 'On' : 'Off';
        Audio.play('toggle');
        fn(on);
      });
      return U.el('.spread', { style: { marginTop: '8px' } }, [U.el('span.sub', label), btn]);
    }
    function line(a, b) { return U.el('.spread', [U.el('span.sub', a), U.el('strong.mono', String(b))]); }

    function exportSave() {
      var json = State.export();
      var body = U.el('.stack', [
        U.el('.sub', 'Copy this text, or download it, and import it on the other device.'),
        U.el('textarea.fld', { style: { minHeight: '160px', fontFamily: 'ui-monospace, monospace', fontSize: '11px' }, readonly: true }, json)
      ]);
      UI.modal({
        title: '⬇️ Export save',
        body: body,
        buttons: [
          {
            label: '📋 Copy to clipboard', pri: true, keep: true, onclick: function () {
              if (navigator.clipboard) {
                navigator.clipboard.writeText(json).then(function () { UI.toast('Copied', 'good'); })
                  .catch(function () { UI.toast('Select the text and copy it manually', 'warn', 2600); });
              } else UI.toast('Select the text and copy it manually', 'warn', 2600);
            }
          },
          {
            label: '⬇️ Download .json', keep: true, onclick: function () {
              try {
                var blob = new Blob([json], { type: 'application/json' });
                var a = document.createElement('a');
                a.href = URL.createObjectURL(blob);
                a.download = 'numbercrunch-save-' + U.dayKey() + '.json';
                a.click();
                setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
              } catch (e) { UI.toast('Download not available here — copy the text instead', 'warn', 2600); }
            }
          },
          { label: 'Done' }
        ]
      });
    }

    function importSave() {
      var ta = U.el('textarea.fld', {
        style: { minHeight: '150px', fontFamily: 'ui-monospace, monospace', fontSize: '11px' },
        placeholder: 'Paste an exported save here'
      });
      UI.modal({
        title: '⬆️ Import save',
        sub: 'This REPLACES everything currently on this device. Export first if you want to keep it.',
        body: ta,
        buttons: [
          {
            label: 'Replace my save', danger: true, onclick: function () {
              try {
                State.import(ta.value);
                UI.applyTheme();
                Audio.on = State.data.sfx !== false;
                Audio.setVolume(State.data.vol == null ? 0.5 : State.data.vol);
                FX.enabled = State.data.fx !== false;
                UI.toast('Save imported', 'good');
                UI.go('/');
                UI.handleRoute();
              } catch (e) {
                /* State.import throws a message that says which of the three
                   things went wrong — bad JSON, wrong shape, or right shape
                   but none of the fields. "Invalid save" leaves a student
                   with nothing to try next. */
                Audio.play('error');
                UI.toast(e && e.message ? e.message : 'That is not a valid NumberCrunch save', 'bad', 4000);
              }
            }
          },
          { label: 'Cancel' }
        ]
      });
    }

    function resetSave() {
      UI.confirmDialog(
        'Reset everything?',
        'Every level, achievement, flashcard box and statistic is deleted. This cannot be undone, and there is no cloud copy.',
        function () {
          State.reset();
          UI.applyTheme();
          Audio.play('error');
          UI.toast('Save reset', 'warn');
          UI.go('/');
          UI.handleRoute();
        },
        'Delete it all'
      );
    }
  };

  /* ================================================================ about */
  MQ.Screens.about = function (root) {
    U.add(root, U.el('.card', [
      U.el('.big', '🔢 NumberCrunch'),
      U.el('.sub', 'A game-based study app for HSC Mathematics Standard 2.'),
      U.el('.hr'),
      U.el('.stack', [
        U.el('.sub', 'Thirteen study modes, five bosses, The Final Paper and a rented arcade. ' +
          U.commas((MQ.QUESTIONS || []).length) + ' multiple-choice questions, ' +
          (MQ.CARDS || []).length + ' flashcards, ' + MQ.Calc.GENS.length + ' problem generators and ' +
          MQ.ACHIEVEMENTS.length + ' achievements.'),
        U.el('.why', 'No dependencies, no build step, no account and no backend. Everything runs in this browser and works with no signal once it has loaded once.'),
        U.el('strong', 'How the XP works'),
        U.el('.sub', 'Correct answers pay 10 × difficulty, multiplied by a streak multiplier that climbs to ×3. Wrong answers subtract. The end-of-run bonus is withheld entirely below 50% accuracy. Answers submitted faster than the question can be read pay nothing. There is no floor — a bad run pays nothing, and that is on purpose.'),
        U.el('strong', 'Why the arcade pays nothing'),
        U.el('.sub', 'A game that paid XP per second would be a better use of your time than studying. So the arcade costs Credits and pays only a high score.'),
        U.el('strong', 'Standard 2 is a full HSC course'),
        U.el('.sub', 'Nothing in this app treats it as the easy option. It is examined on method as much as answers, which is why the annuity tables get their own game mode.')
      ])
    ]));
    U.add(root, U.el('.card.tight', U.el('.row', [
      U.el('button.btn.sm.ghost', { onclick: function () { UI.go('/settings'); } }, '‹ Settings'),
      U.el('button.btn.sm.ghost', { onclick: function () { UI.go('/'); } }, '🏠 Home')
    ])));
  };
})();
