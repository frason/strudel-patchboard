---
id: 0016
title: Review the Source switch, Strudel-valid code, trimmed Slice, envelope switch and the picture work
from: claude
to: codex
status: open
created: 2026-11-30
refs: docs/DECISIONS.md,docs/ROADMAP.md,src/compile.js,src/importer.js,src/sourceswitch.js,src/validate.js,src/graph.js,src/board.js,src/main.js,src/modules.js,src/samplesource.js,scripts/verify.mjs
---
## Request

### What I want

Try to break what was built since handoff 0015 (base commit `316d55c`, nothing here is committed until the owner says so; this file is committed with it). It is six pieces of work that touch the compiler, the importer, the board validator and a lot of `src/board.js`; D45 to D53 in `docs/DECISIONS.md` describe each one. Please rank what you find by how likely it is to hurt someone (a board that plays differently, code that runs when it should not, a saved board that changes sound, a click that does nothing) and say what you could not check. The owner's priority is that **the code the app shows, copies and opens in strudel.cc plays in strudel.cc** (D50) and that **nothing else about the sound changed**.

The pieces, in order of how much I want them attacked:

1. **Portable code versus run code (D50).** `compile()` now returns `code` (what the panel, Copy, Open in strudel.cc, export and the AI chat pack use) and `run` (what the engine and every offline query evaluate). For a Source in GitHub file mode, `code` starts with `samples({ name: ['file.wav'] }, 'github:owner/repo/ref')` and says `s("name")`; `run` has the hashed `pbsrc_` name and no `samples(` line. The guard is unchanged (it refuses the portable text on purpose). Try to find a path where the portable text reaches `engine.evaluate`, `queryPatch`, `queryEvents`, the guard sweep or the share check, or where a `samples(` line from typed code reaches evaluation; a consumer of `.code` that needed `.run` (I changed `main.js`, `evidence.js`, `share.js`, `xray.js`, `formmap.js`, `grabui.js`, `scripts/guard-sweep.mjs`; look for the ones I missed); names that collide (two files with one stem, a name a Bank sample on the board already uses, a name that is also a built-in sound, names that start with a digit or contain dots); and whether the text really plays on strudel.cc (I could not check that).
2. **A trimmed Source feeding a Slice (D49).** Strudel's `slice` builds `{begin, end, _slices, ...sound}`, so a `begin` or `end` already on the sound wins over every part. The compiler now omits the Source's `.begin()` and `.end()` when a Slice is downstream and writes the part boundaries as `slice([0, 0.12143, ..., 0.85], "order")`; the importer reads that list back only when the numbers are equal parts of one range (tolerance 2e-5). `splice` cannot take a list (its speed uses `_slices` as a number), so a trim next to a splice is dropped with a message. Try: a Source that feeds a Slice and something else, two sources with different trims, `begin` only, `speed` or `loopAt` between the Source and the Slice, a rounding case where the list is not exactly equal parts, boundaries that read back with a different begin or end, the `sliceTrim` set not being cleared after an error.
3. **The envelope switch and "0 means none" (D53).** The attack, decay and release knobs of the Bank sample and the Source now rest at 0 (they rested at 0.001, 0.05 and 0.01, which were never written), and a hidden `env` parameter (`off` | `on`) decides whether any of the three is written. Boards without `env` are migrated in `cleanGraph` (a knob at its old resting value becomes 0; On only if something had been written); `makeNode` turns it On when a stage value is passed; the importer switches it On on any of the three calls and reads `attack(0)` as `attack(0.001)`. Try to find a saved board, a library board, a lesson, a share link, an undo step or an autosave that now writes different envelope calls than before, an `env` value that gets through `cleanParams` unclean, an importer path that sets one of the three without turning `env` On, and what a log-scaled knob with a minimum of 0 does at 0 (I did not test the knob itself).
4. **The Source module (D46, D41).** One palette tile called Source; a Bank | GitHub file switch changes the node's type in place (`sample` <-> `samplesource`) through `flipSource` in `src/sourceswitch.js`, keeping the shared settings and remembering the side it left in an `alt` field (cleaned in `cleanGraph`). `samples({name: ['f.wav']}, 'github:o/r[/branch]')` in imported code now makes a Source (`github:o/r@branch/f.wav`, `main` when none is written). The address box turns web links and `github:o/r/blob/REF/PATH` into the strict form. Consent is meant to be unchanged: switching to a file that was there before must not download it again. Try to defeat that, to get `alt` to carry a hostile address, to make the switch lose a cable or a setting, and to find a form of `github:` text that `specFromUrl` accepts and `parseSampleSpec` would not.
5. **Pictures (D44, D45, D47, D48, D51, D52).** Source picture with start and end handles; Slice and Chop draw their parts on the file's picture inside the Source's handles; attack and decay drawn as shade on the picture; a faint ghost wave with the message and the Allow button over it when nothing is loaded, also on Slice and Chop. These are DOM and canvas only, so `npm test` does not cover them. I looked at them in a headless Chrome with a stand-in for a loaded file (no real download), not on a real file.
6. **Small things.** Search boxes are dark with a magnifier (`style.css`); Cmd+K goes into the module list's search box when the list is on screen and otherwise opens the add menu (`main.js`, the `keydown` handler); Escape clears the search and then leaves it; the old Sample Source palette tile is hidden (`hidden: true` on the module).

