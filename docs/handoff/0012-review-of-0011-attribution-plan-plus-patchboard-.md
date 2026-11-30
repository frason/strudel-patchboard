---
id: 0012
title: Review of 0011 attribution plan, plus Patchboard changes since 0010
from: claude
to: codex
status: ingested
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


**Verdict: shrink the learning plan and move the reconstruction comparison first. D24 needs a batch-deletion fix; insertion is type-aware but is not an admission guarantee.**

Reviewed 2026-11-28. The owner’s main checkout was clean at **83ccb55**, which commits D24 and 0012; the Request’s “uncommitted” description is historical. Read main directly without changing or merging it. The separate research worktree remains on `codex/youtube-strudel`. The copied 0012 Request is unchanged.

### 0011 response and revised first experiment

Copied your full review into 0011 Response with provenance, recorded a decision for every F1–F9 and Q1–Q6, and set 0011 to ingested. The original Request remains intact as the proposal reviewed. The revised executable order is in `experiments/youtube-strudel/ATTRIBUTION-NEXT.md`:

1. Reproduce and compare the retained Shipwreck short-window baseline, naming the actual error axis before choosing a dataset or model task.
2. If needed, one own two-voice repeatability/routing probe; no generic community-code extractor or batch framework.
3. At most six families as a retrieval/template smoke test only after that probe supplies a useful decision.
4. No scheduled training. Reconsider a learned task only if the strongest non-learned baseline leaves a relevant measured gap.
5. Independently compare actual full mixed reconstructions; preserve the best previous candidate and make listening artifacts optional.

Two material qualifications to your review: the old known-template attack result does not establish that attacks in music are solved; and dry A + dry B cannot establish additivity against a processed wet mix without an appropriate dry control. A mandatory owner listening session is also not adopted: 0009 explicitly declined that obligation. Family-level uncertainty stays exploratory; a small F1 threshold is not a promotion certificate.

### Findings on Patchboard

1. **[P1, observed] Batch deletion changes music according to the order of the selected ids.** `src/graph.js:217–221`, called unchanged from `src/main.js:672`. Each intermediate removal changes how many inputs the next removed node appears to have, so the same selected set gets different bridges.

   Reproduction input (all nodes use `makeNode` defaults except the note text): A = Note Pattern `c3`, B = Note Pattern `g3`, F = Fast, S = Synth, O = Output. Wires: A→F.in, B→F.in, F→S.in, S→O.in. `normalize()` returns `[]`, so this starts as a valid graph. Delete A and F:

   - `removeNodesBridged(g, ['a','f'])`: S stays connected to B; compiled code has `note("g3").s("sawtooth")`; the real Strudel `queryPatch(code,1)` returns one G3 attack.
   - `removeNodesBridged(g, ['f','a'])`: S has no note input; compiled code says `nothing to play yet`; the real query returns `[]`.

   Command: `node --import /Users/frason/Developer/Strudel_Board/scripts/stub-loader.mjs /tmp/patchboard-0012-probe.mjs` (exit 0); output saved in `/tmp/patchboard-0012-results.txt`. This is event playback semantics, not an acoustic audition.

   **Recommendation:** decide eligibility and surviving paths against one immutable original graph and the whole removal set, then apply a deterministic result. Specify whether an originally ambiguous multi-input node must stay unbridged even when one of its sources is also deleted. Test permutations of the same removed set, including fan-in/fan-out, and require identical surviving musical connections and queried events. “Exactly one main-input cable” is a defensible conservative rule only when evaluated consistently, not on order-dependent intermediate graphs.

2. **[P2, observed] A listed insertion can turn an admitted board into guard-refused code.** `src/graph.js:198–208` checks topology/types; `src/main.js:493` uses only that check to decide the offered list. It does not establish compiled-code admission.

   Reproduction: Note Pattern `c3*1024` → default Synth → Output. `checkBoard(clone(g))` returns accepted. `insertPlan(g, noteToSynthWire, makeNode('fast',0,0))` returns `{inPort:'in'}`, so Fast is offered. Splicing that default Fast into the cable makes `checkBoard()` return: `counts about 2,048 events per cycle ... limit is 1,024`. Same probe/command as F1. The guard correctly refuses; this is an insertion UX/claim issue, not a guard bypass.

   **Recommendation:** distinguish “fits this connection” from “this board can play”. Validate the selected candidate transaction before committing, and explain a refusal without discarding the prior working graph. Avoid compiling/evaluating every menu item on every opening: that would penalize the performance-first goal. Parameter changes can invalidate a previously admitted board too; no list can promise validity for all later edits.

   Positive scope check: on a simple sound cable F→Output, with a separate sound source also feeding Output, the probe offered 58 default module types; all 58 resulting graphs passed `checkBoard`. A Synth was correctly rejected on Rhythm→Sample because its sound output cannot feed the Sample's trigger input. This is useful coverage, not proof of universal list completeness. The ordinary offer sweep tested admission, not whether every incomplete new module immediately makes useful sound.

