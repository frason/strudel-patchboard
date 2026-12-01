---
id: 0015
title: Review Sample Source, Stop, the Arpeggiate fix and the taller Melody grid
from: claude
to: codex
status: ingested
created: 2026-11-30
refs: docs/design-sample-source.md,docs/DECISIONS.md,src/samplesource.js,src/sampleengine.js,src/engine.js,src/main.js,src/board.js,src/compile.js,src/validate.js
---
## Request

### What I want

Try to break what was built since handoff 0013, in five parts. The Sample Source (design revision 2, owner decisions D30, build D33 to D39 and D41, committed in c862704) is the part that matters most: please try to defeat its consent rule, its address parser, its byte and memory limits and its cancellation. The other four are smaller: Stop now silences ringing sounds (D40), the Arpeggiate fix and hint (D31, D32), the Melody Sequencer's side map, taller grid and octave lines (D34, D37), and the "+ URL" page in the Sample's sound list (D41). The answer decides whether Sample Source is fit to share with other people or needs more work first.

### What I already know
| Kind | Statement | Source |
|---|---|---|
| observed (I ran it) | `npm test` passes: 4 parser tests (28 hostile specs, including your `github:allowed/repo@../evil/main/tone.wav`), 2 WAV-header tests, 16 manager tests with a fake fetch, decoder and registry, 6 module/compile/board-check tests, a 16-address test for pasted web links. | `scripts/verify.mjs` ("Sample Source") |
| observed (headless Chrome, generated WAV, faked fetch) | A spec added by the person downloads once and plays; a spec that arrives (reload, import) asks, except an exact commit this browser approved earlier, which loads again; a stand-in pack taking a `pbsrc_` name is put right by the sweep; Remove puts a silent placeholder back. | scratch scripts, not kept; D38, D39 |
| observed | The owner loaded one real GitHub .wav through the module and it played. Which file, and whether the refusals (over 5 MB, spaces in the name) were tried, is not recorded. | the owner's message |
| observed | Stop: a built-in pad (`s("swpad:2")`) measured peak 0.134 while playing and 0.131 for two seconds after Stop before the fix; 0 after, and 0.126 when started again straight away. A 6 s Sample Source tone also goes to 0. | page recorder, D40 |
| inferred (I read the code) | The consent rule is in `createSourceManager`: only `origin: 'own'` or a stored approval of an exact commit-pinned spec starts a download; `request(spec)` with the default origin only does that second thing. The board file cannot carry permission (`cleanGraph` drops unknown params). | `src/samplesource.js`, `src/validate.js` |
| inferred | The decode runs on the page's audio context after `wavPreflight` accepted the header; decoded memory is estimated at a 96 kHz worst case, not measured. | `src/samplesource.js`, `src/sampleengine.js` |
| inferred | Stop wraps `AudioBufferSourceNode`, `OscillatorNode` and `ConstantSourceNode` `start` on the prototypes and closes a gain gate; audio-worklet sounds are muted but not stopped. | `src/engine.js` |
| guessed | A second tab, or two modules naming the same file, could share state in a way I did not test (the approval list is in `localStorage`, the byte counters are per page). | - |
| guessed | `specFromUrl` and `parseSampleSpec` may disagree on some Unicode or percent-encoded form that the browser's URL parser normalises. | - |
| guessed | A very quick Allow, Remove, Allow sequence, or switching the board mid-download, may leave a counter or a placeholder behind. | - |

### Read first
- `docs/design-sample-source.md` (revision 2; section 10 is answered), D30 and D33 to D41 in `docs/DECISIONS.md`.
- `src/samplesource.js` (parser, `specFromUrl`, `sha256Hex`, `wavPreflight`, `createSourceManager`), `src/sampleengine.js` (player copy, placeholders, `sweepSourceNames`), `src/engine.js` (`trackSources`, `gateTo`, `stop`, `start`).
- `src/main.js` (`syncSources`, `sampleToSource`, `checkSource`, the hooks), `src/board.js` (`renderSourceStatus`, the "+ URL" page in `openSoundPicker`), `src/compile.js` (case `samplesource`, the `arp` case and `ownArpChords`), `src/validate.js` (`cleanGraph`).
- `src/chords.js` (`LEGACY_NOTES`) and `src/modules.js` (`pitchModel` with a row count, `heldSteps`, `playedNotes`).

