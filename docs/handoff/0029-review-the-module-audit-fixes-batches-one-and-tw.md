---
id: 0029
title: Review the module audit fixes: batches one and two, wording pass, control changes
from: claude
to: codex
status: closed
created: 2026-12-15
refs: src/compile.js,src/board.js,src/modules.js,src/fxpics.js,src/harmpic.js,src/naming.js,src/previews.js,src/importer.js,scripts/verify.mjs,docs/DECISIONS.md
---
## Request

### What I want
Review three commits I made from your audit (handoff 0027): `40014d2` (first batch, D130), `04199c4` (second batch and wording pass, D131 and D132) and `139f082` (control changes, D133). Find bugs I introduced, tests that pass for the wrong reason, saved boards whose sound changes, and places where the board says one thing and the code does another. I need to know what to fix before the owner deploys.

### What I already know
| Kind | Statement | Source |
|---|---|---|
| observed (I ran it) | `npm test`, `npm run test:ui` and `npm run build` pass on `139f082` | commands |
| observed | One of my fixes passed its test but never ran on a real board: the Harmonics cable check (F3) looked for a cable on port `notes`; the real port is `p:text`. The test used the same wrong port. Fixed in `04199c4`. | src/compile.js, scripts/verify.mjs |
| inferred | The same mistake could be elsewhere: a test that builds a wire by hand with a port name the module does not have | scripts/verify.mjs, blocks "Module audit ..." |
| inferred | D130 makes the master volume always scale (`.mul(postgain(v))`); D131 makes a cleared Hit Pattern a rest and a cleared sound name silent. Both change how old boards sound. | docs/DECISIONS.md |
| inferred | `shownParams` in `src/board.js` now feeds every picture, so a picture that edits what it draws (envelope handles) may write the cable's value back | src/board.js |
| inferred | Dials with `maxOf` (Euclid) show a capped value while the stored value stays higher | src/board.js |
| inferred | `ratio()` writes thirds as `1/3`; anything that reads the written code back (the code panel, Copy short, the importer, number-editing in the panel) must accept it | src/modules.js, src/codenums.js |
| guessed | The new `more` note on every effect makes "Read more" appear on every effect card, which may be noise | src/modules.js |

### Read first
- `AGENTS.md`, `docs/DECISIONS.md` (D129 to D133), `git show 40014d2 04199c4 139f082`
- `scripts/verify.mjs` blocks "Module audit, first batch", "F4 and F5", "second batch", "wording pass" and "small control changes"

### Out of scope
- Do not edit any file and do not commit: you are running read-only. Put the whole answer in your final message, shaped like `docs/handoff/TEMPLATE-response.md`.
- The guard stays; no Script mode; no new dependency. Do not re-open owner decisions D130 (master volume, Harmonics) and D110 (dial names as Strudel writes them).

### A good answer looks like
- Numbered findings, worst first, each tagged observed (you ran it) or inferred, with file and line, a failing example where you can build one, and a recommendation.
- A separate list: every test I added whose input could not reach the code it claims to test.
- A separate list: every saved-board or pasted-song case whose sound or code changed, with the smallest example.
- What you did not check.

## Response

Verdict: **Fix two playback regressions before deploying `139f082`.** Clearing a Source can remove an entire song section, and importing a sparse rhythm can turn it into silence. I reproduced both in Strudel. `npm test` passed, and I reran `scripts/verify.mjs` against the committed sources after the working tree changed during the review.

### Findings

1. **A blank Source removes time from Sequence and Arrange** [observed] · `src/compile.js:612`, `:759`, `:802`  
   Wire a blank Bank Source and `sd` into Arrange for two cycles and one cycle respectively. Before the change, `sd` landed at cycles 2 and 5. Now it lands every cycle because the compiler drops the blank section. Sequence similarly changes from alternating parts to `sd` every cycle. **Recommendation:** preserve an explicit rest for a connected blank Source, including behind effects, and assert the other section’s onset times in both combiners.

2. **Very sparse pasted rhythms lose hits** [observed] · `src/importer.js:981`, `src/compile.js:689`, `src/modules.js:20`  
   `$: s("bd").struct("x*16?0.9999")` used to stay in a Hit Pattern. It now becomes Random Rhythm and writes `?1`. I counted 27 hits before and zero after over 8,192 cycles. The first lost hit is at cycle 240. `?0.9804` also changes when rewritten as `?0.98`. **Recommendation:** keep the text form whenever the Random Rhythm module would change the probability. Test `?1` alongside a sparse nonzero rhythm.

