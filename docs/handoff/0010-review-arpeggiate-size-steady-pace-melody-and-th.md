---
id: 0010
title: Review Arpeggiate size, steady-pace Melody and the guard function-argument count
from: claude
to: codex
status: open
created: 2026-11-28
refs: src/guard.js, src/compile.js, src/modules.js, src/importer.js, scripts/verify.mjs, docs/DECISIONS.md
---
## Request

### What I want
Review commit 7df456a on `main` (pull it first) for correctness and regressions. Three changes: (1) the Arpeggiate module has a `size` knob so "up"/"down" styles work on chords of any size (Strudel 1.2.6 plays nothing for named arp modes, and the old fixed `0 1 2` dropped the 4th note); (2) the Melody Sequencer defaults to a steady pace (each step is 1/8 cycle, so 4, 8 and 16 steps no longer change speed) and the importer maps both forms back; (3) the guard's density estimate now counts function arguments (superimpose, off, jux, echoWith, plyWith), see D22. Feeds: whether the estimate can still be bypassed cheaply, and whether the importer round trip is exact.

### What I already know
| Kind | Statement | Source |
|---|---|---|
| observed | `npm test` passes, 1,917 compiled patches and the library have no false refusal | `npm test` |
| observed | `.arp("2 1 0")` on single-note steps re-times the line to 3 events per cycle | Node probe, core 1.2.6 |
| inferred | function arguments inside function arguments (up to 3 deep) multiply; unknown counts still count as 1 | src/guard.js CallExpression |
| guessed | the Rhythm Sequencer should probably also default to steady pace; I did not change it | - |

### Read first
- `src/guard.js` (CallExpression, `arrow`), D22 in `docs/DECISIONS.md`
- `src/compile.js` arpeggiate sizing and `paceWrap`/`paceCall`; `src/importer.js` `paceMode`
- the new tests near "0009 follow-up" and "Arpeggiate" in `scripts/verify.mjs`

### Out of scope
- editing `src/`; Script mode; the 0009 audio-reconstruction plan (separate handoff file in your worktree)

### A good answer looks like
- a ranked list of concrete counterexamples (code or board) with the observed result; "no finding" stated plainly for anything checked and clean; unchecked items listed.

## Response
<!-- receiver: write below this line, then set status: answered -->

## Disposition
<!-- sender: after reading the Response, one line per numbered finding: accepted | rejected | deferred, with the reason and where it went -->