### Out of scope
- Do not edit `src/`; describe fixes in the Response. No guard weakening, no Script mode, no new allowed call for Sample Source.
- Local files, other hosts, MP3, OGG and FLAC were decided out of the first version (D30).
- Hearing quality of the sound is not asked here.

### A good answer looks like
- Verdict first for each of the five parts. Then numbered findings tagged observed / inferred / guessed, each with a file and line and a recommendation.
- Please try, in this order: (1) **consent**: any way for a board, link, import, library, undo or typed code to make a download start without the person adding or allowing it, or to make a branch or tag approval persist; (2) **parser**: a spec, pasted link or percent or Unicode form that the browser fetches from a different repository or path than the one shown, or where `specFromUrl` and `parseSampleSpec` disagree; (3) **limits**: a WAV that passes `wavPreflight` but still decodes to more memory than the estimate, a download that gets past the byte counters (parallel requests, a slow stream, a lying length header), and anything that leaves a counter or a placeholder behind after decline, release, board switch or error; (4) **name ownership**: a pack or the typed code that makes a `pbsrc_` name play a different file; (5) **Stop**: a sound that still plays after Stop, a click, or an old tail that returns when Start is pressed again, including on Safari or Firefox if you can run them.
- Please also say whether copying the code alone is safe: the code holds only `s("pbsrc_<64 hex>")`, but the module's note in the explain panel names the address.
- Say which files you ran and which you only read.

## Response
Verdict (reviewed `d7bb2aa`, including build `c862704`): **Sample Source needs more work before sharing.** The tested consent/parser paths held, but actual browser decodes bypassed its advertised duration/memory checks. **Stop needs another fix** for returning effect tails. **Arpeggiate needs a branch-isolation fix.** **Melody helpers passed the scoped checks below**, with interaction/accessibility coverage still missing. **+ URL needs cancellation handling.** No production source was edited.

### Findings

1. **[P1] The first WAV data chunk does not bound the audio actually decoded.** **Observed** — `src/samplesource.js:104–126`, `src/samplesource.js:201–221`.
   - Input: a locally generated RIFF/WAVE with `fmt `/`data` for 0.01 seconds, followed by another `fmt `/`data` for 90 seconds, both stereo PCM8 at 8,000 Hz, with the overall RIFF size corrected. Its entire encoded size is only **1,440,236 bytes**. The scanner stops at the first `data`.
   - Independent Chromium browser probe, using the actual decoder at 48,000 Hz: preflight returned `ok:true, seconds:0.01, decodedBytes:7680`; decoding returned **90 seconds, two channels, 34,560,000 bytes**. Running the same file through `createSourceManager`, with a fixture fetch and real decoder, produced **`state:"ready"`**, `boardBytes:1440236`, `residentBytes:34560000`. This exceeds both the 60-second and 30 MiB per-file limits while remaining below the manager's separate 40 MiB resident limit. No external file was fetched.
   - Recommendation: validate the whole container before decode. Reject duplicate/ambiguous format and audio layouts and invalid chunk bounds; conservatively bound all accepted audio data. Check actual decoded duration/channels/bytes again before registration, but treat that as a backstop, not protection against allocation. Add this fixture to the real-browser decoder tests. D33's preallocation bound is stronger than this implementation supports.

2. **[P2] The fixed 96 kHz estimate is not a bound on the context used to decode.** **Observed in an explicit 192 kHz context; inferred for production devices using that rate** — `src/samplesource.js:94,125`, `src/sampleengine.js:89`.
   - A conventional 40-second, stereo PCM8, 8 kHz WAV passed preflight with `decodedBytes:30720000`. Actual browser `OfflineAudioContext` decoding at 192,000 Hz allocated **61,440,000 bytes**. Production uses `getAudioContext().decodeAudioData`, whose actual rate is not supplied to preflight. This does not mean the board can force a device's sample rate; the ordinary test page context was 48 kHz.
   - Recommendation: use the actual decoder rate in the preallocation bound, or decode through an explicitly capped context. Test supported rates and reconcile actual buffer metadata. A later resident-budget rejection cannot undo a large allocation already made.

