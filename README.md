# NumberCrunch

A game-based study app for **HSC Mathematics Standard 2**. Thirteen study modes,
five bosses, The Final Paper and a rented arcade — 406 multiple-choice
questions, 105 flashcards, 75 problem generators and 81 achievements.

Zero dependencies. No build step, no npm, no account, no backend. Clone it and
open `index.html`, or install it to a phone home screen and use it on a train
with no signal.

---

## Run it

**On a computer:** open `index.html`. Double-clicking works — the app uses
classic `<script>` tags rather than ES modules precisely so that `file://` is a
supported way to run it.

**On a phone, over your LAN:**

```sh
python3 -m http.server 8000
```

then browse to `http://<your-computer's-ip>:8000`. Note that service workers do
not register over plain HTTP to a LAN IP, so this gives you the app but not
offline caching.

**On a phone, properly (recommended):** publish with GitHub Pages.

1. GitHub → **Settings → Pages → Deploy from a branch**
2. Branch: `claude/markdown-prompt-enhancement-i5ur48`, folder `/ (root)`
3. Wait about a minute. It appears at `https://<user>.github.io/<repo>/`

**An agent cannot enable Pages for you — that step is manual.** Once it is live:

- iOS/Safari: **Share → Add to Home Screen**
- Android/Chrome: **⋮ → Add to home screen**

Open it once while online so the service worker finishes precaching. After that
it works with no signal.

Your save lives in this browser's `localStorage` only. **Settings → Export save**
writes a JSON file you can import on another device; there is no cloud copy.

---

## What is in it

### Study modes

| Mode | What it drills |
|---|---|
| ⚡ Rapid Fire | 2 minutes, endless questions, streak multiplier to ×3 |
| 🎯 Topic Drill | 15 adaptive questions from one topic, no clock |
| 🔢 Calculation Crunch | Procedurally generated problems — never runs out |
| 📊 Read the Display | Box plots, histograms, scatterplots, normal curves, all canvas-drawn |
| 📋 Table Trek | Find the annuity factor under time pressure, then use it |
| 📏 Unit Chain | Multiply by conversion factors and watch the units cancel |
| 🃏 Match Pairs | Concentration on formulae, units, definitions |
| ⏱️ Conversion Panic | Fill a grid against the clock, scored net of mistakes |
| 🕸️ Critical Path | Forward scan, backward scan, then find the zero-float chain |
| 💰 Loan Lab | Drag the repayment, bend the balance curve, then do it exactly |
| 🧭 Bearings Lab | Plot a radial survey, then find its area with the area rule |
| 💀 Survival | One life, tightening clock, escalating difficulty |
| 🩹 Mistake Rehab | Only what you have got wrong before |

### Bosses

Five HP duels, each with one gimmick you can read before committing: **The
Taxman** heals every third question, **Compound**'s HP grows between turns,
**The Surveyor** rotates the answer options, **Sigma** randomises your
power-ups, and **The Critical Path** gives you a fixed number of turns. Beat all
five to unlock **The Final Paper** — 25 questions, whole course, three lives.

### The arcade

Prime Crush, Budget Runner and Power Tower 2048, rented with Credits in 5, 15
and 30-minute tickets.

**The arcade pays no XP, no Credits and no achievements — only a high score.**
That is deliberate and it is enforced structurally: every reward in the app flows
through one function, `UI.award()`, and no arcade file calls it. A test fails the
build if one ever does. A game that paid XP per second would be a better use of
your time than studying, which would defeat the point.

---

## How the XP works

Correct answers pay `10 × difficulty`, multiplied by a streak multiplier that
climbs from ×1 to ×3. Then:

- **Wrong answers subtract** from the run's pool, floored at zero.
- **The end-of-run bonus is withheld entirely below 50% accuracy**, and scaled by
  accuracy above it.
- **Answers submitted faster than the question can be read pay nothing.** The
  floor is 1,200 ms plus 12 ms per word, capped at 4 seconds — Standard 2 stems
  carry context paragraphs and tables, so it scales with length.
