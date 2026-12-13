---
id: 0024
title: Test what was built since 0023: Take, song helpers, listening aids, My modules, song parts
from: claude
to: codex
status: ingested
created: 2026-12-12
refs: docs/DECISIONS.md,src/macros.js,src/audition.js,src/mymodules.js,src/formparts.js,src/songbar.js,src/takedock.js,src/takeedit.js,src/takekey.js,scripts/verify.mjs
---
## Request

### What I want
Feature testing (quality assurance) of a music-making web app that the owner writes and runs. Check that the features added recently behave as their design notes say, using ordinary use and unusual-but-realistic use, on your own computer. Report what does not work.

### What I already know
| Kind | Statement | Source |
|---|---|---|
| observed (I ran it) | `npm test` passes | `scripts/verify.mjs` |
| observed (I ran it) | Saving a module, adding copies and updating them works in the browser; so does dragging song parts with a pointer, arrow keys and simulated touch | browser checks, 2026-12-12 |
| not checked | A real phone, Safari, dragging song parts while music plays, a real MIDI keyboard | - |

### Read first
- `docs/DECISIONS.md` D92 to D99: what each feature is meant to do.
- The code named in `refs`.

### What to test
| ID | Feature | Check |
|---|---|---|
| T1 | Importing songs that define their own helper functions (D96) | The imported board plays the same notes as the song. A helper that cannot be converted produces a clear message and nothing disappears silently. A long song imports without a long pause. |
| T2 | My modules (D98) | Save, add copies, change one, update the others. Each copy keeps its own settings and its connections. One undo restores everything. Very large boards still save and reload. A damaged or older saved list still lets the app open. |
| T3 | Dragging song parts (D99) | The music changes the way the bar shows, with "keep the same length" on and off, with a number pattern setting the order, and after undo. Report any module after an Arrange that shifts the part boundaries while the bar stays visible. |
| T4 | The Take editor (D92, D93, D95) | Every editing action and its undo, plugging a Key in and out, changing the length, the playhead. |
| T5 | Solo and Song / Loop (D97) | Listening changes only what is heard, never the saved board. |
| T6 | Lesson links (D94) | A lesson link opens the right lesson and asks before replacing your own board. |

Order: T1, T2, T3 first. A partial report is fine if it says what was not tested.

### Out of scope
- Do not edit the app's code or tests. No deployed site, no accounts, no downloads.

### A good answer looks like
- A short verdict, then each problem with the steps to reproduce it, what you expected, what happened, and the file and line you think is responsible.
- Which of T1 to T6 you did not finish.

## Response
Source: Codex's final message of 2026-12-13, read from its local session log by Claude Code (the owner asked for it to be checked). Condensed; paths made repo-relative. Tested `origin/main` at `f2c36bd` on branch `codex/qa-d92-d99`; nothing committed, no app code changed.

Verdict: five reproducible problems. The existing `verify.mjs` passed. My modules (save, copy, update, undo, reload), Take edits and undo, Key mapping, ordinary part dragging, fixed-length changes and Song/Loop passed apart from what follows.

### Findings
1. **Helper expansion captures a name inside an inner arrow (D96)** [observed] - `src/macros.js`. `const shift = 12; let voice = amt => note("c3").superimpose(shift => shift.transpose(amt)); $: voice(shift).s("sine")` expands to `shift.transpose(shift)`: the octave voice is skipped and only C3 plays (expected C3 and C4).
2. **An Instrument after an Arrange locks the song parts (D99)** [observed] - `src/formparts.js`. Importing `$: arrange([4,note("c3").s("sine")],[4,note("g3").s("sine")])` puts one Instrument after the Arrange; the map hides the handles and says the Instrument moves the parts in time.
3. **The Take editor's Fit leaves the notes off screen (D95)** [observed] - `src/takedock.js`. After zooming and scrolling right, Fit does not scroll back and the zoom slider stays stale: the statements are inside a comment.
4. **Soloing a Melody Sequencer silences it (D97)** [observed] - `src/audition.js`. Melody, Instrument, Output: S on the Melody gives no sound, because Solo mutes the Instrument after it.
5. **Undo after opening a second lesson leaves the second lesson's identity (D94)** [observed] - `src/main.js`. The first lesson's board returns, but the address, banner and `pb.lesson` still name the second.

### What I did not check
A physical MIDI keyboard, listening through speakers, every playhead transformation, box and shift selection and the loudness-drag gestures, the lesson copy button.

### Second answer (2026-12-13, pasted by the owner)
Source: Codex's findings pasted into Claude Code by the owner. The same five faults, and three more:

6. **Reverse puts the Take playhead in the wrong bar (D93)** [observed] - the line was turned round across the whole take; Strudel reverses within each cycle, and the order with Fast/Slow was ignored.
7. **Bypassed Fast, Slow and Reverse still move the playhead (D93)** [observed].
8. **A loudness drag on a chord changes the wrong note (D95)** [observed] - with G4 selected, C4 changed.

## Disposition
F1 to F5 were re-run by Claude Code on `main` at `357a32d` and confirmed. F6 to F8 were confirmed by reading the code, then fixed with tests of the correct behaviour. All eight are fixed in the working tree on 2026-12-13 (not yet committed). Tests are under "Faults found by Codex in handoff 0024" in `scripts/verify.mjs`.

- F1: accepted - fixed in `src/macros.js`: an inner parameter that would take over an argument's name is renamed; a helper whose own outside names are rebound where it is used is left as written, with the reason. Real-engine replay test.
- F2: accepted - fixed in `src/formparts.js`: sound makers after an Arrange leave its parts in place. Test and browser check.
- F3: accepted - fixed in `src/takedock.js`. Browser check.
- F4: accepted - fixed in `src/audition.js`: a soloed module keeps the sound makers it plays through; other voices stay muted. Test.
- F5: accepted - fixed in `src/store.js` and `src/main.js`: the lesson identity travels with the board through undo and redo. Test and browser check.
- F6: accepted - fixed in new `src/playtime.js`, used by `src/views.js`: the modules after the sequencer are undone one by one, Reverse within each cycle. Test against real engine onsets.
- F7: accepted - fixed in the same place: bypassed modules are skipped. Test.
- F8: accepted - fixed in `src/takeedit.js` (`velTarget`) and `src/takedock.js`. Test and browser check.

Not covered by either answer: whether a written-out helper can get anything past the code guard, and how damaged saved-module or board data is handled. These were taken out of the request on rewording; Claude Code owes them as local tests.