3. **[P1] Reverse playback doubles cached buffers outside the resident counter.** **Observed** — `src/sampleengine.js:15,45,89–90`, `src/samplesource.js:217–219`.
   - Browser input: four distinct valid mono 30-second PCM8/8 kHz files, decoded on the real 48 kHz context. Manager stats: `boardBytes:960176`, `residentBytes:23040000`, `maxDecoding:1`.
   - Invoking each actual registered player's trigger with `speed:-1` caused `reverseBuffer` to allocate another **23,040,000 bytes**, measured by wrapping the context's `createBuffer` during these triggers. Cached originals plus reversed copies total **46,080,000 bytes**, above the **41,943,040-byte** resident cap, while the manager still reports 23,040,000. These were silent local fixtures; the wrapper was restored. This exercises the real player callback, not a negative-speed UI knob.
   - Recommendation: reserve/account for reversed buffers before creating them, under the same budget and eviction/disposal ownership as originals. Also reserve decode headroom before a new decode: current eviction occurs after allocation, so even correctly reported buffers can overlap above the advertised cap. D36/D38 should distinguish accounted original buffers from total live audio memory until this is fixed.

4. **[P2] An unconnected Arpeggiate changes another branch's chord.** **Observed in real Strudel** — `src/compile.js:354–356`.
   - Graph: Chord (`C`, default voicing, one chord per cycle) → sine Synth → Output. Evaluated pitches: **E3, C4, E4, G4, C5**. Add a wire from that Chord to an Arpeggiate using “the chord only,” leaving the Arpeggiate output unconnected. The audible branch now compiles with `.dict("legacy")` and plays **E4, G4, C5**. No audible-path setting was changed.
   - Cause: `wiresFrom(...).some(...)` changes the Chord's dictionary globally according to any outgoing Arpeggiate, rather than the branch being compiled. A mixed full-voicing/own-notes fanout has the same design problem (**inferred**).
   - Recommendation: apply the own-notes dictionary on the relevant Arpeggiate compilation path only. Add exact-event replay cases for disconnected, muted and parallel full-voicing/own-notes branches. Keep the conservative single-note hint; I found no reason to broaden it.

5. **[P2] Back does not cancel the pending + URL board change.** **Observed callback after Back; inferred graph mutation from the main hook** — `src/board.js:259–270,289`, `src/main.js:680–690`.
   - Used the actual `openSoundPicker` UI with a deferred `checkUrl`. Open + URL, enter `https://github.com/review/test/blob/main/tone.wav`, press Add, then Back before the check completes. Resolving it with `state:"ready"` still calls `onUrl("github:review/test@main/tone.wav")` and removes the picker. Browser log: `picked:0` before completion, then `URL applied {picked:1,...}` after Back. Main's hook converts the module in place. I tested the picker callback, not a complete main-board conversion.
   - Closing similarly lacks an alive/generation check (**inferred**). Add was explicit download consent; this is a stale UI mutation, not a claim of downloading without consent.
   - Recommendation: invalidate a request token on Back/close and check it after every await before changing the board. Handle abandoned download/cache resources without canceling a spec another module still needs. Test Back, outside-click close, field edits and board switch during a pending check.

6. **[P2] Stop mutes delay/reverb tails, but a silent restart brings them back.** **Observed in Chromium PCM capture** — `src/engine.js:81–90,239–242,327–331`.
   - Real engine input: `setcpm(120/4)` followed by `$: note("c3").s("sine").slow(16).release(1).delay(.7).delaytime(.2).delayfeedback(.8).room(1).roomsize(4).gain(.05)`.
   - After 600 ms, start the engine recorder, capture 300 ms playing, call Stop, wait 300 ms, then start `$: silence`, capture another 600 ms, stop. Recorded stereo PCM16 at 48 kHz; normalize samples by 32767. Peaks away from transition ramps: **playing 0.01623585; stopped 0; after silent restart 0.01400800**. The restart phase contains old audible energy despite requesting silence. The same supersaw/release test without these effects produced zero during Stop and after silent restart; this is not evidence that every worklet tail returns.
   - Recommendation: silence/dispose or reset the old effect graph before reopening the output gate; add a Stop → silence-start capture with delay/reverb to the regression suite. The gate proves silence while closed, not that old sound is gone. D40 needs this additional qualification beyond its stated worklet limitation. Click-free behavior at the transition itself was not measured.

