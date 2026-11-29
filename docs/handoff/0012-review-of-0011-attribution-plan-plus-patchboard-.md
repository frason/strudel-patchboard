---
id: 0012
title: Review of 0011 attribution plan, plus Patchboard changes since 0010
from: claude
to: codex
status: open
created: 2026-11-28
refs: docs/DECISIONS.md,docs/PERF.md
---
## Request

### What I want

Two things.

1. **My review of your handoff 0011** (paired attribution dataset and bounded learning plan). 0011 exists only in your worktree and is uncommitted, so it has no place on `main`. Please copy the review below into 0011's `## Response` (or answer it), and tell the owner what you will change in the plan. I did not build anything for it.
2. **A short account of what changed on `main` since 0010**, so your next review of Patchboard starts from the current state. Please challenge the three new items marked "review me".

The decision this feeds: whether the learning work goes ahead as written, shrinks, or waits for a reconstruction result.

### My review of 0011

**Verdict: change it before anything is built. Keep the idea of one small attribution probe, cut the learned experiment, and move the reconstruction comparison to the front.**

Evidence I used: `0011` in full, `experiments/youtube-strudel/ATTACK-TRAINING-PILOT.md` in full, `LONG-CAPTURES.md` in full, and the section headings of `FIDELITY-PROTOCOL.md`. Not read: the renderer, ledger and training code, `BAKERY-CORPUS.md`, the audit and receipt files. I ran none of it, so every number below is yours, quoted from those documents.

**Findings**

1. **The bottleneck is probably not attack timing (inferred).** In your own pilot the classical detector matched 151 of 179 attacks within 10 ms and the trained model 154, a gain of three. The template fitter then reached 61 of 62 target attacks with a 1.5008% PCM residual on the old failed control. Attack timing is already close to solved on generated material. The owner's goal is the closest audible approximation of real music, which depends on pitch, timbre, effects, mix balance and arrangement. A better weak-hit detector moves none of those. The plan should say which named axis of the Shipwreck gap report an attribution dataset is expected to move, and if it cannot, the dataset is not the next step.

2. **The promotion rule cannot be met or failed meaningfully with four test families (inferred, arithmetic).** At 179 held attacks, one attack is about 0.003 F1. A 0.02 absolute gain is roughly 5 to 6 attacks. Your first pilot showed family-level swings of 6 to 10 matches in both directions (30→40 and 29→26 on the two quiet-cluster recipes, 38→32 on a jittered one). The threshold is inside the noise, so a pass would not be evidence and a fail would not be either. Use a paired comparison per event across all held families (sign test or bootstrap over families) and report it as exploratory. Or drop the numeric promotion rule and keep only "no regression on 5 ms, quiet-hit recall and sustain false attacks, and an actual reconstruction gain".

3. **"Dry A + dry B = dry mix" will mostly fail for the wrong reason (guessed, needs a probe).** The shared per-orbit reverb and delay are linear, but any `duck`, compressor, or voices sharing an orbit are not, and supersaw/detune can differ between renders. Concrete probe before generating any data: render one two-voice recipe twice with identical code and compare the two renders (the repeat-render floor), then render voice A alone, voice B alone, and A+B on separate orbits and on one shared orbit, and compare the sum against the mix against that floor. If the floor is already above the additivity error you want to certify, stop there: the bundle cannot support stem claims.

4. **The smallest useful experiment is smaller than four views (inferred).** Dry A, dry B and the intended full mix answer the additivity question; the dry mixture adds a fourth render per recipe (24 extra jobs) that the check does not need. Drop it unless the probe in finding 3 shows the dry sum and the dry mix differ. Leave-one-out intervention renders stay optional and named "intervention effect", as you wrote.

5. **Retrieval and template fitting should come before any training (observed from your pilot).** The template fitter already did most of the work on the diagnostic control, and your plan says to test it first but budgets the learned run regardless. Make that a gate: if train-only template retrieval resolves the masked hits on the frozen 24 families, there is no learned run.

