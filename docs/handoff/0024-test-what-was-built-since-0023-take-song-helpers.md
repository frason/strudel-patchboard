---
id: 0024
title: Test what was built since 0023: Take, song helpers, listening aids, My modules, song parts
from: claude
to: codex
status: open
created: 2026-12-12
refs: docs/TEST-PLAN.md,docs/DECISIONS.md,src/macros.js,src/audition.js,src/mymodules.js,src/formparts.js,src/songbar.js,src/takedock.js,src/takeedit.js,src/takekey.js,src/validate.js,scripts/verify.mjs
---
## Request

### What I want
Run the new test sections **X13 to X18** in `docs/TEST-PLAN.md` against current `main`. They cover what was built since your last review (0023): the Take's playhead, Key, editor and length (D92, D93, D95), song helpers written out on import (D96), Solo and Song / Loop (D97), My modules (D98), dragging song parts (D99), and lesson links and smaller changes (D94 and after). This is a test and code review of the owner's own app. It decides what gets fixed before more of the roadmap is built. Order: **X14, X16, X17** first (they change what is played or saved), then X13, X15, X18. Stop with an honest partial report rather than thin coverage.

### What I already know
| Kind | Statement | Source |
|---|---|---|
| observed (I ran it) | Writing out song helpers checks the 80,000-character limit only after a pass has built its text: a 6,500-character input is refused in 0.06 s, a 25,000-character one in 3.7 s (450 MB), an 83,000-character one in 36 s (785 MB). Not fixed yet. Do not re-report it; do look for other ways an import can be made slow or large | `src/macros.js` `expandMacros`, a node probe with `stack(a,a,...)` as the helper body |
| observed (I ran it) | `npm test` passes; it has replay tests for helpers, listening aids, linked copies and song parts | `scripts/verify.mjs` |
| observed (I ran it, built-in Chromium browser) | My modules: save, add a copy, change one, update the other. Song parts: pointer drag, arrow keys, Undo, keep-length, a synthetic touch drag at 375 px | browser checks on 2026-12-12 |
| observed (I ran it) | The live site's bundle has "Save as module" | curl of the deployed bundle |
| not checked | Song parts: a real phone, dragging while music plays, the ordered case on screen, a watch-only room, the locked message on screen. Take editor: phone and Safari. MIDI port fix: the owner's real piano. Whether the rooms Worker was redeployed for D98 | - |
| inferred (I read the code) | `updateCopies` adds nodes without looking at the 400-module or 100-per-group limits that `cleanShape` applies to files | `src/mymodules.js`, `src/validate.js` |
| guessed | The list of modules that leave an Arrange's parts in place treats every `effect` and `view` module as steady, and one of them may not be | `src/formparts.js` `STEADY` |

### Read first
- `docs/TEST-PLAN.md`: "How to use", the sections X13 to X18, and Part D.
- `docs/DECISIONS.md` D92 to D99.
- The code named in `refs`, and the blocks in `scripts/verify.mjs` for these features.
- `AGENTS.md`: repository rules.

### Out of scope
- Do not edit `src/`, `worker/`, Functions or tests; report only. Scratch probes stay out of the commit.
- Do not propose Script mode. M3 (writing `register(...)`) and M4 are not built and are not part of this review.
- Local only: `npm run dev`, and `npm run rooms:dev` for the rooms rows. No requests to the deployed site, no deploys, no accounts, no audio downloads. Part A and Part B of the plan are not asked for again.

### A good answer looks like
- A verdict first: what must be fixed before more features, and what can wait.
- Findings ranked P1 (wrong sound or security), P2 (wrong display or lost work), P3 (polish), each with the smallest input that shows it, expected versus actual, file and line, tagged observed / inferred / guessed, and a recommendation.
- A table `ID | result | evidence` for every X13 to X18 row touched, and the IDs not done.
- Regression tests proposed as text.

## Response
<!-- receiver: write below this line, then set status: answered -->

## Disposition
<!-- sender: after reading the Response, one line per numbered finding: accepted | rejected | deferred, with the reason and where it went (ROADMAP section, DECISIONS entry, or a task) -->