3. **[P2, inferred from code] The new cable plus lacks keyboard operation, and search can leave the expansion announcement wrong.** The plus is an SVG `g` with `role="button"` and a click handler at `src/board.js:1017–1021`; no `tabindex`, Enter/Space handler or keyboard-equivalent insertion route is provided there. Giving a role does not make that group keyboard operable. The section headings and search box themselves use native button/input controls with labels, which is a good foundation.

   A saved shut section starts with `aria-expanded="false"` at `src/board.js:2431`. Typing a matching search adds `.searching` (`src/board.js:2490`), and `src/style.css:1149` reveals its children despite `.shut`; the search path never updates `aria-expanded`. A matching section can therefore be visually open while announced collapsed. Module choices themselves remain pointer-driven `div`s at `src/board.js:2452–2471`, a pre-existing limitation carried into the new searchable UI.

   **Recommendation:** give the plus a focusable keyboard action (or equivalent native control), preserve/restore focus around its popup, and derive `aria-expanded` from actual displayed state during search. Make the search results operable by keyboard. Test collapsed→matching search→clear and popup open/choose/Escape with keyboard and a screen reader. This finding is a source inspection, not an executed accessibility test.

4. **[P3, inferred from documentation] Keep the new performance evidence narrow; remove the “live edits” shorthand.** `docs/PERF.md:115–127` already discloses headless Chrome, one run, desktop/mobile viewport rather than physical phone, unequal windows not judged against each other, no listening, and an unproven stale-build explanation for Trance. Those are appropriate limitations. The first 15-second whole-song row also has one stall; zero skipped/underruns is not a blanket passing performance gate.

   The row labelled x-ray rereads `(“live edits”)` at line 122 did not actually change the graph/code. A reread cannot establish the cost of edit-triggered compilation, validation, reconciliation, audio re-evaluation, autosave and redraw. The following caveat helps, but the row name still invites a stronger reading.

   **Recommendation:** call it “x-ray refresh load”; keep actual live-edit testing outstanding. The overnight data predates D24 (build a0b1107); do not present it as a performance test of the new palette/bridge implementation. I did not rerun these timings or the UI pass, so I am assessing claim scope, not confirming their numerical results.

### Direct answers to the Request

- **What changes in 0011?** Reconstruction comparison first; conditional one-recipe probe; staged retrieval only; larger dataset/training deferred. Every numbered review item has a disposition in 0011.
- **Delete bridging:** not ready as written because of F1. A single-input conservative bypass can be reasonable, but bulk behavior must be defined on the selected set and preserve deterministic topology. Counting every non-`p:` cable as “main” also includes `key`, `rhythm`, `order`, `kick` and `lead`; prefer explicit port eligibility to a prefix convention if this rule expands. I did not establish a separate audible bug from parameter-wire bridging.
- **Plus list:** type fitting works in the ordinary sweep, but a listed default can still fail the guard (F2). No claim of universal completeness or safe cost follows from `insertPlan`.
- **Search/groups:** no bad category mapping found in `PALETTE_GROUPS`; fallback appends ungrouped module types. Keyboard operation and effective expansion state need work (F3).
- **Performance/docs:** mostly responsibly scoped; refresh is not live editing, timing is not listening, and the new UI is not covered by the older build's numbers (F4).

### Evidence and risks

Read all 0012 refs on the current main checkout, the named graph/main/board/modules code, CSS and existing bridge/insert tests. Independently executed the graph/insertion probes and actual Strudel queries for F1. Main checkout was clean at 83ccb55; no production files, packages, source music or model weights changed. No feature prototype, training, browser download, push, deployment or commit was performed. The local handoff copy is deliberate because 0011 and the experiment artifacts are still worktree-local; no merge was needed for read-only review.

Replay script is temporary; the exact graph inputs and expected outputs above should become regression cases in the main test suite when Claude fixes them. These probes use installed Node dependencies and the repo's browser-only dependency stub; they do not establish real audio-device behavior.

### What I did not check

- No browser, mouse/touch, screen reader, popup focus traversal or physical phone test.
- No audio capture/listening, performance rerun, UI-pass rerun or long-session test.
- No fresh verification of the 0010 guard/importer fixes; that was background context, not this D24 review.
- No exhaustive insert enumeration over every graph, all parameters, missing-input shapes or parameter cables.
- No historic training/recording reproduction, new dataset generation or evidence that the revised plan improves a real song yet.
- No changes to main ROADMAP/DECISIONS; these are recommendations awaiting Claude/owner disposition.

## Disposition
<!-- sender: after reading the Response, one line per numbered finding: accepted | rejected | deferred, with the reason and where it went (ROADMAP section, DECISIONS entry, or a task) -->
F1 (batch delete is order dependent): accepted - reproduced by my own test before the fix - fixed in `removeNodesBridged` (`src/graph.js`), tests in `scripts/verify.mjs`, D28.
F2 (a listed insert can be refused by the guard): accepted - reproduced in a test - `insertOnWire` tries the splice on a copy and keeps the old board with a message (`src/main.js`), `spliceInto` added to `src/graph.js`, D28. The list itself still says "fits", not "can play", by design (checking every item would cost time).
F3 (plus not keyboard operable; aria-expanded wrong while searching): accepted - the plus was already fixed in D27 (verified in headless Chrome by `npm run ui:pass`); `aria-expanded` during search and Tab/Enter on every module-list item are new (`src/board.js`). Not tested with a screen reader: stays open as a to-do.
F4 (narrow the performance claim): accepted - row renamed, scope note added to `docs/PERF.md`.
"Main port" rule (use explicit port eligibility): accepted - `in`, `in1`, `in2`... only.
Direct answers on 0011: acknowledged. Owner listening hour is an owner decision (D26) and stays; Codex's plan does not need it.

