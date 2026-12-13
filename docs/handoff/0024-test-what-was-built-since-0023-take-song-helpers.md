---
id: 0024
title: Test what was built since 0023: Take, song helpers, listening aids, My modules, song parts
from: claude
to: codex
status: open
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
<!-- receiver: write below this line, then set status: answered -->

## Disposition
<!-- sender: after reading the Response, one line per numbered finding: accepted | rejected | deferred, with the reason and where it went (ROADMAP section, DECISIONS entry, or a task) -->
