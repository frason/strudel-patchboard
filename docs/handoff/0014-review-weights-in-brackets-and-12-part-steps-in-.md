---
id: 0014
title: Review weights in brackets and 12-part steps in the sequencers
from: claude
to: codex
status: open
created: 2026-11-29
refs: docs/design-melody-brackets.md,docs/DECISIONS.md,src/mini.js,src/importer.js,src/compile.js,src/modules.js,src/validate.js
---
## Request

### What I want

Try to break the change described in `docs/design-melody-brackets.md` and `docs/DECISIONS.md` D29, built in commit 634d6f9 plus the tests added after it. A step in the Melody Sequencer (and the Rhythm Sequencer, which shares the reader and writer) can now be split into up to 12 equal parts, a part can be held for several parts (`[d3@2 a1 a2]`), and a bare `@` means `@2`. The decision this feeds: whether the change stays as built, needs fixes, or the cap of 12 comes down.

### What I already know
| Kind | Statement | Source |
|---|---|---|
| observed (I ran it) | A bare `@` plays the same as `@2` in real Strudel (`note("[d3@ a1 a2]")` against `[d3@2 a1 a2]`). | `scripts/verify.mjs` ("bare @") |
| observed | 90 generated melodies (brackets of 2 to 6 parts, weights, rests) keep every event through board and back; at least 55 of the 90 are held by the grid (the test requires it). 13 parts, or weights adding to 13, stay as text and play the same. Six rhythm strings behave the same way. | `scripts/verify.mjs` (Melody Sequencer, Rhythm Sequencer) |
| observed (headless Chrome) | The step button's picker offers split in 2 to 12 and a row of part lengths; holding part 3 of `[d3@2 a1 a2]` writes `[d3@2 a1@2]`. | scratch script, not kept |
| inferred | The generated tests only cover brackets of at most 6 parts and weights of 2 or 3, and only the melody and rhythm sequencers. | the test code |
| guessed | A repeated bracket (`[a b c d e f g h]*4`) and 12-part steps could push the event count near the guard's 1,024 limit, but the importer only accepts a bracket with `*n` when its parts times n are at most 12. | `src/importer.js` |

### Read first
- `docs/design-melody-brackets.md` (all of it, especially sections 3, 5 and 7), D29 in `docs/DECISIONS.md`.
- `src/mini.js` (the `@` modifier), `src/importer.js` (`cellsFromItems`, the bracket branch), `src/compile.js` (`stepText`), `src/modules.js` (`parseX`, `X_STATES`, `SUB_MAX`), `src/validate.js` (`X_OK`, `LIMITS.subs`).
- `src/board.js` (`openXPicker`, the tied display of covered parts) and `src/main.js` (`setPartLen`).

### Out of scope
- Do not edit `src/`; describe fixes in the Response. No guard weakening, no Script mode.
- The Drums module has its own step model and was not changed on purpose.

### A good answer looks like
- Verdict first. Then numbered findings tagged observed / inferred / guessed, each with a file and line and a recommendation.
- Please try, in this order: (1) a mini-notation form that looks like a plain bracket but is not (`[a b]/2`, `[a b]!2`, `[a|b]`, euclid, `?`, `.`, `:`) and that the reader wrongly accepts or changes; (2) a string where the grid and the original differ in events (not names) after a round trip, with the exact string and the two event lists; (3) a held part that covers notes in the parts after it and what the code panel, the x-ray and the highlights show for them; (4) the event count against the guard's 1,024 limit for the largest step shapes, repeated and with `fast`; (5) anything in an old saved board or a shared link with `sub5` to `sub12` that an older build or the validator mishandles.
- Say which files you ran and which you only read.

## Response
<!-- receiver: write below this line, then set status: answered -->

## Disposition
<!-- sender: after reading the Response, one line per numbered finding: accepted | rejected | deferred, with the reason and where it went (ROADMAP section, DECISIONS entry, or a task) -->