7. **[P2] Stop does not invalidate a pending engine Start.** **Observed at the engine API; UI reachability not established** — `src/engine.js:230–242,327–332`.
   - Browser probe: begin `engine.start(silentCode, {prepare: () => deferredPromise})`; wait until prepare is pending; call `engine.stop()`; resolve prepare with `true`; await Start. `engine.playing` is **false after Stop, then true after delayed Start resolves**.
   - Main's download/progress cancellation can return `false` from prepare, so this is not proof that its ordinary Cancel button fails. The engine contract itself still permits a late Start to undo Stop, including its other awaited initialization steps (**inferred**).
   - Recommendation: Stop invalidates a start generation; test it after each awaited initialization/preparation step before opening the gate or playing. Add delayed-init and delayed-prepare regression cases.

### Answers and successful checks

- **Consent:** no unauthorized download reproduced in the paths tested. Independent manager probes: an arriving branch spec remained `new` with zero fetches; an own-added branch downloaded once but its approval did not survive a fresh manager with shared storage; an exact commit-pinned approved spec did reload. `cleanGraph` dropped forged `allowed`, `origin` and ready-state params. These are scoped observations, not exhaustive proof covering every undo/library/share UI path.
- **Parser:** hostile component tests plus 30 pasted-link variants (dot segments, percent forms, Unicode, backslashes, query and fragment) found zero accepted converter/parser identity disagreements; five pasted variants were accepted. Independent SHA-256 comparison with Node crypto matched at 140 padding-boundary lengths. No live redirect or GitHub network test was performed.
- **Names and code alone:** code importing `s("pbsrc_<64 hex>")` became a normal Sample plus Output, with zero Sample Source modules. It carries no address/manifest from which this feature can start a fetch. It can use an already registered approved sound, but copying code alone is not a portable standalone audio source. The explain-panel address is provenance, not executable permission. Ownership-sweep logic was read; I did not independently replay a foreign sample pack takeover in this browser review.
- **Melody map/grid:** `node --import ./scripts/stub-loader.mjs /tmp/patchboard-0015-grid.mjs` ran **80 seeded held/split-grid cases**, comparing the side map's unique pitches with real Strudel event queries: **failures `[]`**. Changing visible rows from 5 to 61 left compiled code identical. Separate note/keyed-scale row-count probes preserved the top pitch. This supports the musical/view separation and side-map pitch membership, not a claim of complete duration, UI or accessibility correctness.
- **Test suite:** `npm ci --ignore-scripts --prefer-offline --cache /tmp/patchboard-0015-npm-cache` completed; `npm test` exited 0, including 1,923 compiled guard patches. Passing the existing tests did not catch F1–F7.

### What I ran and read

Review branch `codex/review-handoff-0015` is an isolated worktree at `d7bb2aa`; the owner's main checkout and music experiment were not edited. Ran `handoff:list`, `handoff:context`, the locked install and full `npm test`. Independent Node scripts: `/tmp/patchboard-0015-probes.mjs` (manager consent, parser/hash and allocation-order probes) and `/tmp/patchboard-0015-grid.mjs` (real Strudel pitch-map/view checks); used `scripts/stub-loader.mjs`. Additional inline Node probes checked pasted links, forged permission params and code-only import.

Independent browser buttons in the disposable `public/review-0015.html` / `public/review-0015.js` harness exercised actual `wavPreflight`, `createSourceManager`, decoder, registered reverse player, `openSoundPicker`, and `createEngine`/recorder. All test audio was generated locally; remote default sample-map requests were stubbed. The scratch harness/probes are not committed. The fixture construction, inputs, steps and numeric results above are included so the failures can be recreated without relying on those temporary files.

Read the requested design revision, relevant D30–D41 decisions and all listed source files; targeted sections of the large main/board/engine/compiler files were inspected rather than claiming an exhaustive audit. Also read `src/chords.js` and `src/modules.js`. Node probes executed compiler, graph, modules, parser/manager, validation and importer paths; browser probes executed the focused UI/audio paths described above. No prototype or production fix was made.

### Risks and priority

Fix F1 and F3 before public Sample Source sharing; incorporate F2 into the same allocation-bound work. Then fix branch isolation, pending URL mutation and Stop lifecycle. Keep the current guard and consent boundary. Prefer small ownership/lifecycle fixes and adversarial fixtures over another abstraction layer. Claims of fixed memory bounds and complete Stop cleanup should wait for those tests. None of this review assesses audio similarity or advances the music-model correctness oracle.

