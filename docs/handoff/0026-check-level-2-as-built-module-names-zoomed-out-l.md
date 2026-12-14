---
id: 0026
title: Check level 2 as built: module names, zoomed-out labels, add menu, zoom to selected
from: claude
to: codex
status: ingested
created: 2026-12-13
refs: docs/DECISIONS.md,src/naming.js,src/board.js,src/main.js,src/formmap.js,src/style.css
---
## Request

### What I want
Test level 2 (D103) as it is built, in the working tree, before the owner is asked to commit it. It names modules after what they play and adds zoomed-out labels, an ordered add menu, one module search and a "selected" zoom button. I want faults, not a design opinion. Earlier rounds judged pictures and a plan; this one judges the code that exists (`git diff -- src` and the new `src/naming.js`).

Give a result for **every** check below: `pass`, `fail` or `could not test`, with the evidence (the command and its output, or file:line). A check with no evidence counts as not done. `src/naming.js` is pure, so run it with `node` on graphs you build yourself instead of only reading it.

1. **Names after rewiring.** `instrumentFor`: a note source feeding one sound, two sounds, the same wave twice, a sampler, a mixer, an effect chain, a parameter or key cable, a muted or bypassed module, a cycle of cables. Say for each what is shown and whether it is true.
2. **Stale names.** `paintName` in `src/board.js` only repaints when the text changes, and `syncNode` is not called for every change. List every path that can change a name (rewire, undo, delete, key module, knob cable, group, collapse, code-panel edit, room update) and whether the header and the zoomed-out label follow it.
3. **Every summary against the module's real parameters** in `src/modules.js`: wrong parameter names, a value driven by a cable or a text expression stated as if fixed, `×undefined`, very long or empty text, other module types that should have a summary because two of them look alike.
4. **Song map lane names** (`voiceName`): parallel sources, a combine module, two lanes with one name, and whether a lane can be named after something that is not what it plays.
5. **Add menu and both searches.** Empty query, a query matching only a description, My modules, hidden modules, single-instance modules already on the board, Enter on the module list's first match.
6. **Zoom to selected.** Selection of one collapsed module, a module inside a folded group, a very tall module, Flow view, phone width.
7. **Zoomed-out labels** (`.n-far` in `src/style.css`): what they cover, whether jacks and controls still take clicks, collapsed modules, the delete button, `pointer-events`.

Then list the five checks you would have a person do by hand, as steps with the expected result.

### What I already know
| Kind | Statement | Source |
|---|---|---|
| observed (I ran it) | `npm test` and `npm run test:ui` passed when level 2 was built | the runs |
| observed (I ran it, headless Chrome 1440x900) | Lesson "song": headers show the summaries; feeding one melody into two instruments makes it show its notes instead of a sound; undo restores it | DOM text |
| observed (I ran it) | Zoomed-out labels of collapsed modules were clipped to nothing readable; fixed today in `src/style.css` (`.node.collapsed > .n-far`) | screenshot 1 is after the fix |
| observed (I ran it) | At 1100 px and narrower the top bar runs off the screen; the deployed build without levels 1 and 2 does the same, so it is not from this work | headless measurement of both |

The attached screenshots, in order: (1) zoomed out with two collapsed modules; (2) near view with long sound names; (3) a folded group; (4) 1000 px wide; (5) phone Flow view.

### Read first
- `AGENTS.md`, `docs/DECISIONS.md` (D102, D103), `git diff -- src`, `src/naming.js`

### Out of scope
- Do not edit any file and do not commit: you are running read-only. Put your whole answer in your final message, shaped like `docs/handoff/TEMPLATE-response.md` (verdict first, numbered findings tagged observed / inferred / guessed).
- No redesign, no new dependency, no Script mode. The guard stays.

### A good answer looks like
- A table of the seven checks with a result each, then findings ranked by severity with a reproduction and a small fix, then the five hand checks and what you did not test.

## Response
<!-- receiver: write below this line, then set status: answered -->