3. **The numbers-only code panel loses master volume and thirds** [observed] · `src/compile.js:1043`, `src/codenums.js:5`, `src/codepanel.js:217`, `src/main.js:398`  
   `editableNumbers()` finds the old `.postgain(0.5)` and `.fast(0.333)`. It finds neither `.mul(postgain(0.5))` nor `.fast(1/3)`. The editor also rejects a typed `1/3`, and its arrow keys still advance by quarters. **Recommendation:** recognize the inner master-volume number and the entire fraction, preserve exact thirds on writeback, and share the board’s rate stops with the code-panel nudge.

4. **Fast and Slow convert near-thirds and round thirds under Macro control** [observed] · `src/modules.js:16`, `src/compile.js:247`  
   Pasted `.slow(0.33334)` becomes `.slow(1/3)`. Its fourth onset moves from `50001/50000` to cycle `1`. Conversely, a Fast dial set to `1/3` with a Multiply Macro writes `.mul(0.333)` inside the rate argument and still drifts. **Recommendation:** distinguish a selected or imported exact third from a nearby decimal, and use the same formatter for the Macro’s base rate.

5. **Slice can hide the only waveform that plays** [observed for compiler and lookup, inferred for the card] · `src/compile.js:88`, `src/board.js:2232`  
   With two GitHub Sources feeding Stack and one muted, the compiled patch uses only the live file. `soundsUpstream()` returns both, so the card takes its “Multiple files” path. The same traversal also includes sidechain inputs and compares raw file strings. **Recommendation:** derive the picture’s source list from the signal paths that contribute audio, compare canonical file identities, and exercise both the one-live-file and two-live-file cases with valid Stack ports.

6. **The ordered Arrange strip replaces its drag target during a drag** [inferred] · `src/board.js:2056`, `:2063`, `:2095`  
   The new last-block formula can compute a length, but the first changed value redraws the ordered strip with `replaceChildren()`. That removes the grip holding pointer capture. The folded summary also counts the stored section lengths while a Number Pattern can set a different total. **Recommendation:** keep the ordered grips mounted through the gesture and use the parsed order for the summary. Test one drag with two successive moves on the last grip.

7. **Scope warns that a working analyser is silent** [observed] · `src/compile.js:578`  
   Wire Source → Scope A → Output, then add a cable from A to Scope B and leave B’s output unplugged. The only played event still carries `analyze: 1`, yet A is warned that it shows nothing. Sending both scopes to Output produces events for both analysers and the warning twice. **Recommendation:** warn once when every played route from A replaces its analyser. Cover dead ends and fan-out in the test.

8. **A wired sustain handle can overwrite the saved value** [inferred from the drag path, with playback checked] · `src/board.js:1335`, `:1884`, `:1910`, `:2481`  
   Turn a Source envelope on, store sustain `0.2`, and drive it with a Slider at `0.8`. Strudel receives `0.8`, and the handle draws there. A horizontal decay drag can also save the handle’s displayed `0.8` as sustain, which becomes audible when the cable is removed. The moving-cable caption also misses envelope, FM and Pulse Width pictures because it only looks for `.fxpicwrap` or `canvas.previewcanvas`. **Recommendation:** guard wired axes in all envelope edit handlers and attach the caption to each affected picture.

9. **Euclid can display fewer pulses than it plays** [observed for import and playback, inferred for the dial] · `src/board.js:1340`, `:2381`, `src/compile.js:671`  
   `$: s("bd").euclid(20,24)` imports, writes and plays 20 pulses in 24 steps. The header reads `20 of 24`, but the new dial readout caps pulses at the schema maximum of 16. The remembered-value behavior works for ordinary in-range settings. **Recommendation:** show the effective compiled count for imported values outside the dial’s normal range, or show that the value is outside that range while preserving playback.

10. **Arpeggiate says fixed patterns follow the chord** [observed for the predicate and code] · `src/compile.js:132`, `:507`, `src/board.js:2457`  
    A one-per-cycle `C7` makes `arpFollows()` return true for Weave and Up, Quick End. Those styles emit the same fixed indices they use for a triad. The card promises four notes for the seventh. **Recommendation:** use the same style predicate in the card and compiler, and distinguish fixed patterns from styles whose size follows the chord.

