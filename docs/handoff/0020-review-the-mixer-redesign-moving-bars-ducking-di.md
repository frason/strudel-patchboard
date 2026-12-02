---
id: 0020
title: Review the Mixer redesign, moving bars, ducking display and the Safari audio wake-up
from: claude
to: codex
status: open
created: 2026-12-01
refs: src/mixer.js,src/engine.js,src/graph.js
---
## Request

### What I want
Review four small changes made in one session, and try to break them: (1) the Mixer layout (input jacks in a numbered column on the left edge, half on the module like every other input; no empty top row), (2) editable input names, (3) bars that move with played notes plus a pump trace under each bar, (4) the Duck dip shown on the Mixer, and (5) a fix for silent audio in Safari after the computer sleeps. Decision it feeds: whether to keep the moving bars as an event-driven picture or to measure real per-input level (which would need `.analyze()` in the compiled code).

### What I already know
| Kind | Statement | Source |
|---|---|---|
| observed (I ran it) | `npm test` passes, 926 ok | `npm test` |
| observed | In the browser pane with the Duck lesson plus a Mixer, playing: the strip bar and the dip band changed every frame; the dip was about 75% right after each kick and back to 0 within 0.16 s; the pump trace canvas filled (1103 lit pixels) | browser pane, `window.__app` |
| observed | Mixer jack centres are 0 px from the module's left edge, the Duck's own input jack is 1 px; I then moved the Mixer by 1 px (not re-measured) | browser pane |
| inferred | Bars come from `engine.onHap` events walked down the cables to Mixer inputs, level = gain x velocity; they are not measured audio, and pan, effects and the fader only scale the drawing | `src/main.js` (onHap handler), `src/mixer.js` (`hit`, `frame`) |
| inferred | A Duck's trigger event dips every strip that carries its output and every strip of a Mixer feeding its "ducked" input | `src/graph.js` `duckStrips` |
| inferred | Strudel's `initAudio` has `if ((!audioCtx) instanceof OfflineAudioContext) await audioCtx.resume()`, which is never true, so nothing resumed a suspended or Safari-`interrupted` context | `node_modules/superdough/superdough.mjs` line ~291 |
| guessed | The silence the owner saw in Safari after sleep was an `interrupted` context; I could not reproduce it | owner's diagnostics text only |
| not checked | Touch, phone layout, Safari and Firefox, a cable dragged by hand to a strip jack, a Mixer inside a group or Flow mode, a collapsed Mixer with cables, rooms with a Mixer, and the real Safari sleep case | - |

### Read first
- `src/mixer.js` (whole file; the animation block `level`, `dip`, `frame`, `drawPump`)
- `src/main.js` `engine.onHap` handler (search `mixerHit`) and `src/graph.js` `duckStrips`
- `src/board.js`: `mixerOpen`, `jackFor`, `mixerHit`, `mixerDuck`
- `src/engine.js`: `wake()` and its use in `start()`, plus the `visibilitychange` listener
- `src/validate.js` mixer strips (`label`), `docs/DECISIONS.md` D75 and its two addenda

### Out of scope
- Do not edit `src/` (a prototype stays on a branch). Do not propose Script mode. No changes to the compiled code were made, none are wanted here.

### A good answer looks like
- A ranked list of findings, each tagged observed / inferred / guessed, with file and line.
- Specifically: (a) anything that makes a collapsed Mixer, a Mixer in a group, Flow mode, undo or rooms lose cables or labels; (b) cases where a hit or a duck is shown on the wrong strip or never stops animating (leaks of `requestAnimationFrame`); (c) whether `wake()` can hang, double-resume or fight the existing `warm()`/keep-alive code; (d) whether the picture can mislead (a muted or soloed strip, a Duck with a wired depth).

## Response
<!-- receiver: write below this line, then set status: answered -->

## Disposition
<!-- sender: after reading the Response, one line per numbered finding: accepted | rejected | deferred, with the reason and where it went (ROADMAP section, DECISIONS entry, or a task) -->