Verdict: **Request changes before treating D103/D104 as complete.** Four reported naming fixes pass the rerun; the collapsed-label fix is supported by the code but still needs browser verification. Remaining faults affect Melody summaries, My modules search, folded-group zoom, silence detection, and “show” for off-screen notes.

**Observed:** current `npm test` exited **0**; `git diff --check` passed. I changed no files.

| Check | Result | Evidence |
|---|---|---|
| 1. Names after rewiring | **pass** | Constructed Node graphs produced the routing results listed below; `src/naming.js:20`. |
| 2. Stale names | **pass** at function/source level | Actual `paintName` with lightweight DOM doubles followed store updates, undo, accepted code edits and room updates; `src/board.js:2246`, `src/main.js:1098`. |
| 3. Every summary | **fail** | Melody fallback includes held-over notes and omits split-step notes; sample-name parsing splits valid identifiers. Findings 3 and 6. |
| 4. Song-map names | **fail** overall | Sound-swap and shortening fixes pass. The source-name parsing fault still propagates into lane names; `src/naming.js:113`. |
| 5. Add menu and searches | **fail** | A matching saved module appears in the palette, but Enter does nothing; category/description matching differs between searches. Finding 4. |
| 6. Zoom to selected | **fail** | A selected member of a folded group is discarded because its width is zero; the enabled button does nothing. Finding 5. |
| 7. Zoomed-out labels | **could not test** live | Current CSS and event handling support the intended fix; local Chrome returned `ERR_CONNECTION_REFUSED` for `localhost:5174`. Details below. |
| D104. Silence explanations | **fail** | Empty melody, rests, zero gain and disconnected solo can still display `playing`. Finding 1. |
| D104. Notes outside the view | **fail** | Counts pass tested cases; “show” can leave the requested note outside the view. Finding 2. |

Tests described as observed below used `node --input-type=module -e …`, adding `--import ./scripts/stub-loader.mjs` for compiler/Strudel tests. UI functions were extracted unchanged from the current files and exercised with small doubles; these are **not browser interaction tests**.

### Reported fixes rechecked

| Fix | Result | Current evidence |
|---|---|---|
| Keyed chord names | **pass — observed** | D-minor Key gives `Dm Am A# Gm`, matching compiled `chord("<Dm Am A# Gm>")`. A held four-step C summarizes as `C`, excluding covered chords. `src/naming.js:65`. |
| Drum hits in split steps | **pass — observed** | Parent `on:false`, with one active `sub2` child, summarizes as `kick`; real Strudel returns a `bd` event. `src/naming.js:52`. |
| Lane names after code/Harmonics swaps | **pass — observed** | `.s("triangle")` after Sawtooth yields lane `Strudel Code`, with event sound `triangle`. Harmonics `base:user` yields `Harmonics`, with sound `user`; `base:keep` retains `Sawtooth`. `src/naming.js:109`. |
| Lane-name shortening | **pass — observed** | Actual canvas drawing function, using a recording context, emitted `Electric guitar m…` / `Electric guitar… 2` at desktop width and `Electric gu…` / `Electric… 2` at phone width. `src/formmap.js:11`, `:89`. |
| Collapsed zoomed-out label | **could not test live — inferred fix** | It is centered, allowed beyond the thin bar, limited to one line, and no longer has `pointer-events:none`. Label presses now enter the module drag handler. `src/style.css:1493`, `src/board.js:2514`. |

### Findings

1. **D104 uses “compiled branches” as a test for audible content** [observed] — [src/main.js:1235](/Users/frason/Developer/Strudel_Board/src/main.js:1235)

   `silentWhy()` immediately returns nothing when `current.played` is nonzero. That counter increments for emitted `$:` expressions, not audible events (`src/compile.js:970`).

   Reproductions and outputs:

   | Board | Actual result | Status |
   |---|---|---|
   | Empty Melody → Instrument → Output | `played:1` | `playing` |
   | Source pattern `~ ~` → Output | Real query returns `[]` | `playing` |
   | Source → Mask `0 0` → Output | Real query returns `[]` | `playing` |
   | Source → Output, master volume 0 | Events contain `postgain:0` | `playing` |
   | Source with gain 0 → Output | Events contain `gain:0` | `playing` |
   | Connected Source A; solo disconnected Source B | Normal graph `played:1`; audition graph `played:0` | `playing` |

   **Small fix:** derive structural silence from the same audition graph used by `heard()`, and handle provable empty/zero-level cases. Keep unknown or temporarily resting patterns distinct from proven silence; a short event query alone cannot establish permanent silence.