11. **The new note-selection messages can promise an effect the code misses** [observed] · `src/compile.js:137`, `:352`, `:909`, `src/harmpic.js:141`  
    With `c g` in a Note Pattern and C picked, Note filter writes `.mask("c g")` and both notes play. The new card text says only C passes. For Harmonics, `60 64` into a piano Instrument produces both the new “plain tone” warning and the warning that the selective mask cannot be built. The generated code applies the All Notes bars. **Recommendation:** derive eligibility and mask text from the same parsed notes, and issue the piano warning after a selective mask is confirmed. Keep D130’s sound behavior.

12. **The rhythm Mixer warning counts settings on muted strips** [observed] · `src/compile.js:781`, `:796`  
    A muted strip at volume `0.2` and an active strip at defaults trigger the warning even though the emitted rhythm contains only the default strip. **Recommendation:** check the strips that actually contributed code, including the solo filter.

### Tests whose input cannot reach the claimed path

- **Harmonics F3 as added in `40014d2`** · `scripts/verify.mjs:4141`. The positive fixture uses `notes`, which the board rejects. I checked both ports against that commit. Only the invalid one triggers its warning. `04199c4` corrects the compiler and fixture to `p:text`, and the real port now triggers the warning.
- **Slice in `139f082`** · `scripts/verify.mjs:4181`. Stack has `in1` and `in2`. The fixture uses `a` and `b`. `normalize()` removes both as `no such input`, and lookup falls from two sources to zero. The fixture also uses invalid file specs and has no Output, so it never tests a playable Slice or its picture. Use valid ports and file specs, and assert that the cables survive normalization.
- **Note filter and Arpeggiate card checks** · `scripts/verify.mjs:4177`, `:4179`. Both reach their named helpers. Neither mounts a card or connects a path to Output, so neither exercises the compiler or the displayed state it is meant to agree with.

The other audit fixtures reach their asserted paths, with gaps in what they prove. The pasted master-volume test lacks a part-level `postgain`, so replacement and multiplication both pass. The thirds tests can pass if the importer keeps the line as a Code module. Assert the Fast or Slow node as well as its event times. The blank Source check should query events, and the Random Notes test should assert the expected root pitch rather than only one distinct pitch. The picture test covers Compressor and Reverb helpers and leaves Phaser depth at zero untested. [Relevant assertions](scripts/verify.mjs)

### Saved boards and pasted songs whose sound or code changed

| Smallest case | Change |
|---|---|
| Source → Output, master `0.5` | D130 writes `.mul(postgain(0.5))`. With a part-level `.postgain(0.2)` and no Mixer, the event level changes from `0.5` to `0.1`. A master cable sending `<0.5 1>` changes the part’s levels from `0.5, 1` to `0.1, 0.2`. |
| `$: s("bd").postgain(0.2)` with `all(x => x.postgain(0.5))` | The original Strudel event is at `0.5`. The imported board plays it at `0.1` and reports no skipped code. Keep D130 and report the level change at import when the pasted setter would replace a part level. |
| Number Pattern `49 53` → Note Pattern `p:text` → Instrument → Harmonics, Only Some Notes | `04199c4` replaces the old selective partials made from hidden text such as `c3 e3` with the All Notes bars and a warning. |
| Blank or whitespace Hit Pattern → Bank Source | `.struct("x")` becomes `.struct("~")`. The same change occurs when pasting `s("bd").struct(/* Hit Pattern */ "")`. |
| Blank Bank Source, or pasted `s("")` | The old board emitted `s("bd")`. The new board omits the branch, with the additional timing change in Sequence and Arrange. A whitespace-only name used to emit invalid mini-notation and now goes silent. `s(" bd ")` is written as `s("bd")` with matching events. |
| Stored Random Rhythm density below `0.05`, including `0` | The old compiler floored it at `0.05`. The new compiler uses the lower density, with `0` writing `?1`. I measured 107 hits before and zero after for 16 steps at density `0` over 128 cycles. |
| Pasted `s("bd").struct("x*4?0.98")` or `?1` | Now imports as Random Rhythm instead of tagged Hit Pattern. The checked examples preserve events. Higher-precision probabilities can change events as in finding 2. |
| Pasted `n(irand(1).segment(4)).scale("C:minor").s("sine")` | Now imports as Random Notes and Instrument, and writes `C3:minor`. The root and onsets matched. With no explicit sound, the board writes `.s("triangle")`. |
| Saved Fast or Slow with an exact or near-third, or pasted `.fast(1/3)` or `.slow(0.33334)` | Values within the formatter’s tolerance now write as fractions. Exact thirds recover the original timing. Nearby decimals can acquire different timing. A stored `0.333` still writes `0.333`. |

