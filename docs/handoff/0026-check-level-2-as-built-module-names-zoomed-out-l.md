---
id: 0026
title: Check level 2 as built: module names, zoomed-out labels, add menu, zoom to selected
from: claude
to: codex
status: open
created: 2026-12-13
refs: docs/DECISIONS.md,src/naming.js,src/board.js,src/main.js,src/formmap.js,src/style.css
---
## Request

### What I want
Test level 2 (D103) as it is built, in the working tree, before the owner is asked to commit it. It names modules after what they play and adds zoomed-out labels, an ordered add menu, one module search and a "selected" zoom button. I want faults, not a design opinion. Earlier rounds judged pictures and a plan; this one judges the code that exists (`git diff -- src` and the new `src/naming.js`).

Give a result for **every** check below: `pass`, `fail` or `could not test`, with the evidence (the command and its output, or file:line). A check with no evidence counts as not done. `src/naming.js` is pure, so run it with `node` on graphs you build yourself instead of only reading it.

1. **Names after rewiring.** `instrumentFor`: a note source feeding one sound, two sounds, the same wave twice, a sampler, a mixer, an effect chain, a parameter or key cable, a muted or bypassed module, a cycle of cables. Say for each what is shown and whether it is true.
2. **Stale names.** `paintName` in `src/board.js` only repaints when the text changes, and `syncNode` is not called for every change. List every path that can change a name (rewire, undo, delete, key module, knob cable, group, collapse, code-panel edit, room update) and whether the header and the zoomed-out label follow it.
3. **Every summary against the module's real parameters** in `src/modules.js`: wrong parameter names, a value driven by a cable or a text expression stated as if fixed, `×undefined`, very long or empty text, other module types that should have a summary because two of them look alike.
4. **Song map lane names** (`voiceName`): parallel sources, a combine module, two lanes with one name, and whether a lane can be named after something that is not what it plays.
5. **Add menu and both searches.** Empty query, a query matching only a description, My modules, hidden modules, single-instance modules already on the board, Enter on the module list's first match.
6. **Zoom to selected.** Selection of one collapsed module, a module inside a folded group, a very tall module, Flow view, phone width.
7. **Zoomed-out labels** (`.n-far` in `src/style.css`): what they cover, whether jacks and controls still take clicks, collapsed modules, the delete button, `pointer-events`.

Then list the five checks you would have a person do by hand, as steps with the expected result.

### What I already know
| Kind | Statement | Source |
|---|---|---|
| observed (I ran it) | `npm test` and `npm run test:ui` passed when level 2 was built | the runs |
| observed (I ran it, headless Chrome 1440x900) | Lesson "song": headers show the summaries; feeding one melody into two instruments makes it show its notes instead of a sound; undo restores it | DOM text |
| observed (I ran it) | Zoomed-out labels of collapsed modules were clipped to nothing readable; fixed today in `src/style.css` (`.node.collapsed > .n-far`) | screenshot 1 is after the fix |
| observed (I ran it) | At 1100 px and narrower the top bar runs off the screen; the deployed build without levels 1 and 2 does the same, so it is not from this work | headless measurement of both |

The attached screenshots, in order: (1) zoomed out with two collapsed modules; (2) near view with long sound names; (3) a folded group; (4) 1000 px wide; (5) phone Flow view.

### Read first
- `AGENTS.md`, `docs/DECISIONS.md` (D102, D103), `git diff -- src`, `src/naming.js`

### Out of scope
- Do not edit any file and do not commit: you are running read-only. Put your whole answer in your final message, shaped like `docs/handoff/TEMPLATE-response.md` (verdict first, numbered findings tagged observed / inferred / guessed).
- No redesign, no new dependency, no Script mode. The guard stays.

### A good answer looks like
- A table of the seven checks with a result each, then findings ranked by severity with a reproduction and a small fix, then the five hand checks and what you did not test.

## Response
<!-- receiver: write below this line, then set status: answered -->

## Disposition
<!-- sender: after reading the Response, one line per numbered finding: accepted | rejected | deferred, with the reason and where it went (ROADMAP section, DECISIONS entry, or a task) -->