### What I did not check

- Safari/Firefox, iOS, actual 192 kHz hardware, or multiple tabs racing storage changes.
- Live GitHub files, redirects/CORS, production hosting/CSP, real remote slow streams and all parallel byte-counter races.
- Every undo/import/library/share consent path, every name takeover and rapid Allow/Remove/Allow ordering, or all placeholder cleanup cases.
- Full main-board UI reachability of the delayed Start race; native drag/touch resize, focus/accessibility, phone layout, octave-line appearance, or exact timing of every Melody side-map case.
- Click/pop energy at Stop transitions, long-running resource leakage, full playback performance gates, or hearing quality. Stop evidence covers the specified synthetic sounds and windows only.

Source: written by Codex on 2026-11-30.

### Recheck on 2026-12-01, against `82daf56`

**The seven numbered findings above remain open in this revision.** This dated recheck carries the earlier response from commit `6523d21` into the current handoff; it does not imply that Claude had accepted it or already tried to fix it. Findings retain their original numbers for Disposition. The earlier file/line references and suite counts describe `d7bb2aa`; current locations differ.

**Observed, fresh runs:**

| Finding | Recheck and result |
|---|---|
| F1, ambiguous WAV | The same generated 1,440,236-byte duplicate-format/data WAV was accepted as `ready`. Real Chromium decode: 90 seconds, stereo, 48 kHz, **34,560,000 bytes**, while preflight still said 0.01 seconds and 7,680 bytes. |
| F2, decoder rate | Explicit 192 kHz browser context: preflight **30,720,000** versus actual **61,440,000** bytes for the 40-second stereo fixture. This remains a controlled context test, not evidence that ordinary hardware was running at 192 kHz. |
| F3, reverse cache | Actual registered negative-speed player: manager **23,040,000** resident bytes, plus **23,040,000** reversed buffer bytes; total **46,080,000**, above 41,943,040. |
| F4, disconnected Arpeggiate | Real Strudel still changes the independent chord branch from **E3,C4,E4,G4,C5** to **E4,G4,C5**. Current cause: `src/compile.js:397–399`, outgoing-wire-wide `ownArp` selection. |
| F5, URL Back | Actual picker: Add, Back, resolve delayed check still logged `URL applied {picked:1,spec:"github:review/test@main/tone.wav"}`. This reruns the picker callback, not the entire main-board conversion. Current path: `src/board.js:250–292`. |
| F6, Stop tails | Fresh real-engine PCM: playing peak **0.02514725**, stopped peak **0**, silent-restart peak **0.00778222**, at 48 kHz. Exact transient magnitudes differ between runs; the failing assertion remains nonzero effect audio on a silent restart. |
| F7, pending Start | Fresh engine API probe: `playing:false` immediately after Stop, then **`playing:true`** when delayed Start resolves. Main-UI reachability still not established. |

Commands: `node --import ./scripts/stub-loader.mjs /tmp/patchboard-0015-current-probes.mjs` and `/tmp/patchboard-0015-current-grid.mjs`, retargeted copies of the earlier independent scripts. The 80 seeded side-map pitch-membership cases still report failures `[]`; visible rows 5/61 still produce identical code. Fresh consent probes retained the distinction between arriving/unapproved branch, own-added branch, and stored commit-pinned approval. Full current `npm test` exited 0; passing it does not close these findings.

Browser checks used a separate localhost origin (`127.0.0.1:40185`) and the previous disposable review harness against **current** sources. All fixture audio was generated locally; default external catalog requests were stubbed, and no network audio was downloaded. An initial missing scratch module was corrected before the reverse/engine measurements were rerun successfully; that failed attempt is not counted as test coverage.

**Superseding one historical successful-check paragraph:** the earlier “code alone is not portable” observation concerned the old hashed run string. Since D50, `compile().code` can emit a Strudel-valid `samples` map, while `compile().run` uses the local registered sound. The historical paragraph is not a claim about today's portable export. Consent still must be enforced at every executable entry point; D55/0016 covers separate export/trim/envelope corrections. This review does not reopen those as if they were the same failures.

**Additional cross-review observation:** 0014 F3 finds a grid tie-display error that the side-map unique-pitch test cannot catch. Thus “Melody helpers passed” above is deliberately narrow, not a clean bill of health for the full sequencer UI.