2. **“Show” does not necessarily reveal the off-screen note** [observed] — [src/board.js:2475](/Users/frason/Developer/Strudel_Board/src/board.js:2475), [src/modules.js:1054](/Users/frason/Developer/Strudel_Board/src/modules.js:1054)

   Reproduction: Melody in note-name mode, `octave:3`, `nr:7`, containing C3. Its visible range is F♯3–C4. The indicator correctly says `1 below this view`, but “show ↓” writes octave **3 again**. The note remains hidden.

   A C7 note similarly remains above the view after “show ↑”: `model.view()` clamps to octave 5, whose default range ends at C6.

   **Small fix:** calculate a view that contains the note using the current row count. For pitches outside supported bounds, expand the supported view or explain that limit instead of offering an ineffective button.

3. **Melody’s fallback summary reads stored cells rather than played notes** [observed] — [src/naming.js:43](/Users/frason/Developer/Strudel_Board/src/naming.js:43)

   This appears when there is no unique destination Instrument and the scale is off.

   - Cells C3 held for two steps, followed by E3: summary is `c3 e3`; compiled pattern is `note("c3@2")`; real query contains only C3.
   - A split step with parent `n:null` and a G3 child: summary is empty; compiled pattern is `note("[g3 ~]")`; real query contains G3.

   **Small fix:** build the preview from `playedNotes(n, false)`, which D104 already uses successfully, then apply the length limit.

4. **My modules bypass the shared palette search and Enter selection** [observed, function test] — [src/board.js:2883](/Users/frason/Developer/Strudel_Board/src/board.js:2883)

   With saved module “Zebra Kit”:

   - Palette query `Zebra`: saved row visible, no highlighted result, Enter adds nothing.
   - Add-menu query `Zebra`: finds the saved module.
   - Queries `my modules` and `saved`: find it in the add menu but hide it in the palette.

   `filterMine()` only checks the saved name, and saved entries are absent from `items`, which supplies `firstMatch()`.

   **Small fix:** give saved entries the same searchable descriptor and ranked selection path as built-ins; dispatch their selected action through `addModule`.

5. **Zoom to selected silently ignores folded-group members** [observed function behavior; inferred UI reproduction] — [src/board.js:696](/Users/frason/Developer/Strudel_Board/src/board.js:696)

   Select a member, then fold its group. Folding preserves selection but applies `.gh { display:none }`. `zoomToSelection()` excludes its zero-width element and returns. The button remains enabled because `paintSelbar()` checks only `selection.size`.

   Executing the current function with folded-member dimensions produced `calls:0`, leaving zoom at `0.32`.

   **Small fix:** resolve hidden members to their visible group bounds, or unfold them before measuring. At minimum, disable the action when nothing selected can be framed.

6. **Sample summaries can invent separate sound names** [observed] — [src/naming.js:17](/Users/frason/Developer/Strudel_Board/src/naming.js:17)

   A Source with `name:"foo-bar"` produces summary `Foo · Bar`, while real Strudel returns the single sound identifier `foo-bar`. Leading numeric portions also disappear: `808bd 808sd` becomes `kick · snare`.

   The same summary is used for song-map lanes. Very long individual identifiers are also unbounded by `list()`; a 200-character name produced a 200-character summary.

   **Small fix:** preserve complete sample identifiers when extracting mini-notation atoms, including supported hyphens and leading digits, then bound the final summary. Do not split one identifier into multiple apparent sounds.