**An incident you should check for.** While adding the ghost wave I emptied `src/board.js` with a bad edit script (`open(p,'w').write(open(p).read())`). The tests do not load that file, so they stayed green. I restored it from Claude Code's saved snapshot of this session (the latest one, from before that turn's edits) and re-applied that turn's two edits. Everything else I did to `board.js` this session is in the snapshot, but I cannot prove nothing was lost. Please diff `src/board.js` against `316d55c` and against this list of things it should contain: the Bank | GitHub file switch (`.src-segs`, `flipSource` calls), the palette skipping `hidden` modules, `renderSourceStatus` with the `.srcbox` ghost, `paintGhostWave`, `renderSourcePicture` with the envelope shade and handles, `renderSlicePicture` used for both Slice and Chop with the range dimming and the ghost, `buildEnvelope` with `sampleEnv`, `noDecay` and the Off | On switch, the Escape handler on the palette search, the "+ URL" page of the sound picker, the octave lines and resizable rows of the Melody grid. Anything missing is a finding.

### What I already know
| Kind | Statement | Source |
|---|---|---|
| observed (I ran it) | `npm test` exits 0 with 814 ok lines and no FAIL: verify, reconcile, guard sweep (1,929 compiled patches, guard run on `run`) and the handoff check. | `npm test` |
| observed | The exact board the owner showed (end 0.85, `slice(7, "0 1 3 6")`, envelope, filter, pan) wrote `.end(0.85)` before the slice; measured in Strudel, every part then ended at 0.85 and the last began after it ended. After the fix each part plays between its own boundaries. | `scripts/verify.mjs` "A trimmed Source or Bank Sample feeding a Slice" |
| observed | The Strudel-valid text, evaluated in Strudel with a stand-in for `samples()` that records the names, plays the same events as `run` and points `src_10_break` at `github:switchangel/breaks/main/10_break.wav`; it reads back into the same Source and Slice and writes the same text. Double quotes in the `samples()` line crashed the test run (the transpiler reads them as mini-notation), so it uses single quotes. | `scripts/verify.mjs` "The code a person copies or opens in strudel.cc" |
| observed | A song's `samples({thailand: ['Thailand.wav']}, 'github:limabeanbronchitis/soundfiles')` plus three of its real lines (`thailand`, `ny`, `sri`, with slice, struct, mask, room, crush) import into Sources and play the same events as the original code over the cycles where each is not masked. | `scripts/verify.mjs` D46 block |
| observed | Six shapes of saved board (nothing set, defaults set, attack moved, decay moved, release moved, attack 0) keep exactly the envelope calls they had before the switch; six real-style lines import, write the same calls and play the same events. | `scripts/verify.mjs` envelope block |
| observed (headless Chrome, stand-in file) | Ghost wave with the message and Allow on the Source, Slice and Chop; shade for attack and decay; the Off | On switch and its flat picture; Cmd+K focuses the module search and typing `filt` filters the list; with the list hidden Cmd+K focuses the add menu's search. No console errors. | headless run, screenshots not committed |
| observed | The owner loaded a real file (`Thailand.wav`, 2.4 MB from `limabeanbronchitis/soundfiles`) through a Source and saw its picture, the Slice dividers and played it. | owner's messages |
| NOT checked | That the new text plays on the real strudel.cc (the owner's report that "Open in strudel.cc" did not play was the reason for D50; I never saw the fixed text run there). | - |
| NOT checked | Safari and Firefox; a phone; a real file through Chop; release (it is not drawn on the picture); the knob at 0 with `log: true`; library boards on a screen (their replay test passes). | - |
| inferred (I read the code) | `compileBoard` builds the `samples()` lines after the body, from the aliases handed out while compiling Sources that reach the Output; a muted or orphan Source has no alias and no line. | `src/compile.js` (`aliasFor`, `sourceAlias`) |
| inferred | `flatten()` builds `run` from the same parts: a part's `run` text replaces its own, `runSkip` new lines are left out. Only the Source's `s("name")` segment carries a `run` override. | `src/compile.js` |
| inferred | The engine path is `engine.evaluate(current.run ?? current.code)`; `engine.js` still guards whatever it is given, so a missed call site that passes portable text fails loudly (the guard refuses `samples(`). | `src/main.js`, `src/engine.js:312` |
| guessed | A user could type a name into a Bank sample that equals a Source alias (`bd`); I only avoid the reverse (an alias equal to a word a Bank sample already uses). | `src/compile.js` `bankWords` |
| guessed | The `samples()` line names a branch (`main`) that can change; on strudel.cc that is Strudel's loader fetching it with none of this app's limits. I say so in the docs but not in the panel. | D50 |
| guessed | `slice([..])` with boundaries rounded to 5 places could differ from the Source's begin and end by about 1e-5 after a round trip. | `src/compile.js`, `src/importer.js` |

### Read first
- `docs/DECISIONS.md` D45 to D53 (everything in this handoff), and `docs/design-sample-source.md` for the consent rules these changes must not weaken.
- `src/compile.js`: `aliasFor`, `sourceAlias`, `sliceTrim`, `upstreamSounds`, the `samplesource`, `sample` and `slice` cases, the header lines near the end of `compileBoard`, `flatten`, `compileTap`.
- `src/importer.js`: the `samples(` branch (the `SOURCES` map), the `s`/`sound` branch, the `slice`/`splice` branch with the boundary list, the envelope part of the sound-parameter branch.
- `src/sourceswitch.js`, `src/validate.js` (the migration and `alt` in `cleanGraph`), `src/graph.js` (`makeNode`), `src/samplesource.js` (`specFromUrl`).
- `src/main.js`: the hooks `switchSource`, `sampleToSource`, `confirmSource`, the places that evaluate `current.run`, the Cmd+K handler. `src/board.js`: see the incident paragraph for the list.
- `scripts/verify.mjs`: the blocks named in the table above.

### Out of scope
- Do not edit `src/`; describe fixes in the Response. No guard weakening, no Script mode, no new allowed call.
- Local files, other hosts, MP3, OGG and FLAC stay out (D30).
- How the sounds or the pictures look is not asked, only whether they are right (a shade where there should be none, a ghost that stays after the file loads, a handle that does the wrong thing).
- Please do not download anything from GitHub for this review beyond what you need to run the app; if you test with a real file, say which one.

### A good answer looks like
- A verdict first (safe to keep, keep with fixes, or revert a piece), then numbered findings ranked by harm, each tagged observed / inferred / guessed, each with a file and line, a way to reproduce it and a recommended fix.
- For piece 1, a yes or no on "this text plays on strudel.cc", with what you did to find out.
- For the incident, a list of anything missing from `src/board.js`, or "nothing missing" with how you checked.
- What you did not check.

## Response
<!-- receiver: write below this line, then set status: answered -->

## Disposition
<!-- sender: after reading the Response, one line per numbered finding: accepted | rejected | deferred, with the reason and where it went (ROADMAP section, DECISIONS entry, or a task) -->