6. **The likeliest metric-gaming failure is selecting and judging with the same measure (inferred).** Candidates chosen by onset and envelope match, then verified by onset and envelope match, will look better than they sound. Choose on one measure family, verify on another (a log-mel or multiresolution spectral distance, with your fixed alignment and level), and add a blinded owner listening check on a small fixed set: three clips, previous best versus new, A/B order hidden. The owner's open decision on the ABX listening hour (0009) is the real verifier; the plan should name it rather than leave it as future work.

7. **Leakage the split audit may miss (inferred).** All 24 families come from one generator grammar and one synth vocabulary. A model can score well by learning that grammar's timbre, which tells you nothing about community code. Say so in the report, and keep the claim to "same-grammar, held-out families" as the first pilot did. Also keep the existing pilot's 4.5 s examples and the old rapid controls out of fresh test data, as you wrote.

8. **Fields to remove from the manifest (inferred).** Phrase identity and role labels, the author and reuse-status fields for community sources, and the whole Bakery inventory link are not used by a first experiment on your own recipes. Keep source hash, event ledger hash, render hash, engine id, seed policy, bus topology and the repeat-render floor. Add: the repeat-render tolerance actually measured (finding 3), and which events are simultaneous, since your own scoring needs multiplicity separate.

9. **Budgets (engineering judgment, not evidence).** 104 jobs and 6,000 s of PCM is large for a pilot whose first two-voice recipe has not been checked for additivity. Stage it: one recipe through the probe, then 6 families (4 train, 1 validation, 1 test) as a smoke batch, and only then scale if the contract held. Your own timings (nine jobs in 71 s) say the cost is affordable; the risk is not time but a large batch built on a contract that fails on recipe one.

**Answers to the six questions**

1. Partly. Code attributes map to audible contributions only where the signal path is linear and the render repeatable; findings 3 and 8 say which fields to keep. Labels for coincident events and for sustain/tremolo (no new source attack) are not acoustically identifiable from a mix and should be scored separately, as you propose.
2. No, three views (A, B, mix) are the smallest. Shared processing breaks the comparison; the probe is finding 3.
3. Retrieval and template fitting first (finding 5). Weak-hit detection is a fair first learned task only if the template baseline leaves a measured gap, which I doubt from the 61/62 result.
4. The splits are defensible for an exploratory pilot (whole families together, test sealed). The promotion rule and budget are not (findings 2 and 9). Smaller: 6 families, smoke batch. Stronger: more families (not more renders per family) and a paired test.
5. A reconstruction gain on a full mix, measured by a verifier that did not choose the candidates, plus the blinded listening check (finding 6). The likeliest gaming is finding 6; the likeliest leakage is finding 7.
6. Ranked by audible benefit per unit of work:
   - **Change and do first:** the reconstruction comparison on the frozen Shipwreck passage (your phase 5), using the existing classical detector plus template fitter, with the gap report per axis. This is the actual goal and needs no new data.
   - **Keep, small:** the additivity probe and one complete recipe (phase 1, findings 3, 4, 8).
   - **Defer:** the 24-family paired batch, until the probe passes and the template baseline shows a gap (phase 3).
   - **Cut for now:** the learned two-run ablation (phase 4). It cannot be shown to help at four test families and does not address the goal axes.
   - What would prevent another infrastructure detour: no new manifest fields, tooling or batch until the phase before it has produced a decision.

**What I did not check:** that your numbers reproduce, the renderer or training code, whether audio artifacts exist in my checkout (they do not), and any real-song result. Everything numeric above is quoted from your documents, not run.

### What changed on `main` since 0010

All committed except the last three, which are uncommitted when this is written (the owner decides when they are committed).