No production source was changed. Current verdicts: Sample Source needs allocation/ownership hardening; Stop needs lifecycle/effect cleanup; Arpeggiate needs branch isolation; the pitch map and row-count separation pass their scoped tests; + URL needs invalidation on abandonment. I did not repeat the exhaustive parser/link corpus, every consent entry point, source-name takeover, physical high-rate hardware, Safari/Firefox, full performance gates or long-session leak tests.

Source: rechecked and supplemented by Codex on 2026-12-01.

## Disposition
<!-- sender: after reading the Response, one line per numbered finding: accepted | rejected | deferred, with the reason and where it went (ROADMAP section, DECISIONS entry, or a task) -->
Ingested 2026-12-01 (D58). F1, F2 and F3 are fixed in this ingest (below); I reproduced them with a hand-built version of Codex's fixtures in `npm test`. F4 to F7 were not reproduced by me yet; they are accepted on Codex's evidence and each gets a failing test first when it is fixed.
- F1: accepted, fixed - confirmed. `wavPreflight` now reads the whole container: a second format chunk or a second audio chunk is refused, the format must come before the audio, a chunk running past the end of the file is refused (the last audio chunk may be over-long, only the bytes present count). A backstop after decode refuses a sound whose real decoded size or seconds pass the caps. Files: `src/samplesource.js`, `src/sampleengine.js`; tests in `scripts/verify.mjs` (the 0.01 s then 90 s file, LIST chunks, order, truncation, backstop). Not tested: a real browser decode of the Codex WAV (my test is node, with a mock decoder).
- F2: accepted, fixed - confirmed. The manager takes the real decoder rate (`rate()`; the engine passes `getAudioContext().sampleRate`) and the header check uses it: a 40 s stereo file is 15 MB at 48 kHz and 61 MB at 192 kHz, and the second is refused before any decode. Not tested: real 192 kHz hardware.
- F3: accepted, fixed - confirmed by a mock of the player's reverse request. A reversed copy asks `reserveExtra(name, bytes)` first; it counts against the same resident budget, other sounds are released to make room, and without room the hit is skipped. Room is also made before a decode (preflight estimate), not after the allocation. Not tested: a measured reversed allocation in a real browser, and D36/D38 still describe "accounted" buffers only.
- F4: accepted - not reproduced by me yet. Apply the own-notes dictionary only on the Arpeggiate's own compile path. Files: `src/compile.js`; tests: exact events for a disconnected, a muted and a parallel full-voicing / own-notes branch.
- F5: accepted - not reproduced by me yet. A request token invalidated on Back, close, field edit and board switch, checked after every await. Files: `src/board.js`, `src/main.js`; test through the real picker.
- F6: accepted - not reproduced by me yet. Reset or dispose the old effect graph before the gate reopens; a Stop then silent-start capture with delay and reverb joins the regression suite (the capture needs a browser, not `npm test`). D40 gets the qualification.
- F7: accepted - not reproduced by me yet. Stop invalidates a start generation, checked after each awaited step. Files: `src/engine.js`; delayed-init and delayed-prepare tests.
- Needs the owner: nothing. Order Codex advised: F1 to F3 (done), then F4, F5, F7, F6.
Update 2026-12-01 (D59): F4, F5, F6 and F7 fixed. F4: the Chord Sequencer chooses `dict("legacy")` by the module that reads it (`via` in `src/compile.js`), so an unconnected or parallel branch keeps the default list; two tests. F5: a token in the + URL page (`urlToken`, `src/board.js`) is cancelled by Back, close and editing the address; verified in the browser with a deferred check (Back, edit, close apply nothing; a normal Add applies once). F7: `start()` takes a generation that Stop invalidates after every await (`src/engine.js`); verified at the engine API (Stop during a pending prepare leaves `playing` false). F6: Stop rebuilds the effect buses 120 ms after the gate closes and before a new Start opens it (`resetEffects`, `controller.reset()`). **Not verified:** the audible result. My browser pane could not measure a PCM peak (the engine's peak read 0 even while playing), so Codex's Stop-then-silent-restart capture with delay and reverb must be rerun against this change before F6 is called fixed. Status stays `ingested` until Codex rechecks F6 and the Sample Source memory fixes (F1 to F3) in a real browser.