7. **An open status explanation can retain the previous warning** [inferred] — [src/main.js:1222](/Users/frason/Developer/Strudel_Board/src/main.js:1222)

   Open the `no Output` explanation, then add an unwired Output while playback continues. `paintStatus()` changes the toolbar to `not wired`, but updates neither the existing popup’s text nor its contents. It only closes the popup when the status stops being a warning/error.

   **Small fix:** refresh or close the open explanation whenever its message changes.

### Answers to the numbered questions

**Q1. Names after rewiring**

All requested graph cases were rerun through `summaryOf()`, which exercises private `instrumentFor()`:

| Case | Observed summary | Assessment |
|---|---|---|
| One Sawtooth Instrument | `for Sawtooth` | **pass** |
| Sawtooth and Triangle | `c3 e3` | **pass** — avoids choosing one |
| Two Sawtooth Instruments | `for Sawtooth` | **pass** — one sound identity |
| Recorded-piano Instrument | `for Piano` | **pass** |
| Bank Source sampler | `c3 e3` | **pass**, conservative fallback; direct note-to-rhythm wiring is not a legal normal route |
| Notes → Mixer → Instrument | `for Sawtooth` | **pass** |
| Notes → Reverse → Instrument → Reverb | `for Sawtooth` | **pass** |
| Parameter-only or key-only cable | `c3 e3` | **pass** — excluded |
| Muted Sawtooth Instrument | `for Sawtooth` | **pass as destination identity**, not an audibility claim |
| Sawtooth plus muted Triangle | `c3 e3` | **pass**, conservative; muted destinations still count |
| Bypassed Reverse before Instrument | `for Sawtooth` | **pass** |
| Cable cycle, with/without Instrument | `for Sawtooth` / `c3 e3` | **pass** — terminates; malformed-graph robustness test |

These names describe destination Instruments. They do not account for later sound replacement or prove that anything is audible.

**Q2. Stale names**

I found **no independent `paintName` cache-invalidation fault**.

The common path is store notification → `afterChange()` → `board.sync()` → `syncNode()` for **every node** → `paintName()`. A rebuilt node gets a fresh view object, so its previous `what` cache is not reused.

| Change path | Header and far-label result | Evidence |
|---|---|---|
| Rewire | Both changed from `for Sawtooth` to note preview | `main.js:638`; observed function test |
| Undo | Both restored `for Sawtooth` | `store.js:114`; observed |
| Delete destination | Both reverted to note preview | `main.js:627`; observed |
| Key connection/change | Both changed to D-minor, then F-minor chord names | `main.js:698`; observed |
| Knob cable | Both changed `low-pass 800 Hz` → `low-pass` | `main.js:638`; observed |
| Group/fold | Labels remain current while members are hidden | `main.js:810`, `board.js:2668`; function test/source trace |
| Collapse/expand | Fresh view receives both labels | `board.js:2100`, `:2674`; source trace and function test |
| Accepted code edit | Both changed `for Sawtooth` → `for Square` | `main.js:1049`; actual reconciler returned `updated:["s"]` |
| Room update | Both changed to `for Sine` | `roomsync.js:27`, `store.js:98`; observed store-sync test |

An unsupported code edit can remain unapplied; that is different from a stale rendered name.

**Q3. Every summary against parameters**

All **83 module types** were instantiated with `makeNode()` and passed through `summaryOf()` without exceptions.

| Summary implementation | Result |
|---|---|
| `sample` | **fail** — identifier parsing, finding 6 |
| `samplesource` | **pass by inspection** — reads `src`, strips filename extension, clips to 24 characters |
| `synth` | **pass** — reads actual `wave`; long names rely on CSS truncation |
| `drums` | **pass** — split-step fix verified; muted tracks excluded |
| `melody` | **fail** — fallback played-note semantics, finding 3 |
| `notetext`, `randnotes` | **pass** — unique destination or bounded text/effective-key fallback |
| `chords` | **pass** — effective Key and held steps now respected |
| `take` | **pass** — custom name clipped; default “Take” intentionally omitted |
| `hitpattern`, `numpat` | **pass** — expression text retained and clipped to 18 characters |
| `key` | **pass** — root and scale |
| `euclid`, `every` | **pass** on valid parameters |
| `filter` | **pass** — correct `type`/`cutoff`; wired or nonnumeric cutoff omits the frequency |
| `fast`, `slow`, `ply`, `transpose` | **pass** on valid parameters; wired values suppressed |

