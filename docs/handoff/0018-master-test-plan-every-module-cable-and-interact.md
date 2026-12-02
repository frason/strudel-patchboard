---
id: 0018
title: Master test plan: every module, cable and interaction
from: claude
to: codex
status: ingested
created: 2026-12-01
refs: docs/TEST-PLAN.md,docs/ROADMAP.md,docs/DECISIONS.md
---
## Request

### What I want
Work through `docs/TEST-PLAN.md`, the master list of what to test (83 modules, 255 parameters, 1,731 direct cable pairs, 12 cross-cutting sections), and report a result for every row you touch. This is the first systematic pass over how modules interact; until now the tests were written feature by feature. It feeds the owner's decision on what to fix before more features (rooms, sharing Sample Source). It is a large job: do it in the order the plan suggests and **stop with an honest partial report rather than thin coverage of everything**. You may split the work over several answers: add a dated "Pass N" heading to the Response each time and carry the unfinished IDs forward.

### What I already know
| Kind | Statement | Source |
|---|---|---|
| observed (I ran it) | `npm test` passes (853 checks) but the checks are hand-picked per feature; no list says which modules or pairings are untested | `scripts/verify.mjs` |
| observed (I ran it) | The plan is generated from `src/modules.js`; `npm test` fails when it is stale | `scripts/make-test-plan.mjs --check` |
| observed (Codex, earlier) | Open findings from 0014, 0015 and 0017 are listed in Part D of the plan: confirm them, do not report them as new | `docs/handoff/0014`, `0015`, `0017` |
| inferred (I read the code) | The cable rules are in each module's `inputs` and `PORT_TYPES`; `validateShape` and `cleanGraph` refuse bad cables in files | `src/modules.js`, `src/graph.js`, `src/validate.js` |
| inferred (I read the code) | Compiled `code` (portable) differs from `run` (what the engine plays) when a Source is present | `src/compile.js`, D50 |
| guessed | Order-dependent chains (cut groups, `stack` order, Slice/Chop after Source) are where most undiscovered faults are | - |

### Read first
- `docs/TEST-PLAN.md`: the whole plan, especially "How to use" and the checks A1 to A9.
- `docs/handoff/CONTEXT.md` and `AGENTS.md`: repository rules.
- `docs/DECISIONS.md` D46 to D58: the newest behaviour (Source switch, portable code, envelope, memory bounds).
- `scripts/verify.mjs` and `scripts/stub-loader.mjs`: how tests run real Strudel in node.
- `src/modules.js`, `src/compile.js`, `src/importer.js`, `src/validate.js`, `src/guard.js`: the code under test.

### Out of scope
- Do not edit `src/`. Scratch probes and fixtures stay out of the commit.
- No network audio downloads, accounts, deploys, or Cloudflare resources. Generate audio locally.
- Do not propose Script mode (the owner declined it) or a CRDT for rooms.
- Do not re-review the rooms design (0017) or the items in Part D beyond confirming them.

### A good answer looks like
- A top summary: counts of pass, FAIL and could-not-test per Part (A, B, C), the five most serious findings, and which IDs are **not done**.
- Findings ranked P1 (wrong sound or security), P2 (wrong display or lost work), P3 (polish), each with the smallest input that shows it, expected versus actual, and the file and line you believe is responsible (marked inferred).
- A results table `ID | result | evidence` for everything touched (the format is at the end of the plan). A script that ran the cable pairs (B3) with its output summarised is better than 1,731 rows by hand: list the failing pairs only, and give the script text or the exact command.
- For each cross-cutting section X1 to X12, one paragraph: what you ran, what you could not run (a real browser, a real device, a long session), and what remains.
- Proposals for regression tests are welcome as text; do not add them to `scripts/verify.mjs`.

## Response
### Pass 1 — 2026-12-01 — committed baseline `66d8b64`

Verdict: **partial audit, three new faults worth fixing before more features.** This pass starts with Part B as requested. It is an event/query audit, not a claim that every module sounds right, that browser controls work, or that Sample Source is now safe to share. No production source or generated plan was edited.

#### Coverage counts

Counts below are **plan IDs**, not assertion totals. A FAIL can be established by one counterexample; a pass covers only the fixture and rule stated below.

| Part | pass | FAIL | could not test completely | Not done |
|---|---:|---:|---:|---|
| A | 0 | 0 | 0 | All 747 `M-*:A1..A9` checks and the 255 parameter rows remain uncompleted; using a module in a cable fixture does not complete its sheet. |
| B | 1,638 | 9 | 91 | B1/B2 used as specifications, not separately certified; B4.7 not started. B4.4/B4.6/B4.8 have failing cases but unfinished variants. |
| C | 0 | 3 | 0 | Everything except the failing X1.2, X2.4 and X5.2 checks described below. Subcases of those three also remain. |

Part B arithmetic: **B3 = 1,634 pass, 6 FAIL, 91 incomplete** of 1,731 direct IDs; seven B4 IDs touched = four pass, three FAIL. The 3,160 admission cases, 1,989 transform-order cases and 200 seeded chains are supporting assertions, not thousands of additional completed plan IDs. Known Part D confirmations are reported separately, not counted as new findings.

