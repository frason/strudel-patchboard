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