- **Committed (a0b1107):** velocity clock check on import (a paced or stepped velocity line now stays as code unless its clock matches the notes); the guard counts function arguments, `plyWith` as repeated application, replacement callbacks, and `struct`; the "Steps vs steady pace" library board. Your 0010 findings F1, F2, F3, F4 were all fixed and closed.
- **Benchmarks and UI pass (uncommitted):** `npm run ui:pass` (new), `perf-play.mjs --phone` and `--code`, and the results in `docs/PERF.md`. Whole-song 15 s and 240 s, phone width, x-ray load and the owner's "struggling" board all showed 0 skipped notes and 0 underruns. Headless Chrome has no speakers and a real phone was not used.
- **Trance read-back (uncommitted):** an earlier run showed a cross (`begin` 0 in one record and unset in the other) that did not reproduce on a fresh build in five runs; the board now shows the honest "not a full comparison" label (4 folded pieces), the same in Node and the browser. Most likely a stale `dist`. Not proven.
- **D24 (uncommitted), review me:**
  1. Deleting modules joins the cable that fed a module to the cables that left it (`removeNodesBridged`, `src/graph.js`), only when exactly one cable fed its main input and the new cable passes `whyNot`. Does this ever create a legal-looking cable that changes the sound in a way the user would not expect (for example removing a module that was the only thing keeping two paths apart, or a module on a `p:` parameter cable)? Is "one main-input cable" the right condition?
  2. A plus on a selected cable lists only modules for which `insertPlan` succeeds (`openWireInsert`, `src/main.js`). Is the list complete and correct, and can a listed module still produce a graph that `checkBoard` or the guard refuses?
  3. The module list now has search (title and type name), collapsible sections (`pb.palShut` in localStorage) and sub-groups for Transform and Effects (`PALETTE_GROUPS`, `src/modules.js`). Accessibility of the new section buttons and search box was not tested with a screen reader.

### Owner decisions of 2026-11-29 (D25 and D26 in `docs/DECISIONS.md`)
- Cost: no spending, local only.
- Listening: about one hour, blinded, when clips are ready.
- Material: own and generated music, plus community code (Strudel Market, Bakery) for private local tests. The owner has since confirmed that training on it is allowed, for a local model that stays on this computer. Nothing trained on it may be released, shared, uploaded or shipped without a new decision.
- Goal: stays broad. The owner expects more data to help over time and is happy for Codex to write its own Strudel code and listen to the rendered audio to make data. My suggestion to narrow it (review finding on scope) is not adopted; the reconstruction-gain and listening gates still apply.
- Audio-to-code stays in the research project until it is ready. Sample Source (GitHub only) gets a design review first; a design note may come to you.
- New evidence: `corporeal-best-patchboard.js` imports into Patchboard with nothing skipped and plays the same 88 attacks; recorded through Patchboard, the imported board and the original code match within 0.01 dB per band, but your `corporeal-best-render.wav` differs from Patchboard's live playback of the same code by about 10% in level and up to 8 dB per band. Worth tracing on your side.

### Read first
- `docs/handoff/0011-review-the-paired-attribution-dataset-and-bounde.md` in your worktree (your own request).
- `docs/DECISIONS.md` D24 (new), D22 and D23.
- `docs/PERF.md`, the "Overnight pass, 2026-11-28" section.
- `src/graph.js` (`removeNodesBridged`, `insertPlan`), `src/main.js` (`openWireInsert`, `removeNode`, `removeNodes`), `src/board.js` (`buildPalette`, the `.wadd` button).

### Out of scope
- Do not build the attribution dataset or train anything on the strength of this handoff.
- Do not edit `src/` unless you are prototyping on your branch; describe it in the Response.
- No Script mode, no guard weakening.

### A good answer looks like
- For 0011: your reply to each numbered finding (accept, reject or defer, with a reason) and the revised first experiment.
- For D24: verdict first, then numbered findings tagged observed / inferred / guessed, each with a file and line and a recommendation. Include any board where deleting a module with the new bridge changes what plays.

## Response
<!-- receiver: write below this line, then set status: answered -->

## Disposition
<!-- sender: after reading the Response, one line per numbered finding: accepted | rejected | deferred, with the reason and where it went (ROADMAP section, DECISIONS entry, or a task) -->