No wrong parameter keys were found. Deliberately removing parameters produces `×undefined` and similar strings, but `cleanParams()` restores defaults; I did **not** reproduce that through a validated normal board.

Injected numeric-parameter expressions remain visibly expressions, not fixed numbers, and validation replaces those unsupported raw values. Legitimate text-pattern summaries retain their notation.

Empty summaries fall back to the module title. Additional types with materially different settings but identical far labels include Wave, Random, Rhythm Sequencer, Mask, Sometimes, Arpeggiate and Slice. This is a **coverage gap**, not a claim that their existing summaries are incorrect.

**Q4. Song-map lanes**

- **Pass:** two parallel sources feeding one effect fall back to the effect name; a two-source Sequence becomes `Sequence`.
- **Pass:** duplicate source names become the base name and `… 2`; the drawing now preserves that suffix.
- **Pass:** the reported code/Harmonics sound-swap cases.
- **Fail:** Source identifier corruption from finding 6 is inherited by `voiceName()`.
- **Inferred:** treating every Code transform as potentially sound-changing is conservative; a harmless code transform can lose a useful sound name, but does not falsely assert one.

**Q5. Add menu and both searches**

- **Pass:** empty add menu puts My modules first, then `drums, melody, synth, sample, chords, reverb, filter, delay`; code modules are last.
- **Pass:** description-only query `backwards` matches Reverse, Jux and Palindrome in both searches.
- **Pass:** short query `out` avoids description noise.
- **Pass:** hidden `samplesource` is absent from both.
- **Pass:** an existing Output is excluded from the add menu and disabled in the palette; Enter adds no second Output.
- **Pass:** palette query `instrument` highlights and adds Instrument, ahead of description matches.
- **Pass:** empty palette query has no highlighted first result and Enter does nothing.
- **Fail:** saved-module matching and Enter behavior, finding 4.

Equal-ranked results can have different order because the palette uses palette order while the add menu uses module-definition order.

**Q6. Zoom to selected**

Executing the actual function with explicit geometry gave:

| Case | Result |
|---|---|
| One collapsed module | **pass at math level:** zoom 100%, centered |
| Member of folded group | **fail:** no view update |
| 1,800 px-tall module | **pass at math level:** zoom 60%, top at 60 px; lower portion intentionally exceeds viewport |
| Flow | **pass by inspection:** zoom controls are intentionally hidden, `style.css:876` |
| 390 px-wide Board | **pass at math level:** 300×600 module framed at about 96.7%, top 60 px |

Actual viewport layout, touch interaction and overlay clearance remain untested.

**Q7. Zoomed-out labels**

Current source indicates:

- Below 60%, the label covers the header and potentially the top of the body, depending on wrapped text height.
- Labels now receive pointer events and select/drag the module; covered controls should not receive those presses.
- Jacks have z-index 5, above the label’s 4.
- Collapsed labels extend beyond the thin bar, omit the secondary type line, and clamp to one line.
- There is no current per-module `.n-del` button to protect: Delete is in the More menu and selection toolbar. The covered More button is not visually available until zooming in.
- Controls outside the label remain interactive.

These are **inferred from `style.css:1487–1495` and `board.js:2505–2514`**. Actual hit-testing, overlap with neighboring modules, and the collapsed-label visual fix need the hand check below.

**D104 additional results**

Silence status correctly produced `no Output`, `not wired`, and `silent` for missing Output, unwired Output and a muted connected source. Warning text became keyboard-focusable with `role="button"`; idle/loading/error states retained priority. Broader silence failures are in finding 1.