- **There is no floor.** A bad run pays nothing.
- **Flashcards pay once per day**, only when genuinely due, and only if the card
  stayed on screen long enough to read.
- **Grid modes score net**: `max(0, right − wrong)`, so filling cells with
  guesses is worth exactly zero.

60 levels on `xpNeeded(n) = round(130 × n^1.5)` — level 20 is about 87,000 XP and
level 60 about 1.42 M. That is a whole-HSC-year progression on purpose. At level
60 you can ascend: level and XP reset, everything else stays, and you keep a
permanent +12% XP that stacks.

---

## Layout

```
index.html              shell — the script order IS the dependency graph
manifest.webmanifest    PWA metadata, relative scope so subpaths work
sw.js                   service worker, cache-first, versioned CACHE
assets/                 SVG icon plus rendered PNGs
css/styles.css          design system and 10 themes as custom properties
js/data/*.js            content banks — pure data, no logic
js/core/util.js         DOM helpers, notation renderer, seeded RNG, numClose
js/core/expr.js         recursive-descent parser (never eval)
js/core/units.js        symbolic unit cancellation for Unit Chain
js/core/money.js        financial engine in integer cents
js/core/net.js          critical path, Prim, Kruskal, Dijkstra
js/core/draw.js         canvas figures, themed from CSS custom properties
js/core/audio.js        ~100 WebAudio sound effects, no audio files
js/core/fx.js           particles, confetti, floating XP
js/core/state.js        the save file
js/core/bank.js         question aggregation and adaptive draw
js/core/calc.js         75 procedural generators
js/core/ui.js           router, game chrome, and THE REWARD PIPELINE
js/core/arcade.js       ticket economy
js/games/*.js           one file per mode
js/screens/*.js         one file per screen
js/app.js               route registration and bootstrap
tests/*.js              eight test scripts + a mutation harness, plain Node + Playwright
```

Two conventions hold it together:

1. **Every reward flows through `UI.award()`.** Level-ups, achievement checks,
   the XP multiplier and every anti-farm gate happen in exactly one place, so no
   mode can forget them and no mode can bypass them.
2. **Every game takes its chrome from `UI.gameShell()` and registers teardown
   with `UI.onLeave()`.** The router runs teardown before swapping screens,
   which is the only thing stopping timers and animation loops leaking between
   modes.

---

## Notation

No MathJax, no KaTeX — 300 kB and a font-precache problem to render things
Unicode already has characters for. Instead there is a small inline
mini-language rendered by `U.mathHtml()`:

| You write | You get |
|---|---|
| `x^2`, `m^3` | x², m³ |
| `\frac{a}{b}` | a stacked fraction |
| `sqrt(50)`, `\sqrt{50}` | √50 with an overbar |
| `x_1`, `x_bar` | x₁, x̄ |
| `\pi \theta \deg \pm \times \div` | π θ ° ± × ÷ |
| `\sin \cos \tan \ln \log` | upright function names |
| `>=`, `<=`, `!=`, `->`, `~=` | ≥ ≤ ≠ → ≈ |

Word tokens **require** a backslash. Bare words are landmines in this course:
"3:30 pm", "the degree of a vertex", "1 in". HTML is escaped **before** anything
is substituted; reversing that order would be an XSS hole in a study app.

---

## Tests

```sh
sh tests/run-all.sh
```

| Script | Checks |
|---|---|
| `validate.js` | 117 content invariants — question shape, unique ids, per-topic answer-length bias, bigram near-duplicate detection, every numeric answer cross-checked against its own worked solution, notation round-trip, money-in-cents, annuity tables against the formula, network puzzles against a second implementation, 500 samples per generator, the shop's effort-per-purchase table, precache in sync with disk and with the recorded fingerprint |
| `smoke.js` | 95 checks — every screen and mode renders, nothing prints `[object Object]`, horizontal overflow at 390 px and 360 px, the bulkiest questions keep their stem on screen, generated boards can't deal a trivial round, results modal and the way back to the working, save export/import through a reload, reduced animation reaching CSS. Fails on any console error |
| `exploit.js` | 19 checks — a spam bot that always picks option A across every mode, a deterministic adversary on the grid, and an honest bot answering correctly at a human pace |
| `arcade.js` | 28 checks — tickets charge, a broke player is refused, the clock only runs on screen, every run is played to completion, and XP/level/Credits are provably untouched |
| `offline.js` | 23 checks — served from a **subpath** (what GitHub Pages looks like), then the network is cut and the server stopped |
| `update.js` | 11 checks — installs one version, writes a new one to disk, and asserts an open install applies it *and* a cold launch afterwards gets it |
| `perf.js` | 8 checks — interaction cost at 6× CPU throttling, which is roughly a mid-range phone |
| `break.js` | 18 mutations — deletes each guard in turn and asserts the test that covers it now **fails** |