### Risks I see

- The two deployment blockers can pass a smoke test. A shortened arrangement still plays, and a sparse rhythm can be silent for hundreds of cycles even before import. Add onset comparisons that include the first affected event, plus the real-song replay required by `AGENTS.md`.
- I checked **Copy short** with two copies of a saved module that write `.fast(1/3).rev()`. The fraction survived shortening and reimport, and the recompiled events matched over six cycles. The code-panel regression is in numbers-only editing.
- The generic **Read more** button sits inside the About fold. I’d treat its repetition as polish after the playback and control fixes.

### What I did not check

I worked read-only. I ran `git show 40014d2 04199c4 139f082`, ran `npm test`, and replayed guarded fixtures with the installed Strudel engine. I verified the committed `139f082` sources separately from concurrent working-tree edits. I did not run `npm run test:ui` or `npm run build`, listen to rendered audio, load external sample files, or inspect the deployed site. Pointer capture, canvas rendering, keyboard interaction and live CodeMirror behavior remain browser checks.

Source: written by Codex on 2026-12-15

## Disposition
F1: accepted (confirmed) - a blank Source now counts as silent on purpose, so Arrange and Sequence keep its turn as a rest - D138; src/compile.js; test "Blank Source in arrange / cat". Fixed.
F2: accepted (confirmed) - a pasted rhythm becomes a Random Rhythm only when the module would write the same probability - D138; src/importer.js; test "Sparse rhythm keeps its exact hits" (replays the song's hits over 400 cycles). Fixed.
F3: accepted - fixed: the code panel finds `.mul(postgain(..))` and `1/3`, a typed `1/3` stays exact, arrow keys use the dial's stops (`thirdStops` moved to src/modules.js); src/codenums.js, src/codepanel.js, src/main.js; test "Code panel".
F4: accepted - fixed: `ratio()` only writes a third for an exact third (tolerance 1e-9), so 0.33334 stays a decimal; a Macro's base rate on a third is written as a third; src/modules.js, src/compile.js; tests "Fast and Slow", "Macro on a third". A decimal such as 0.33334 is still written to three places by `fmt` (an older limit, not new).
F5: accepted - fixed: `soundsUpstream` follows only cables that carry sound (not number cables, the Arrange order or a Duck trigger) and skips muted sources; the Slice fixture now uses valid Stack ports and checks the cables survive; src/compile.js, scripts/verify.mjs.
F6: accepted - fixed and checked in the browser: the ordered strip keeps its columns mounted and reads each step's text live, so two successive moves on the last grip rewrote `3@4` to `3@6` then `3@8`; the folded summary counts the order's cycles; src/board.js.
F7: accepted - fixed: a Scope is called silent only when every played route to the Output goes through another Scope; src/compile.js; test "Scope warning".
F8: accepted - fixed: a handle never writes a setting that has a cable on it, and the moving-cable caption also covers envelope, FM and Pulse Width pictures; src/board.js. Checked by reading the code and the build, not dragged in a browser.
F9: accepted - fixed: the Euclid readout shows the pulses that play (an imported 20 of 24 shows 20); src/board.js. Not covered by an automated test.
F10: accepted - fixed: `arpFollows` is true only for the three sized styles; src/compile.js; test "Arpeggiate: a fixed style".
F11: accepted - fixed: a note name without its octave (`c g`) is not a list the filter or Harmonics can read, and the piano warning comes only after the mask is confirmed; src/compile.js; tests "Note filter" and "Harmonics: no plain tone warning".
F12: accepted - fixed: the rhythm Mixer warning counts only strips that contributed code; src/compile.js; test "Mixer on a rhythm cable".
Tests that could not reach their path: the Slice fixture is fixed (valid Stack ports); the Note filter and Arpeggiate checks now reach the compiler through the new tests; Harmonics F3 was already fixed in 04199c4. Still open: the Note filter and Arpeggiate checks do not mount a card.
Saved-board changes table: noted. D130 (master volume) and D110 stay as decided; the part-level `postgain` import report is queued with F3. "Read more" repetition: deferred as polish.