The note indicator correctly handled visible notes, notes above and below, scale degrees, held-over notes, split-step holds and an empty sequence. Tested “show” actions left compiled music unchanged. Its viewport-targeting failures are in finding 2. The ▲/▼ cell click now calls `setCell()` rather than changing octave (`board.js:1650`); live clicking remains unverified.

### Five hand checks

1. **Names through edits and history.** Connect Melody to Sawtooth, add a Triangle destination, undo, change the sound through the code panel, then repeat through a second room client.  
   **Expected:** header and far label agree after each change; two different destinations use the fallback; undo restores the former name.

2. **Far-label hit areas and selected zoom.** At roughly 32%, test expanded and collapsed modules with long names. Drag labels, connect both jacks, then select a module inside a group and fold it.  
   **Expected:** labels remain readable; dragging changes no hidden controls; jacks work; selected zoom reveals the selected content. **Current folded-group failure is expected.**

3. **Search parity and saved modules.** Save “Zebra Kit”; search `Zebra`, `my modules`, `backwards`, `instrument`, and `out` in both places. Press Enter with an existing Output.  
   **Expected:** saved matches can be added by Enter; built-in highlighted matches add correctly; no duplicate Output. **Current saved-module palette failures are expected.**

4. **Silence status while editing.** Start with no Output, add an unwired Output, connect a source, mute it, then try an empty Melody, all rests, zero master volume and disconnected solo. Open the full explanation while changing cases.  
   **Expected:** each proven-silent case explains its cause, and the open explanation stays current. **Current D104 gaps are expected.**

5. **Off-screen notes at desktop and phone widths.** Put notes above and below the view, include a held note and split step, shorten the grid to seven rows, and press each “show” button. Also click an ▲/▼ cell.  
   **Expected:** counts exclude covered notes; “show” reveals its target without changing playback; cell clicks edit notes without moving the view. **Current shortened-grid and extreme-pitch failures are expected.**

### Risks I see

- Incorrect labels and silence messages can send a learner toward the wrong control even though compilation remains correct.
- Passing Node tests does not establish CSS hit-testing or touch usability.
- The new regression tests cover the reported naming fixes, but not the D104 failures above.

### What I did not check

- No live test of the current local app: `localhost:5174` refused the connection. The isolated Chrome window was closed afterward.
- No current screenshots, real pointer/touch tests, audio listening, live room exchange, or `npm run test:ui`.
- No build, dependency installation, deployment, commits, or file edits.
- The supplied screenshots predate the latest fixes and were not treated as proof of current behavior.

Source: written by Codex on 2026-12-13.

## Disposition

All seven were confirmed by reading the code named and are fixed (not yet committed). Codex's runs were not repeated one by one; the new checks in `scripts/verify.mjs` ("what Codex's test of level 2 found") and headless Chrome prove the fixes.

F1: accepted - "played" counts lines of code, not audible sound - `nothingToHear()` in `src/naming.js`, asked of the same graph the player gets (solo and loop included). Only provable cases warn: muted, empty, all rests, gain 0, a mask of zeros, master volume 0. Verify checks.
F2: accepted - `viewFor()` in `src/modules.js` picks a view that holds the note, adding rows back if needed; a note the grid cannot reach is said so, with no button. Verify check and browser.
F3: accepted - the preview uses `playedNotes()`. Verify check.
F4: accepted - saved modules use the same search and Enter adds them. Browser check.
F5: accepted - a hidden member is framed by its folded group. Browser check.
F6: accepted - names are split only where mini-notation splits them, and each is clipped. Verify check.
F7: accepted - an open explanation follows the message. Read in the code only; not driven in a browser.
Q1, Q2: passed, no action. Q3: the other types that look alike (Wave, Random, Rhythm Sequencer, Mask, Sometimes, Arpeggiate, Slice) - deferred, they keep their titles.
Hand checks 1 (second room client) and 2 (real pointer on zoomed-out labels): deferred to the owner; not run.