Current results:

```
validate  PASS — 117 checks
smoke     PASS —  95 checks
exploit   PASS —  19 checks
arcade    PASS —  28 checks
offline   PASS —  23 checks
update    PASS —  11 checks
perf      PASS —   8 checks
break     PASS —  18 guards proven load-bearing
```

`break.js` is the one worth explaining. Every other script here can pass while
testing nothing: delete the fix, and if the test still goes green, that test was
decoration. So `break.js` copies the tree, removes exactly one guard with a
regex, checks that the patch matched and that the file still parses, and then
requires the named test to report a failure. The first time it ran, **five of
ten** tests turned out not to cover the thing they were named after. It has
since caught a real service-worker bug that no other test could see.

The spam bot earns **0 XP** in every mode it can reach and never gets past level
1. The honest bot earns 520–550 XP for a completed Topic Drill. Both numbers
matter: every anti-cheat measure could plausibly break normal play, and the only
way to know it has not is to measure both directions.

The answer-length bias check is worth calling out. Writing a thorough correct
answer and three throwaway distractors makes the key guessable from length
alone. Always picking the longest option scores **21.1%**, against 25% by
chance, and the build fails above 32% overall or 36% in any single topic. The
per-topic limit is not redundant: the overall figure sat comfortably inside
budget while MS-N1 was at 51.7%, MS-S4 at 48.8% and MS-F5 at 44.5%, so a student
drilling one of those three topics could have done well on length alone. Fixing
it meant rewriting the distractors of 38 conceptual questions to carry the same
specificity as the key, which is the actual repair — a correct answer is often
naturally the longest one, and the fix is better wrong answers, not a shorter
right one.

---

## Deploying an update

1. **Run `node tests/fingerprint.js`.** It bumps `CACHE` in `sw.js` and
   `MQ.BUILD` in `js/app.js` together, and records a hash of every precached
   file. Shipping a change without that bump leaves everyone who already has
   the app serving the old code — and nothing looks wrong, because a developer
   reload goes to the network. `validate.js` fails when the hash drifts, so
   this is checked rather than remembered.
2. Keep `PRECACHE` in sync with the files on disk — `validate.js` fails the
   build if they drift, cross-checks it against what `index.html` loads, and
   requires every `js/data` file to be in both.
3. Run `sh tests/run-all.sh`.
4. Push. GitHub Pages picks it up in about a minute.

If a student is ever stuck on an old build: **Settings → App version** shows
what is running next to what the worker is serving, with a Force refresh that
drops every cache and worker and reloads. Their save is untouched.

---

## Content notes

Two things about Standard 2 shaped the whole build.

**It is examined on method, not just answers.** NESA examines annuities with
future-value and present-value interest factor **tables** — a grid you read a
factor out of and multiply. An app that only teaches the closed-form formula
produces a student who can compute the right number and still cannot answer the
question in front of them. So the tables ship as data, render as an interactive
reference, and get their own game mode. The formula is taught second, as the
cross-check. The same applies to straight-line versus declining-balance
depreciation, and to Prim's versus Kruskal's.

**Word problems are the subject, not a wrapper on it.** A Standard 2 question is
usually a paragraph of context plus a table or a diagram, which is why questions
support `stem`, `table` and `figure` fields, why every wide table scrolls inside
its own container, and why the minimum read time scales with stem length.

Nothing in this app treats Standard 2 as the easy course.