The five highest-priority issues from this pass are the three new findings F1–F3 below, plus **known** 0014 F1 (changed chord timing on import) and **known** 0015 F4 (a disconnected Arpeggiate changes another branch's pitches). I am not inventing five new defects to fill the requested summary.

#### New findings

1. **[P1] Accepted trigger → Chop/Jux → Source chains silently lose every hit. [observed; cause inferred]**
   - IDs: `C-hitpattern->chop.in`, `C-randrhythm->chop.in`, `C-rhythm->chop.in`, and the corresponding three `->jux.in` IDs. `whyNot` accepts all six; normalization retains the cables; final code passes the guard.
   - Smallest useful fixture: Hit Pattern `x ~ x x` → Source, Bank mode `bd` → Output. Real Strudel gives **12 attacks over four cycles**. Insert default Chop between the rhythm and Source; attacks become **0**, with **`issues: []`**. Default Jux has the same result. Expected: a usable rhythm reaches Source, or an explicit refusal/warning explains that this transformation cannot operate on that trigger representation; not unexplained silence.
   - Actual emitted expressions are `s("bd").struct(/* Hit Pattern */ "x ~ x x".chop(8))` and `s("bd").struct(/* Hit Pattern */ "x ~ x x".jux(rev))`. Control: putting these transforms **after** a sound is a different typed chain; that is not the broken fixture.
   - **Inferred locations:** `src/modules.js:388–391,437–440` advertise `trigger` through `PATTERN_TYPES`; `src/compile.js:628–636` applies the sound-control transform to the naked rhythm, and the downstream Source's `struct` sees no usable hits. Real Strudel itself reproduces the empty result, so matching a native-method reference alone is not a sufficient oracle for a usable module connection.
   - Recommendation: narrow admission for these unsupported trigger cases, or explicitly handle the trigger representation without losing hits. Reuse the same restriction in loaded-board normalization. Do not silently bypass a requested transform. Add exact-event cases for all three rhythm producers and both destinations; test `striate` and non-default Jux options before choosing the complete allowed set. No guard weakening is needed.

2. **[P1 risk / P2 layout contract] Output scheduling order depends on positions and IDs. [observed order/code change; audible cut-group consequence inferred]**
   - IDs: `B4.4`, `X1.2`; also relevant to every module's future A7 move check. Two Code Sources contain `s("bd").cut(1)` and `s("sd").cut(1)` and feed Output in that cable order. Put bd at y=0 and sd at y=100: code writes bd then sd. Move only sd to y=-100: code writes sd then bd. The cables, patterns and settings were untouched. Real Strudel query order reverses accordingly.
   - With tied positions, renaming only source ID `a` to `z`, updating its wire endpoint, also reverses code order. Compiling an identical graph twice is stable, but the stronger ID/layout invariance in X1.2 is false.
   - In 18 ordered fan-in probes (Fast, Slow, Output; 2/3/8 inputs; forward/reverse cable insertion), **15 passed and three failed**: Output with reversed cable insertion, at 2, 3 and 8 inputs. Fast and Slow preserved cable order in these cases.
   - **Inferred location:** `src/compile.js:890–893` sorts Output inputs by y, x, then ID. This differs from the order used by other multi inputs. `node_modules/superdough/sampler.mjs:340–347` cuts a prior voice in the same cut group, so this ordering can affect audible output. This pass did not record a PCM cut-group comparison; the observed fact is changed compilation and scheduling order.
   - Recommendation: choose one stable musical input order independent of layout and incidental IDs; existing cable order is the smallest consistent option. Preserve that order through save/import/undo. Add position-only and ID-only tests with order-sensitive events. This is **distinct from known 0017 F3**, which concerns the room diff/undo losing array order even if the compiler preserves it.

3. **[P1] A keyed Chord Sequencer can silently emit pitches outside its selected scale. [observed; cause inferred]**
   - ID: `B4.8`. Tested Melody, Random Notes and Chords with two roots, C/F#, across all ten Key scales: **54/60 cases passed pitch-class membership, six failed**, all Chords under major pentatonic, minor pentatonic or blues. This is a musical membership check, not a complete voicing oracle.
   - Minimal example: Key **C minor pentatonic** → Chord Sequencer, one tonic degree `{i:0,ext:''}` → sine Instrument → Output. Allowed pitch classes are C, Eb, F, G, Bb. Code instead emits `chord("<C>").voicing().s("sine")`. At cycle 0 it plays **E3, C4, E4, G4, C5**, all from 0 to 1; E is outside that scale. The C natural-minor control emits Cm and stays in scale.
   - Expected: notes from the chosen scale, or a clear unsupported-scale refusal. I am not prescribing a particular pentatonic voicing: the error is silently substituting an out-of-scale major chord.
   - **Inferred location:** `src/chords.js:18–30` computes skip-two scale intervals, then `triadOf` approximates intervals it cannot represent as major/minor; `src/compile.js`'s Chords case emits that symbol. Five/six-note scales need not yield an ordinary tertian triad.
   - Recommendation: explicitly handle supported chord qualities or refuse unsupported scale/chord combinations with a clear message. Do not remove useful pentatonic/blues scales from Melody/Random Notes merely to hide this. Add roots/degrees/extensions to the regression, including these six failing cases.

#### Result ledger

All evidence below is **observed** unless stated otherwise. The complete per-case JSON remains outside the repository at the paths listed under Reproduction.

| ID | result | evidence |
|---|---|---|
| B3: all 1,731 generated `C-<from>-><to>.<input>` IDs | See the partition below | Each was constructed with required upstream inputs and a playable downstream wrapper, cleaned/normalized, compiled, guard-checked and queried in real Strudel for four cycles. All 1,731 completed those runtime steps. Runtime success alone was not counted as semantic success. |
| Six `C-{hitpattern,randrhythm,rhythm}->{chop,jux}.in` IDs | FAIL | F1: accepted, no warning, zero downstream drum hits. |
| 91 C-IDs listed below | could not test | The matrix runner has no independent downstream semantic reference for these destinations. Runtime/query completed, but that is not enough for a full pass. Some have narrower follow-up checks, especially Keys. |
| Every other C-ID (1,634) | pass | Exact onset/end fractions and event controls agree with applying an independently specified native downstream operation to the source tap. Excludes the `analyze` view-routing tag; other controls are compared. Context-sensitive source taps do not independently prove source correctness. |
| B3: refused-type subcheck | pass, scoped | 3,160 output/input admission cases, including dynamic combiner pattern ports: 2,061 accepted and 1,099 refused types. Zero mismatches between advertised types, `whyNot`, and **validate then normalize** retention. These are admission assertions, not extra musical C-ID passes. |
| B4.1 | pass, scoped | 1,989 compatible ordered transform/type cases across all 34 transform types: every ordered pair on fixed notes and fixed drum-pattern input where the types permit it. Four-cycle exact events/controls matched native A-then-B references. Note filter's documented direct-source-only fallback was modeled explicitly. No processor PCM comparison or non-default parameter sweep. |
| B4.2 | pass | Seed 18001, LCG `s=(imul(s,1664525)+1013904223)>>>0`; 200 three-transform chains, 100 notes and 100 drum-pattern sounds, covering all 34 transform types. Compile → import → compile: equal four-cycle event multisets, zero skipped lines, zero guard/evaluation errors. |
| B4.3 | pass, scoped | One Code Source into 2, 3 and 8 Fast branches (rates 1..N), all to Output; final event/control multiset equals independently stacked native branches. Other branch types and non-default settings remain. |
| B4.4 | FAIL | F2: three Output-order failures in 18 probes. Fast/Slow cases passed. Stack/Mixer/Cat/Arrange/Duck fan-ins and alternative cut settings remain. |
| B4.5 | pass, scoped | Self-loop refusals/removal on all 70 module types with a pattern/input port; two-node cycles involving every one of the 43 through types and Fast were refused and normalized without hangs. Larger graph/parameter-wire cycle shapes remain. |
| B4.6 | FAIL, known | 82 disconnected-branch fixtures on a sounding Chords → Instrument chain: 81 preserved events, Arpeggiate changed them. Confirms 0015 F4, not a new finding. Muted and more varied sibling cases remain. |
| B4.8 | FAIL | F3: six out-of-scale Chords cases in 60 root/scale/target combinations. Unplug/replug and every degree/extension remain. |
| X1.2 | FAIL | F2: position-only and ID-only changes reverse Output code; identical-graph repeat compilation passed. Key-order changes on every module remain. |
| X2.4 | FAIL, known | Re-ran the 148-case mini probe from 0014 against this baseline: four event mismatches, the same two chord-slowdown and two repeated-modifier cases already reported. No new mini finding claimed. |
| X5.2 | FAIL, known | Plain 16 × 12-note literal grid with `.fast(6)` still passes the guard and queries 1,152 attacks/cycle; the redundant `*1` spelling gets refused. Same 0014 F4. Broader escape/adversarial workloads not attempted in this pass. |

The **91 incomplete direct IDs**, exactly:

- `C-<each of the 25 sound producers>->harmonics.in` (25).
- `C-<each of the 25 sound producers>->duck.kick` and `->duck.lead` (50).
- `C-{melody,take,notetext,randnotes,chords}->notefilter.in` (5).
- `C-{hitpattern,randrhythm,rhythm}->synth.rhythm` (3).
- `C-key->{melody,randnotes,chords}.key` (3).
- `C-{slider,macro,wave,random,numpat}->arrange.order` (5).

Here “25 sound producers” is exactly Part B1's generated sound list, not every module that can resolve to sound through an upstream cable. The JSON records every concrete ID and reason. Key membership tests in B4.8 do not claim complete native-event equivalence for those three B3 references.

**Validation seam correction, observed:** `validateShape`/`cleanGraph` retained all 1,099 well-shaped but wrongly typed wires until `normalize` removed them. That is how these helpers divide their work. The Request's claim that the cleaners themselves refuse bad cable types is too strong. I did **not** establish a file-loading security bypass: the tested combined validation/normalization path did remove every wrong type. Persistent admission tests must exercise the complete actual entry path rather than assert the wrong helper contract.

#### Cross-cutting sections X1–X12: what this pass does and does not establish

**X1.** Ran four-cycle compile/query checks for every B3 pair, native composition references, and repeat/ID/layout probes. X1.2 fails. Did not complete every starter/library/lesson at eight cycles (X1.1), portable Source-map equivalence (X1.3), segment spans (X1.4) or bounded compile stress cases (X1.5). No audio was played or fetched.

**X2.** Ran the 200 seeded import round trips as B4.2 and repeated the known mini matrix (X2.4 still fails). Did not complete corpus-wide X2.1, per-module/default/non-default identity X2.2, the full notation matrix X2.3, unusual chains/text forms X2.5 or hostile-size/depth X2.6. Equal events do not prove identical module reconstruction.

**X3.** GitHub file-mode Sources participated in symbolic event graphs with a valid fixture spec and no download. That does not test file audio, trim pictures, every switch combination, envelope migration, aliases or pasted links. X3.1–X3.5 remain not done; there was no browser or loaded waveform in this pass.

**X4.** D58's sample-safety changes were read, and the current full suite was rerun. I did not independently remeasure real decode/reverse allocation, consent/lifecycle races or takeover in a browser. X4.1–X4.6 remain not done as complete checks. In particular, Node B3 success must not be presented as approval to share Sample Source. Next pass should prioritize the former 0015 F1–F3 browser fixtures against D58.

**X5.** Current `npm test` includes the existing guard sweep (1,935 compiled patches checked), and each B3/chain executable string was guard-checked. X5.2's known density counterexample remains. This is not completion of X5.1's independent hostile corpus, X5.3 escapes, X5.4 portable-code/UI separation, or X5.5 share bombs. The guard was not changed or bypassed for application code.

**X6.** No new store/UI save, undo, export or storage-failure test was run. X6.1–X6.5 remain not done. Existing suite passes are supporting baseline only. This pass's normalizer checks do not establish persistence, dialog consent or exact undo order.

**X7.** No engine audio, Start/Stop, recording, live highlights, device run or playback performance harness. X7.1–X7.5 remain not done. Real Strudel event queries do not measure Web Audio tails, clicks, scheduler deadlines or audible fidelity.

**X8.** Grid/note fixtures and the known mini probe exercised relevant code, but no complete resize/row/keyed UI, random-seed, Take/MIDI or grid-display audit. X8.1–X8.4 remain not done. The old covered-part display issue was not freshly tested in a browser.

**X9.** View modules appeared as downstream destinations in B3; draw-only controls were excluded from musical comparison. No actual view rendering, scope audio, size/phone check or full number-to-knob sweep. X9.1–X9.2 and B4.7 remain not done.

**X10.** No new browser interaction, accessibility, viewport, focus, theme or device check. X10.1–X10.5 remain not done. No claim about Chrome, Safari, Firefox or iOS compatibility follows from the Node tests.

**X11.** Only reran existing pure-core counterexamples to confirm Part D; no new rooms design review, no fake-room UI or network work. X11.1–X11.4 remain not done as full checks. D58 explicitly leaves these room fixes pending.

**X12.** Existing Learn/starter/library/reconcile tests ran in the baseline suite, but I did not drive every example or inspect the AI helper/network in a browser. X12.1–X12.3 remain not done as complete plan checks. No API call or key was used.

#### Part D confirmations — not new findings

| Existing finding | Pass 1 status and evidence |
|---|---|
| 0014 F1/F2 | **Still reproduced**: `[c3/2,e3]` / mirrored slowdown and `[c3 d3]!2!3`, `[c3@2@3 d3]` retain the earlier mismatches; see X2.4. |
| 0014 F3 | Not freshly browser-tested; no closure claim. |
| 0014 F4 | **Still reproduced**; X5.2. |
| 0015 F4 | **Still reproduced**: unconnected own-note Arpeggiate changes E3,C4,E4,G4,C5 to E4,G4,C5; also B4.6. |
| 0015 F5/F6/F7 | No fresh browser rerun; remain pending in D58, not claimed confirmed by this pass. |
| 0017 F1–F7 | Existing pure-core probes still show the aggregate size admission, lost independent step, reorder/diff gap, dependency/ownership undo loss, partial acceptance, stale-ack/pending normalization and UTF-16 byte-count cases. The 400-node example still stores 1,591,518 bytes over the 1,500,000 cap. Only confirmation, no new room findings. |
| 0017 F8/F9 | Design/performance claims, not runtime failures reproduced here; still pending in D58. No new design review. |
| Unchecked real Source/highlights/release/devices | Still unchecked independently in this pass. |

The inherited manager probe also contains an obsolete tiny fake-budget allocation case: D58 changed pre-decode reservation, so that old fake case is **not** evidence of a current allocation failure. Only its consent/hash/Arpeggiate observations were used here. Former 0015 F1–F3 are changed code and require their own new tests, not a reused old conclusion.

#### Reproduction, evidence and method limits

Branch `codex/review-handoff-0018` is an isolated worktree at `66d8b64`; main and the music project were not edited. Locked install and full **`npm test` exited 0**, log `/tmp/patchboard-0018-baseline.log`. `handoff:list`/`handoff:context` were run. Read the plan, relevant roadmap/decisions (D46–D58), handoff instructions, stub/verify approach and relevant module/compiler/importer/validation/guard/graph/chord paths. This is not an exhaustive manual audit of those large files.

Exact commands, run from a checkout with the locked dependencies installed (scratch files are retained locally, not committed):

```sh
PATCHBOARD_REVIEW_ROOT="$PWD" node --import ./scripts/stub-loader.mjs /tmp/patchboard-0018-cables.mjs
PATCHBOARD_REVIEW_ROOT="$PWD" node --import ./scripts/stub-loader.mjs /tmp/patchboard-0018-wiring.mjs
PATCHBOARD_REVIEW_ROOT="$PWD" node --import ./scripts/stub-loader.mjs /tmp/patchboard-0018-order.mjs
PATCHBOARD_REVIEW_ROOT="$PWD" node --import ./scripts/stub-loader.mjs /tmp/patchboard-0018-chains.mjs
PATCHBOARD_REVIEW_ROOT="$PWD" node --import ./scripts/stub-loader.mjs /tmp/patchboard-0018-keys-cycles.mjs
PATCHBOARD_REVIEW_ROOT="$PWD" node --import ./scripts/stub-loader.mjs /tmp/patchboard-0018-key-minimal.mjs
PATCHBOARD_REVIEW_ROOT="$PWD" node --import ./scripts/stub-loader.mjs /tmp/patchboard-0018-id-order.mjs
```

These share `/tmp/patchboard-0018-fixture.mjs`. Results: `/tmp/patchboard-0018-{cables,wiring,order,chains,keys-cycles}-results.json`, with matching logs. SHA-256 prefixes of the final JSON: cables `44e1fa812fdbde2c`, wiring `7630e74db898af60`, order `9bf09e277c9c94bd`, chains `a33d48cecf7c1d87`, keys-cycles `0a4fa45f3ef20bc2`. The JSON preserves all case IDs and exceptions; these artifacts are review scratch, not a new project dependency. Commands assume this local machine retains them; the minimal failing inputs above remain sufficient to recreate the defects if `/tmp` is cleared.

B3 enumerates typed producers and declared accepting inputs from `MODULES`, excluding through producers and expanding required-input fixtures. Notes use explicit names/degrees; sounds use a fixed sine phrase or named sample events; triggers use `x ~ x x`; Source uses a syntactically valid `github:review/fixture@main/test.wav` **without fetching it**. Downstream native references are independently specified calls; source taps still come from the compiler, so this establishes composition relative to that source output, not an independent audio oracle for each source. Cases without such a reference remain incomplete. The initial reference harness incorrectly used raw JavaScript strings where Strudel's transpiler supplies mini-patterns; those apparent mismatches were corrected with the actual `mini` parser and all affected runs repeated before assigning final results. No such harness mismatch is reported as a product defect.

Event equality compares exact onset/end fractions and serialized musical controls, ignoring only the `analyze` view-routing tag. General comparisons sort event multisets; fan-in probes additionally compare **ordered** event arrays. Neither establishes processor PCM equivalence, sample availability, loudness safety or callback timing. An empty result matching native Strudel is not automatically a pass: F1 needed a separate “usable trigger or explicit refusal” contract check.

#### Next pass and unfinished IDs

Keep this as **Pass 1**, not a completed master audit. Next: reproduce/fix F1–F3; finish the 91 B3 semantic references, remaining B4.4/B4.6/B4.8 variants and B4.7, then proceed through X1–X6 in plan order, prioritizing D58's real-browser memory controls. After that, begin Part A in category order and the remaining Part C. All unlisted plan IDs are **not done**, not implicitly passed. All module parameter/UI/save/undo sheets remain outstanding. No new features, source fixes, account/Cloudflare work, external audio downloads or deployment were performed.

Source: written by Codex on 2026-12-01.

### Pass 2 — 2026-12-01 — committed baseline `afa36f2` (D58/D59)

Verdict: **two new P1 regressions: output routing after reset, and queued decoded-memory admission. Fix these before treating the sample/Stop work as ready.** This pass preserves Pass 1 as a historical result at `66d8b64`; its open-finding statements are not claims about `afa36f2`. The present branch carries both passes because main had not ingested Pass 1 when this work started. No production source was edited.

#### Counts for this pass, not added across revisions

| Part | pass | FAIL | could not test completely | Notes |
|---|---:|---:|---:|---|
| A | 0 | 0 | 0 | All module sheets/parameter sweeps still outstanding. |
| B | 1,721 | 7 | 5 | Direct B3 matrix: 1,721 pass / 6 FAIL / 4 incomplete. B4.8 fails; B4.6's full disconnected/muted matrix remains incomplete, although the old Arpeggiate control passes. Other B4 rows were not rerun in full. |
| C | 3 | 3 | 5 | Ledger below; scoped passes are not audio or device certification. |

Five priorities now: **new F4 output routing, new F5 allocation reservation**, and still-reproduced Pass 1 F1 trigger silence, F2 position/ID order, F3 out-of-scale chords. Those last three are not new findings. B3's previously incomplete reference set was reduced from 91 to four.

#### New findings (continuing the finding IDs)

4. **[P1] Resetting effects replaces the speaker output node and strands the limiter, gate, meter and recorder on the old one. [observed signal/identity/recording; inferred limiter-bypass consequence]**
   - IDs: **X7.2 FAIL**; X4.5/X7.3's tail comparison cannot be certified with this recorder.
   - Independent browser fixture `/tmp/patchboard-0018-pass2-browser-fixtures/review-routing.{html,js}` uses actual `createEngine`, actual Strudel audio and the actual recorder. Start `setcpm(120/4)` plus `$: note("c3*4").s("sine").gain(.05).release(.2)`. Observe the live controller's `output.destinationGain` through an analyser, and record through the public engine API. No sample download or microphone is involved.
   - Chromium at 48 kHz: output gain identity changed; the live bus has **peak 0.0149999997**, while Patchboard's meter reads **0** and its **45,824-frame recording has peak 0**. A muted analyser-monitor path forces processing but contributes no sound. This is a positive-control mismatch, not evidence that the generated sine is silent.
   - **Inferred cause:** `src/engine.js:85–86` calls the controller's broad `reset()`. Start calls `routeSafeOutput()` before that reset (`:240–245`); the cached safe-output object retains the old `dg`, and `routeSafeOutput` can return early solely because the preference is unchanged (`:94–103`). The installed `superdough/superdoughoutput.mjs:141–153,188–197` shows that reset also recreates `destinationGain` and connects it directly to `audioContext.destination`. The new live bus consequently misses Patchboard's old limiter/gate/tap route. No dangerous loudness test was run to demonstrate this consequence acoustically.
   - A separate replay of the old delay/reverb Stop fixture returned **49,152 frames with playing/stopped/restarted peaks all zero**. Its playing positive control failed, so it **does not close 0015 F6**. An earlier attempt produced zero frames and was also discarded. Testing only “zero after Stop” would falsely pass the regression.
   - Recommendation: preserve the output path while clearing only effect buses, or explicitly rebind/reconnect the entire current output route after any reset, including its direct-to-destination connection and recording ownership. Check every Start/Stop/restart, not just a preference change. Regressions need a nonzero playing control, meter/recording agreement, verified limiter/gate routing and then the silent-restart tail assertion. Keep this small; no second audio engine or new processor layer is required.

5. **[P1] Two queued decodes can exceed the resident budget despite `maxDecoding:1`. [observed in Node ownership probe and real browser AudioBuffers]**
   - ID: **X4.3 FAIL**. Input: two distinct, conventional **60-second stereo PCM8/8 kHz WAVs**, each **960,044 encoded bytes**. At the actual 48 kHz decoder rate, each makes **23,040,000 decoded bytes**, under the per-file duration/decoded-byte caps.
   - Start A; hold its decoder at a controlled promise; start B and allow its fetch/preflight to complete; release A. This is a bounded simulation of overlapping asynchronous work, not parallel audio decoding. The real browser uses `OfflineAudioContext.decodeAudioData` and otherwise the production `createSourceManager` defaults.
   - At B's decode entry: A's **23,040,000-byte AudioBuffer already exists**, but manager resident stats still report **0**. After B decodes, both buffers are owned until unregister: **46,080,000 bytes**, exceeding the **41,943,040-byte** resident cap. Final eviction reports 23,040,000, and `maxDecoding` remains 1. The measurement sums actual buffer lengths/channels/float size; it is not a total-browser-heap measurement. The observation map removes a buffer when the manager unregisters it.
   - **Inferred cause:** `src/samplesource.js:220` calls `evict` before waiting on `decodeChain`; no reservation is recorded. The queue serializes decoder calls (`:222–227`) but not the complete ownership transition: the name/registration/ready phase comes later (`:230–242`). `resident()` only counts ready entries. Simply rechecking inside the decoder callback is insufficient if a previous decoded buffer is still in the uncounted registration phase; the trace demonstrates precisely that state.
   - Recommendation: reserve the incoming estimate atomically before allocation and count in-flight decoded ownership through registration/failure/cancellation, or serialize the complete allocation/admission transition. Release the reservation exactly once on every exit and reconcile actual metadata before converting it to ready ownership. Reverse-copy admission must use that same total. Add the two-file gated fixture; sequential one-file tests and final stats cannot prove the peak bound.
   - Reproduction: `node --import ./scripts/stub-loader.mjs /tmp/patchboard-0018-pass2-reservation.mjs` prints `peak:46080000,cap:41943040,final:23040000`; the browser's “Check queued decoder reservations” button independently returns the same sizes with real decoded audio. All file bytes were generated locally.

#### Result ledger

| ID | result | evidence |
|---|---|---|
| B3, all 1,731 concrete C-IDs | Partition below | Fresh run against `afa36f2`, not copied Pass 1 counts. All 1,731 compile/guard/query steps completed. |
| Same six `C-{hitpattern,randrhythm,rhythm}->{chop,jux}.in` | FAIL, existing F1 | Accepted trigger chains remain silently empty; no new duplicate finding. |
| `C-{slider,macro,wave,random}->arrange.order` | could not test completely | Arrange explicitly warns that these number sources are not used and falls back to its section lengths. The broad number jack admits them, but there is no meaningful expected source-driven order to certify. Decide the connection contract; do not count a successful fallback evaluation as proof the source drove Arrange. |
| All other 1,721 C-IDs | pass, scoped | Exact four-cycle event/control references now include Harmonics (25), Duck's two sides (50), Note filter (5), synth rhythm (3), Key receivers (3), Number Pattern → Arrange (1), in addition to the earlier set. |
| B4.6 | could not test completely | Old disconnected-Arpeggiate control now preserves **E3,C4,E4,G4,C5**. Full 82-type/muted variants not rerun at this baseline. |
| B4.8 | FAIL, existing F3 | Repeated the 60 root/scale/receiver cases: six Chords pentatonic/blues membership failures remain. |
| X1.2 | FAIL, existing F2 | Identical-graph compile repeats; ID-only rename still reverses Output code. No claim that D59's room ordering fix repairs this distinct compiler ordering. |
| X2.4 | pass, scoped | All **148** earlier mini cases now match, **zero changed**, **zero evaluation errors**; 136 became grids. The previously failing modified-chord/repeated-modifier forms retain exact events via conservative fallback. |
| X4.1 | pass, scoped | Six independent manager/cleaner controls: arriving branch does not fetch; ready own-added file not fetched twice; branch approval not persisted; pinned approval reloads; decline forgets it; forged `allowed/origin/ready` fields stripped. Fixture fetch/decoder/registry are stand-ins. Not a full browser entry-point audit. |
| X4.2 | could not test completely | **24 header cases passed**: PCM8/16/24/32 mono/stereo, float32 mono/stereo, extensible PCM, 3/192 kHz bounds, bad rates/channels/float size, 61 s, >5 MiB, duplicate fmt/data, data before fmt, overlong JUNK and the streamed-data-size exception. Did not browser-decode every accepted format or exhaust all corrupt-container combinations. |
| X4.3 | FAIL | Real 44.1/48/96/192 kHz controls and reverse-accounting control below pass; F5 demonstrates the remaining allocation race. All budget/lifetime cases are not thereby covered. |
| X4.4 | pass, scoped | Actual browser: old ambiguous WAV rejected **before decode**, no buffer allocated; actual negative-speed player's reversed copies now count and cause eviction within the reported cache cap. Does not certify all live/temporary audio memory. |
| X4.5 | could not test completely | Back during pending Add now leaves callback count **0**; Stop during deferred Start leaves `playing:false` after resolution. Delay/reverb tail result cannot be accepted because F4 invalidates the recorder's playing control. Close/field-change variants remain. |
| X5.2 | could not test completely | Known bracket-grid form with `.fast(6)` now refused at 1,152 versus 1,024; 960 case passes. D59 deliberately excludes flat literals; wider combinations were not completed. Do not describe this as a total event bound. |
| X7.2 | FAIL | F4: nonzero speaker bus, zero meter and recording. Other mute/solo/group/Take variants remain. |
| X7.3 | could not test completely | Stop-tail audio comparison lacks a valid recording positive control due to F4. No 40-voice or orbit-limit run. |
| X8.1 | could not test completely | Fresh actual `createBoard.sync()` fixture confirms old 0014 F3 fixed: `[c3@2 e3 g3]` lights C/E/G correctly; only the covered second subpart is tied. Not the entire steps/rows/scale/resize matrix. |

**Browser sample controls, observed:**

- The original ambiguous WAV is 1,440,236 encoded bytes. It now returns `error: more than one format chunk`, decoder calls **0**, resident bytes **0**. This closes the original two-format/data allocation path tested in 0015 F1.
- A conventional 40-second stereo fixture decodes to **14,112,000 / 15,360,000 / 30,720,000 bytes** at 44.1/48/96 kHz respectively. At 192 kHz it is refused **before the decoder is called**, as its estimate would exceed the per-file limit. These are actual browser contexts, not physical devices running at those rates.
- Four 30-second mono files at the actual 48 kHz rate use **23,040,000 original bytes**. Four actual reverse allocations create **23,040,000 cumulative bytes**; this is **not** an additional simultaneous total to add to current stats. Reported resident ownership moves 23.04 → 28.8 → 34.56 → 40.32 → 34.56 MB, evicting one source on the fourth reversal. The maximum observed cache counter, **40,320,000**, stays below 41,943,040. This closes the original uncounted-reverse-cache case, not F5 or all active-voice lifetime cases.

D58 wording needs one precision correction: the scanner intentionally **accepts an overstated final `data` size** as streamed WAV and counts bytes actually present; it rejects the overlong JUNK case. Thus “refuses a chunk running past the end” is not universal. No allocation bypass was established for that streamed-size exception in this pass. Record this exception explicitly rather than labeling the container parser completely strict.

#### Evidence and changed-oracle limits

- Branch `codex/review-handoff-0018-pass2`, isolated worktree `/tmp/patchboard-review-0018-pass2`, based on committed `afa36f2`. Locked install, `handoff:context` and full **`npm test` exited 0**; log `/tmp/patchboard-0018-pass2-baseline.log`. Existing suite success does not catch F4/F5.
- Node commands use the repository's stub loader. New scratch: `/tmp/patchboard-0018-pass2-{cables,reservation,container}.mjs`; JSON results use the corresponding `-results.json` names where applicable. Retargeted confirmation scripts: `/tmp/patchboard-0018-pass2-confirm-0014-probe.mjs`, `...-0015-current-probes.mjs`; logs `...-mini.log`, `...-arp.log`. The Key and ID probes were run with `PATCHBOARD_REVIEW_ROOT="$PWD"` against this checkout; copies of the fresh key results are `...-pass2-keys-results.json`.
- The extended B3 oracle specifies native .partials/user-wave composition, Duck lead/trigger controls, rhythm struct, fixed Key progressions and Number Pattern's section lengths. For Chords → own-note Arpeggiate, D59 deliberately voices that branch with the legacy dictionary. Its reference now states that branch's known triads explicitly; a source-tap reference using the full voicing would be wrong. No reference correction was reported as a product regression.
- Browser scratch HTML/JS and the bare `@strudel/web` export wrapper are retained in `/tmp/patchboard-0018-pass2-browser-fixtures/`. Serve copies from a disposable Vite checkout and use its buttons; all WAV bytes are generated by the fixture and all external catalog/audio requests are stubbed. The queue test uses a controlled promise to hold A's decoder, not a timing-sensitive sleep as its correctness assertion. Its 20 ms pause merely allows B to reach the queue before A is released.
- `/tmp/patchboard-0018-pass2-browser-observations.json` is an explicitly **transcribed summary of observed browser output**, not a heap dump or an independently captured PCM file. The routing fixture records actual engine PCM in memory and measures actual live-bus samples with an analyser. Its exact minimal code and numbers are stated in F4 so it can be recreated without scratch files.
- A retargeted Keys/cycles run overwrote the temporary timed JSON at the old Pass 1 scratch path before the new copy was saved; the old Pass 1 hash for that file is historical and will no longer match it. Pass 1's committed results were not rewritten. Use the named Pass 2 artifact for this run; `/tmp` artifacts are not a durable test suite.

#### X1–X12 continuation and remaining work

**X1:** added the current ID-order counterexample; complete starter/library/portable-code/segment/stress work still not done. **X2:** known mini regressions now pass their 148-case control; full corpus, per-module and hostile-form work remains. **X3:** no new complete switch/trim/envelope/picture test; symbolic Sources in B3 still do not download audio.

**X4:** this pass independently tests the listed header/consent controls, actual decoder rates, reverse allocation and the queued race. It does not certify all loading/eviction/cancellation/active-voice memory or every UI consent entry. **X5:** the original bracket-density case is fixed; flat-literal exclusion is explicit in D59, and the wider guard/share-bomb corpus remains. **X6:** no new full save/export/storage/undo pass.

**X7:** the real positive control uncovered a live-routing/recording regression; do not claim the Stop tail is fixed from zero recordings. Phones, deadline/underrun performance, 40 voices and long sessions remain untested. **X8:** the specific covered-part UI case is fixed; the full grid/MIDI matrix remains. **X9:** B3 checks symbolic composition for views/numbers; no full rendered view or driven-knob sweep.

**X10:** browser work was limited to disposable desktop Chromium fixtures. No Safari/Firefox/iOS, keyboard/focus audit, responsive layout sweep or full main-board integration. **X11:** no further rooms review or network work; D59's rooms changes are not certified here. **X12:** no new Learn/library/AI UI audit beyond the baseline suite.

Next: address/review F4 and F5, then finish B4.7 and the four Arrange-number contracts; continue X1–X6 and Part A in the requested order. Pass 1 F1–F3 remain at this baseline. No need for additional songs/models/data for this review. No src changes, network audio downloads, deployment, account/Cloudflare work or changes to the main/music checkouts.

Source: written by Codex on 2026-12-01.

### Pass 3 — 2026-12-01 — committed baseline `a99dbe7` (D60/D61)

Verdict: **one new number-wiring fault (F6), with the earlier three Pass 1 repairs passing their specific controls.** This pass completes the basic symbolic number-to-knob sweep, resolves the four Arrange cases as explicitly unsupported, and begins the example/corpus replay. It does not certify browser controls, sample memory or audio routing. D63-related work was uncommitted in main when this worktree was created and was deliberately not copied or tested.

#### Counts for this pass

These are plan IDs, not the number of assertions, and are not summed across revisions.

| Part | pass | FAIL | could not test completely | n/a |
|---|---:|---:|---:|---:|
| A | 0 | 0 | 0 | 0 |
| B | 1,722 | 1 | 3 | 4 |
| C | 1 | 2 | 1 | 0 |

B3 has **1,725** current advertised direct IDs, reduced by D61's removal of six invalid trigger pairs: **1,721 pass, four n/a**. Other B rows counted here: B4.5 passes; B4.7 fails; B4.4/B4.6/B4.8 retain incomplete variants despite their repaired controls passing. C: X1.1 passes; X2.1 fails **strict** event equality with the precision qualification below; X9.2 fails the Random range contract; X1.2 has passing targeted controls but an incomplete broader sweep. All Part A sheets/parameter sweeps remain outstanding.

The main new priority is F6. Pass 2 F4/F5 still need verification against a committed fix; those are not new findings here. No five new defects are claimed. This pass's strict gain-rewrite discrepancy is reported separately from wrong-sounding music.

#### New finding

6. **[P1: incorrect sound controls; audible consequence inferred] Whole-number Random escapes the knob's promised range after rounding. [observed]**
   - IDs: **B4.7 FAIL, X9.2 FAIL**. The sweep covered **49 wirable knobs**, all five number-source kinds, 17 fixed variants per knob: **833 cases, 800 pass, 33 fail**. All failures are Whole Random on eleven fractional-bound parameters, across step/cycle/glide modes.
   - Small input: Code Source `note("c3 e3 g3 c4").s("sine")` → Delay → Output, with a Random into `p:feedback`, `min=0`, `max=0.95`, `whole="whole"`. The compiler writes `.delayfeedback(rand.range(0, 0.95).segment(4).round())`, with **no warning**. Real Strudel events include **`delayfeedback:1`** at cycle 2, although the knob's maximum is **0.95**. The numeric signal also produces 0 on other events.
   - Additional concrete failures include Delay time **0** below **0.01**, and Pulse width **0 or 1** outside **0.05–0.95**. The failed parameters are `fast.n`, `slow.n`, `delay.time`, `delay.feedback`, `pulsewidth.width`, `pulsewidth.rate`, `fm.harm`, `fm.harm2`, `tremolo.rate`, `phaser.rate`, `duck.attack`. The 33 failures are one shared defect, not 33 independent bugs.
   - **Inferred location:** `src/compile.js:183–199`, `randomTokens`. It intersects the configured and target ranges, emits `.range(lo,hi)`, then appends `.round()` after that constraint. Rounding can escape either fractional endpoint. This contradicts the Random module's “never outside” description and the code's own bounded-range promise.
   - Unity feedback can change the intended decaying-delay behavior; zero rate/harmonic values can likewise change sound. This pass measured emitted controls, not processor PCM or dangerous high-volume feedback. No claim about the exact audible severity of each connection is made.
   - Recommendation: choose Whole values from the **integer subset of the final configured/target intersection**, rather than rounding an arbitrary bounded float afterward. Where that subset is empty (Pulse width 0.05–0.95, or a deliberately narrow fractional source range), clearly refuse Whole for that connection or give an explicit bounded fallback. Clamping the rounded result to 0.95 silently breaks the Whole contract instead. Keep the change in the existing per-target number compiler; no new dependency or general signal framework is needed.
   - Regression: all eleven fractional-bound parameters in step/cycle/glide, including configured subranges containing zero, one or no valid integers; assert final event controls as well as signal bounds. Preserve ordinary Random's range and the existing Slider/Macro behaviors.

#### Result ledger and coverage detail

| ID | result | evidence |
|---|---|---|
| B3: 1,721 current usable C-IDs | pass, scoped | Fresh four-cycle compile/guard/native-composition run at `a99dbe7`, with the extended Pass 2 references. Zero runtime/reference failures. Source taps remain compiler-derived; this is composition evidence, not an independent source/audio oracle. |
| `C-{slider,macro,wave,random}->arrange.order` | n/a | Current Arrange explicitly ignores these sources and emits a warning requiring Number Pattern. Changing each source from 1 to 2 changes neither compiled code nor events; unplugged code is identical. They are intentionally unsupported order drivers despite the broad number jack, not successful musical connections. This classification resolves the test expectation, not the product's deferred jack-design choice. |
| `C-numpat->arrange.order` | pass | `1@2 2@2` versus `2@2 1@2` changes the section sequence; unlike the four cases above it changes events and differs from unplugged fallback. |
| B4.4 | could not test completely | **All 18** Fast/Slow/Output fan-in controls now preserve forward/reverse cable order at 2/3/8 inputs. Other combiner/Duck fan-ins and audio cut-group comparisons remain. This confirms the earlier Output-order repair in the tested cases. |
| B4.5 | pass, scoped | 70 self-loop and 43 two-node-through cycle cases still refuse/remove the loop without hanging. Parameter-wire and larger adversarial shapes remain. |
| B4.6 | could not test completely | **All 82** disconnected-branch controls now preserve the audible branch's events. Muted/parallel branch variants and shared DSP effects were not exhausted. |
| B4.7 | FAIL | F6. All 833 cases queried the emitted number argument against its mapping/range contract; the 800 passing cases also queried the final four-cycle pattern. The 33 failing bounds stop that case before its final-pattern query. All **833 unplug checks** restored identical baseline code, and all **196 wrong-type cases** were refused at the jack and removed through validate/normalize. |
| B4.8 | could not test completely | The 60 root/scale/receiver controls no longer emit an out-of-scale pitch. Unsupported chord steps may be rests **with a message**, accepted as a refusal control rather than as successful chord synthesis. Every degree/extension, unplug/replug and no-Key variants remain. |
| X1.1 | pass, scoped | **34 LESSONS graphs plus five library boards**, loaded through validate/normalize, compiled and queried for eight cycles in real Strudel with the evaluated tempo: all 39 nonempty, no compile/guard/query errors. This is event playback, not downloaded samples or actual speakers. |
| X1.2 | could not test completely | Identical-graph, position and ID controls now keep Output code unchanged. Parameter-key permutations and every module/Source-name case remain. |
| X2.1 | FAIL under strict event fields; incomplete originals | The 39 normalized example boards round-trip with equal musical events/tempo after enharmonic pitch normalization. Of eight `tools/*.strudel` originals: bell, Corporeal, dash-train pass strict comparisons; Made to Stray changes gain/velocity representation with the tiny numerical error below; four originals are refused by the unchanged guard, so were not executed. `scripts/corpus/` is absent at this revision. |
| X9.2 | FAIL | F6 violates the number range contract. No UI/persistence/driven-knob display pass is claimed. |

**Number-sweep rule.** Slider values were tested at target low/middle/high; Macro sweep and multiply at 0/0.5/1, including the documented logarithmic curve; Wave inside its configured endpoints; Random step/cycle/glide in Any and Whole with deliberately over-wide configured bounds; Number Pattern at the target midpoint. Source expressions were extracted from the guarded compiler output and sampled 64 times/cycle over four cycles. Expected values/bounds came from the independent source/target contract, not from treating that output as its own reference. Literal formatting comparisons allow 0.00051 for the compiler's three-decimal number spelling. Live slider movement, all wave shapes and every source parameter are not completed A2/A8 checks.

**Admission control.** The fresh 3,160-case type sweep has zero jack/validate-normalize mismatches. The six former `trigger -> Chop/Jux` C-IDs are now negative-admission cases rather than passing sound transformations. This pass does not treat silently deleting an unsupported connection as identical playback of the old invalid board.

**Chord refusal qualification.** D61 fixes the out-of-scale emission by refusing unsupported step shapes. Do not describe silent pentatonic/blues chord steps as a recovered chord. The broad statement “pentatonic and blues keys have no ordinary triads” is too strong: the C-minor-pentatonic pitch set in `SCALES` contains C/Eb/G. The implemented skip-two-degree-to-named-chord algorithm may not represent a requested shape; that limitation is what the warning/documentation should describe. No additional voicing feature is proposed here.

#### Precision note: exact fields versus near-equal amplitude

Made to Stray still has **132 events over eight cycles** before and after import. Onsets, ends, pitches and all controls except gain/velocity match. The importer intentionally combines compatible lanes and rewrites their gains as one gain times velocities. The largest measured default-linear effective-gain error is **0.000016**; e.g. gain 0.29 becomes `0.36 * 0.8056 = 0.290016`, and 0.24 becomes `0.36 * 0.6667 = 0.240012`.

- **Observed:** strict event-object equality fails. An explicitly separate comparison of `gain * velocity` passes a **0.00002** absolute tolerance; it was not silently substituted for the strict result.
- **Inferred source:** `src/importer.js:1334–1336` rounds the lane gain ratio to four decimals. The installed `superdough/superdough.mjs:606–611` multiplies gain and velocity after their gain curves; the default curve is identity (`:65`). Non-default gain curves or future velocity behavior are not covered by this equivalence.
- Existing `scripts/verify.mjs:1654–1661` compares combined gain to three decimals. That supports its rounded amplitude claim, not exact raw control equality. Preserve the strict and musical/tolerance reports separately. No audible degradation is claimed, and I do **not** recommend sacrificing the useful folding optimization or adding modules just to erase an imperceptibility assumption. State the tolerance rather than call this bit-exact.

The four original song refusals were **coastline** (`samples`), **feel-good** (`sound` as a top-level function), **oleander** (`setcps`) and **riding-46** (variable declaration). These are observations of the unchanged admission boundary, not requests to expand it. No original was evaluated around the guard or allowed to download a pack. The corresponding import/original reference work therefore remains incomplete.

#### Method, artifacts and limits

- Isolated branch `codex/review-handoff-0018-pass3`, baseline `a99dbe7`; locked install and full **`npm test` exited 0** (`/tmp/patchboard-0018-pass3-baseline.log`). Ran handoff context/list. Read D60/D61 and the changed module/compiler/chord contracts alongside the standing plan/instructions. No src/scripts/plan/main/music files edited.
- Run from this checkout: `node --import ./scripts/stub-loader.mjs /tmp/patchboard-0018-pass3-numbers.mjs`. Supporting scripts with the same prefix: `random-minimal.mjs`, `arrange.mjs`, `cables.mjs`, `wiring.mjs`, `keys-cycles.mjs`, `id-order.mjs`, `examples.mjs`, `songs.mjs`; shared helper `fixture.mjs`. Their named `-results.json` files and `.log` files stay under `/tmp`, outside the commit. Numbers has a case-by-case checkpoint. All probes run at one fixed committed revision.
- The example runner initially used old serialized graphs directly and compared flat/sharp spellings as different strings. It was corrected to use the app's actual validate/normalize admission and normalize enharmonic spellings, then rerun before reporting product findings. Those preliminary mismatches are not bugs. Each evaluation resets the reference tempo, and event queries use its actual CPS; round-trip tempo is compared too.
- X2.1's strict/tolerant Made-to-Stray difference was retained, not hidden by that correction. Controls other than the explicitly analyzed gain/velocity pair are still compared. No processor PCM, loudness, sample availability or actual keyboard UI is inferred from these Node queries.

#### X1–X12 continuation / not done

**X1:** 39 admitted examples passed eight-cycle compilation; broad determinism, Source portable/run equivalence, source spans and stress remain. **X2:** examples and eight guarded original attempts are recorded above; blocked originals, full mini/adversarial corpus and per-module/non-default import still remain. **X3:** no new full Source switch/trim/envelope/picture work.

**X4:** no new browser memory or lifecycle test; do not infer closure of Pass 2 F4/F5 from this pass. `src/engine.js` and `src/samplesource.js` have no committed change between `afa36f2` and this baseline. Uncommitted main fixes were left alone. **X5:** every executable probe string was checked; no broad new escape/share-bomb audit or guard extension. **X6:** unplug code equality is not save/undo/export/storage certification; those checks remain.

**X7:** no audio engine, performance gate, long session, phone, recording or live feedback verification this pass. **X8:** only the scoped key/refusal and example data controls; no full grid/MIDI interaction pass. **X9:** the number data path was tested, with F6; rendering/live values/persistence and view diagrams remain. **X10:** no browser/accessibility/layout/device pass. **X11:** no rooms work or new design review. **X12:** example event checks do not establish every lesson's UI text, library dialog or AI helper behavior.

Next: repair/verify F6; verify Pass 2's audio/memory fixes once committed; complete the unfinished fan-in/mute/key and compile/import/save checks, then move through Part A as planned. All unlisted IDs remain **not done**. This is another bounded partial pass, not completion of the master audit.

Source: written by Codex on 2026-12-01.

## Disposition
<!-- sender: after reading the Response, one line per numbered finding: accepted | rejected | deferred, with the reason and where it went (ROADMAP section, DECISIONS entry, or a task) -->

Ingested 2026-12-01, Pass 1 only (D60). The audit is partial by design: this Disposition covers Pass 1; the unfinished IDs stay open for the next pass and the handoff stays `ingested`, not `closed`. I reproduced all three new findings with a node script before accepting them (F1: the emitted code is exactly `.struct("x ~ x x".chop(8))` and `.jux(rev)` with `issues: 0`; F2: y=100 gives bd,sd and y=-100 gives sd,bd; F3: C minor pentatonic with a tonic chord emits `chord("<C>")`).
- F1: accepted - confirmed (reproduced). A rhythm (trigger) must not be accepted into Chop or Jux where the downstream Source loses every hit: narrow admission (and the same rule when a board is loaded), or warn in `issues`; decide the allowed set after trying `striate` and Jux options. Files: `src/modules.js` (the `trigger` input types of chop and jux), `src/validate.js` or `src/graph.js` (the loaded-board rule), tests with exact events for the three rhythm producers and both destinations. Needs no guard change.
- F2: accepted - confirmed (reproduced). Output inputs follow cable order, as Fast, Slow and the other multi inputs do, not y, x and id (`src/compile.js` near the Output case). Consequence the owner should know: boards saved with sources stacked into Output may play their stack in a different order; only audible with a cut group, because the same events play. Test: position-only and id-only changes leave the code unchanged. Distinct from 0017 F3.
- F3: accepted - confirmed (reproduced). A keyed Chord Sequencer on a five-note or blues scale must not silently write a major triad: write notes from the scale or refuse with a message. Files: `src/chords.js` (`triadOf`), `src/compile.js` (the Chords case). Not removing the scales from Melody and Random Notes. Test: the six failing root/scale combinations plus degrees and extensions.
- Part D confirmations: Codex ran at `66d8b64`, BEFORE the fixes of D59 (`afa36f2`). 0014 F1, F2, F4, 0015 F4 and 0017 F1 to F7 were reported still reproduced at that baseline and are fixed since; Codex is asked to rerun them at `afa36f2`. 0014 F3 and 0015 F5 to F7 were not retested.
- Validation seam correction: accepted. `validateShape` and `cleanGraph` keep a wrongly typed cable and `normalize` removes it; my Request said the cleaners refuse it. The admission test in `scripts/verify.mjs` should use the full path (clean, normalize, validate). No bypass was found.
- Next pass requested: the 91 incomplete B3 IDs, B4.4, B4.6, B4.7, B4.8 variants, then X1 to X6 in order, with the real-browser Sample Source memory checks first, then Part A.

Update 2026-12-01 (D61): F1, F2 and F3 fixed, with tests in `scripts/verify.mjs`. F1: Chop and Jux accept notes and sounds, not a rhythm (`src/modules.js`); a loaded board that carries such a cable loses it in `normalize`, as any wrongly typed cable does. F2: Output writes its inputs in cable order (`src/compile.js`); moving a module or changing its id changes nothing. F3: `chordFits` and `chordSymbol` (`src/chords.js`): a chord whose notes would leave the key's scale is not written; the step is a rest and `issues` says why ("Chords need a seven-note scale"); across every scale, three roots, every degree and 7th/9th, every chord written stays in the scale. Not tested: Codex's exact 60-combination run (mine is a property test over all scales and degrees, not a copy of theirs), a browser look at the chord picker for an unavailable degree (it shows a dash with the degree number), and the audible result. Left for the next pass: the plan text correction about the cleaners.

Ingested 2026-12-01, Pass 2 (D63). Pass 2 ran at `afa36f2`, which is BEFORE the fixes of D61 (`a99dbe7`): its "still reproduced" Pass 1 F1, F2 and F3 are fixed since and need a rerun at the current commit, not a new fix. F4 is a regression I introduced with the 0015 F6 fix (D59); I confirmed it by measurement.
- F4: accepted - confirmed, and it was my regression: `resetEffects` called the controller's `reset()`, which also rebuilds the speaker output, so the limiter, gate, meter and recorder listened to a dead node. My earlier browser reading of peak 0 while playing (which I wrongly put down to a suspended audio context) was this same fault. Fixed in `src/engine.js`: only the effect buses are disconnected and cleared; the output path is untouched. Measured in the browser with the engine's own meter after the fix: playing 0.106, after Stop 0, silent restart with delay and reverb 0, playing again 0.076. That is a nonzero positive control with meter reading, and the tails are gone, so I now count 0015 F6 as fixed by meter; Codex's recorder-based capture (with a playing control) must still confirm it. No automated test: it needs a real audio context; the fixture belongs in the browser checks of the plan (X7.2, X7.3).
- F5: accepted - confirmed (my test fails at the old code with peak 76,800 under a 50,000 cap, passes now). `src/samplesource.js`: making room, decoding, naming, counting and registering are one step of the queue (`admit`), so the next file's room is judged only after the previous one is ready and counted; the earlier eviction happens inside that step. Consequence: two big files load one after the other, never overlapping. Not tested in a real browser with Codex's two 60 s fixtures.
- B3 Arrange number sources (4 IDs): deferred - needs the owner or a contract decision: Arrange warns that slider, macro, wave and random are not used and falls back to its section lengths, while the jack admits them. Either narrow the jack to Number Pattern or make them drive the order; low priority.
- D58 precision correction: accepted. The scanner accepts an overstated final `data` size as a streamed WAV and counts the bytes actually present; it refuses overlong JUNK and other chunks that run past the end. The decision text and the plan wording will say so.
- X1.2, X4.5, X5.2, B4.8: statuses at this baseline are stale or partial as described above; rerun at `a99dbe7` or later.
- Confirmed by Codex as fixed at `afa36f2`: 0014 F1, F2, F3 (display), F4 (bracket grids), 0015 F1 to F3 (ambiguous WAV, decoder rate, reverse accounting), F4, F5, F7. Two checks are partial: F6 (see F4 above) and flat literal patterns (excluded on purpose, D59).

Update 2026-12-01 (D74), Pass 3 ingested.
- F6 (Pass 3): accepted - confirmed (the generated code and events reproduced it: delay feedback 1 on a dial that stops at 0.95). Whole numbers now come from the whole numbers inside the dial: the range is stretched from (first whole number - 0.5) to (last whole number + 0.5) and then rounded, so none lands outside and each gets an equal share; where no whole number fits (pulse width 0.05 to 0.95) nothing is rounded and an issue says why. `src/compile.js` (`randomTokens`). Tests: "Random whole (0018 F6)" x3 (events checked, not only the code) and the updated transpose test. Consequence the owner should know: a Whole Random on a dial like delay feedback (0 to 0.95) can only give 0.
- Arrange: the four Random-like sources on the order jack are confirmed unsupported by design (resolved in Pass 3).
- Still open for the next pass: the real-browser Sample Source memory checks, the Stop recorder control with a positive control, B4.4 other fan-ins, X-series.
