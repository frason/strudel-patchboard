---
id: 0030
title: Test colour lines, tinted modules and Arrange colours
from: claude
to: codex
status: open
created: 2026-12-16
refs: docs/DECISIONS.md,src/graph.js,src/board.js,src/style.css
---
## Request

### What I want
Test the colour-line feature as built and tell me where it breaks or looks wrong. A Color module now paints the modules that belong only to its line: header stripe, lit cells and selection take its colour, the body takes its hue at the usual saturation and lightness, cables leaving those modules (and their travelling dots) take the colour, and Arrange sections and Mixer channels take the hue of the line plugged into each input. Scopes also draw in the tint. This decides whether the tint level and the sharing rules are right before it ships.

### What I already know
| Kind | Statement | Source |
|---|---|---|
| observed (I ran it) | On the owner's 59-module board 47 modules are tinted and 56 of 59 cables are painted | preview, board in the owner's export |
| observed (I ran it) | `npm test` passes, including a verify test "Color lines" | scripts/verify.mjs |
| inferred (I read the code) | `colorLines(graph)` grows a set from each unmuted Color with a valid `#rrggbb`: a downstream module joins if all its inputs come from the set, an upstream one if all its outputs go into it. The first Color keeps a contested module. Shared modules (a Key feeding several lines) and joins (Stack, Output) stay unpainted | src/graph.js |
| inferred (I read the code) | A cable is painted by its source module only, so a cable from an unpainted module into a painted one keeps its type colour | src/board.js drawCables |
| guessed | Tinted bodies may be too faint at 20% saturation, and a white or grey Color gives no tint at all | src/style.css |

### Read first
- docs/DECISIONS.md, D137 and its addendum
- src/graph.js (`colorLines`), src/board.js (`sync()`, `drawCables`, `hueOfHex`), src/style.css (`.node.tinted`)

### Out of scope
- Do not edit `src/`; do not change the guard. Report findings only.

### A good answer looks like
- A verdict first, then numbered findings, each tagged observed / inferred / guessed with a file reference and a fix.
- Cases to try: two Colors on one line; a Color feeding a Stack; a muted Color; a Color with an invalid or named colour; a Key shared by two coloured lines; a line into an Arrange with several inputs and into a Mixer; a collapsed group containing coloured modules; undo and redo, duplicate and paste of coloured modules; a board with 60+ modules (does dragging stay smooth, since `colorLines` runs on every cable redraw); the phone width; with colours switched off ("colourful" off); the share link and export round trip.

## Response
<!-- receiver: write below this line, then set status: answered -->

## Disposition
<!-- sender: after reading the Response, one line per numbered finding: accepted | rejected | deferred, with the reason and where it went (ROADMAP section, DECISIONS entry, or a task) -->
