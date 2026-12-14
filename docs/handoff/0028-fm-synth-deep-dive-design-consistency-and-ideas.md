---
id: 0028
title: FM synth deep dive: design, consistency and ideas
from: claude
to: codex
status: ingested
created: 2026-12-13
refs: src/modules.js,src/fmdiagram.js,src/board.js,src/compile.js,docs/DECISIONS.md
---
## Request

### What I want
The owner believes the FM module is very different from every other module and wants it looked at on its own: what differs, whether each difference earns its place, and what you would change. Judge it as a learner who has never met FM, and as someone who knows FM synthesis well. Then check that what it shows and says is true: run the compiler and, where you can, Strudel itself.

Answer all of these:
1. Every way FM differs from the other effect modules (layout, controls, words, size, tabs, presets, colours, gestures), and for each: keep, change or drop, with the reason.
2. The three views (bars, tune, routes) plus the knobs, the number grid, the algorithms window, presets and "Read more": what duplicates what, which should be the default, which could go.
3. Vocabulary: shaker, modulator, operator, index, harmonic, FM, FMH, FM11, op 1 into op 2 ... list every name each thing has, then propose one.
4. Is the sound engine side right? `FM_PRESETS`, `FM_ALGORITHMS`, `fmShape`, the feedback and route parameters, envelopes per operator, waves: anything wrong, unreachable, silently ignored, or drawn differently from what plays.
5. Where FM belongs: an effect after an Instrument (as now), part of the Instrument, or its own sound source. What Strudel actually allows.
6. Editing on a phone, with a mouse, with the keyboard only, and by someone who cannot see colour.
7. What is missing that would make it a good instrument to learn FM on.
8. Your proposed design: describe one screen, top to bottom, concretely enough for me to mock up (what is visible at first, what is behind a click, the labels word for word). Say which parts are small changes and which are a rebuild.

### What I already know
| Kind | Statement | Source |
|---|---|---|
| observed | Screenshots: default, everything opened, a preset in bars view, tune view, routes view, algorithms window, phone, "Read more" | docs/ux/modules/fm*.jpg |
| observed | 41 settings; `fold` hides most; presets and algorithm shapes exist | src/modules.js |
| observed | On a 390x844 phone the FM module is taller than the screen and its two knobs are below the fold | docs/ux/modules/fm-phone.jpg |
| observed | The owner prefers refinements over redesigns, but invited ideas for this module | owner |

### Read first
- `AGENTS.md`, `src/fmdiagram.js`, the `fm` entry in `src/modules.js`, the FM parts of `src/board.js` and `src/compile.js`, `docs/DECISIONS.md` (search FM)

### Out of scope
- Do not edit any file and do not commit: you are running read-only. Put the whole answer in your final message, shaped like `docs/handoff/TEMPLATE-response.md`.
- The guard stays; no Script mode; no new dependency or framework.

### A good answer looks like
- A verdict, a table of the differences with keep/change/drop, numbered findings tagged observed / inferred / guessed with `file:line` or command output, the proposed screen, and what you did not check.

## Response
<!-- receiver: write below this line, then set status: answered -->

Verdict: **Keep FM’s capabilities and its separate module for now, but simplify the editor and fix fidelity problems before expanding it.** Its complexity earns a routing diagram, presets and per-modulator envelopes; it does not earn three competing editing systems, inconsistent terminology, or pictures that imply they show the actual sound. Confidence is high in the compiler, import and source-level findings below; audible behavior and live browser interaction remain unverified.

Reviewed the supplied screenshots and repository at `1595ca9`. No files were edited or committed.

### Findings

1. **Import can introduce modulation that was absent** [observed] — [src/importer.js:745](/Users/frason/Developer/Strudel_Board/src/importer.js:745), [src/modules.js:667](/Users/frason/Developer/Strudel_Board/src/modules.js:667), [src/compile.js:255](/Users/frason/Developer/Strudel_Board/src/compile.js:255)

   - What: Importing a secondary route or a ratio without `.fm()` gives the FM module its default `index: 1.5`. The compiler then writes that unintended route.
   - Evidence: Evaluated the original and recompiled code in real Strudel, with guard checks before evaluation:

     | Original suffix after `note("c3").s("sine")` | Original FM event fields | After import and compile |
     |---|---|---|
     | `.fm20(2)` | `fmi20: 2` | Adds `fmi: 1.5, fmh: 1` |
     | `.fmh(2)` | `fmh: 2` | Adds `fmi: 1.5` |

     Both imports reported **zero skipped calls**. In the first case, another modulator reaches the carrier. In the second, previously inactive FM becomes active.

   - Recommendation: **Fix.** An imported module must start from Strudel’s effective defaults, separately from the friendly defaults used when adding a new module. Add real-Strudel replay coverage for route-only and ratio-only patches.

2. **Import changes or removes valid FM envelopes** [observed] — [src/importer.js:745](/Users/frason/Developer/Strudel_Board/src/importer.js:745), [src/compile.js:272](/Users/frason/Developer/Strudel_Board/src/compile.js:272), [superdough/helpers.mjs:167](/Users/frason/Developer/Strudel_Board/node_modules/superdough/helpers.mjs:167)

   - What: Missing envelope stages acquire Patchboard defaults instead of Strudel defaults. For modulators 2–4, a decay-only envelope can disappear completely.
   - Evidence: Real Strudel event queries, followed by the installed engine’s `getADSRValues()`:

     | Original FM calls | Original effective behavior | After import and compile |
     |---|---|---|
     | `.fm(3).fmdecay(0.2)` | Sustain defaults to `0.001` | Sustain becomes `0.4` |
     | `.fm(3).fmattack(0.5)` | Attack-only envelope | Adds decay `0.4`, sustain `0.4` |
     | `.fm(3).fmsustain(0.2)` | Decay defaults to `0.001 s` | Decay becomes `0.4 s` |
     | `.fm(3).fm2(1).fmdecay2(0.12)` | Modulator 2 decays toward its low default sustain | `.fmdecay2()` disappears; modulator 2 has **no envelope** |

     These also reported zero skipped calls.

   - Why: The compiler enables an envelope only when sustain differs from 1 or attack exceeds 0. Importing `decay2` leaves the module’s default `sustain2: 1`, so the envelope is omitted.
   - Recommendation: **Fix independently of the UI redesign.** Preserve the distinction between an absent envelope and an explicitly supplied envelope, including engine defaults for omitted stages. Cover every modulator, partial ADSR specifications, and a carrier with a long release.

3. **The displayed envelope does not match the engine’s envelope** [observed] — [src/fmsignals.js:22](/Users/frason/Developer/Strudel_Board/src/fmsignals.js:22), [src/fmpicture.js:168](/Users/frason/Developer/Strudel_Board/src/fmpicture.js:168), [superdough/helpers.mjs:446](/Users/frason/Developer/Strudel_Board/node_modules/superdough/helpers.mjs:446)

   - What: The picture uses linear stages, an artificial hold duration and a fixed `0.2 s` release. The installed engine defaults to exponential FM envelopes, a minimum `0.001 s` attack, and `0.01 s` release.
   - Evidence: Called the **real installed `applyFM()`**, supplying recording stand-ins for Web Audio nodes. With decay `0.4`, sustain `0`, duration `2`, it scheduled:

     ```text
     set 0.001 at 0
     exponential ramp to 1 at 0.001
     exponential ramp to approximately 0.001 at 0.401
     release ends at 2.01
     ```

     At `0.201 s`, the picture’s `fmEnv()` returns approximately `0.4975`; the scheduled exponential ramp is approximately `0.0316`.

   - Why: This is a substantial teaching error: the displayed halfway point suggests roughly half the modulation remains.
   - Recommendation: **Draw the engine’s actual envelope rules.** Show whether time is schematic or measured, and label the nonlinear time axis if retained. Do not silently switch playback to linear merely to fit the picture; that would change existing sounds.

4. **The waveform pictures are illustrations, with several concrete inaccuracies** [inferred; zero-ratio case observed] — [src/fmpicture.js:133](/Users/frason/Developer/Strudel_Board/src/fmpicture.js:133), [src/fmpicture.js:193](/Users/frason/Developer/Strudel_Board/src/fmpicture.js:193), [src/fmdiagram.js:224](/Users/frason/Developer/Strudel_Board/src/fmdiagram.js:224), [src/fmdiagram.js:308](/Users/frason/Developer/Strudel_Board/src/fmdiagram.js:308), [src/modules.js:1139](/Users/frason/Developer/Strudel_Board/src/modules.js:1139)

   - What:
     - Bars always simulate a **sine carrier**, regardless of the connected Instrument.
     - Routes draws a sine glyph inside every disc, ignoring its selected waveform.
     - The horizontal preview approximates supersaw as sawtooth and pulse as square. Unknown sounds fall back to sine.
     - Carrier discovery follows only the first upstream path, for at most eight hops. It cannot represent mixed carriers or every sound-changing module.
     - The animated envelope dot follows a fabricated repeating note, not the playing pattern.
     - The wave is pinched, rescaled and sometimes width-clamped for presentation. Its width is not a measured modulation signal.
     - Both simulators treat ratio `0` as `1` through `Number(value) || 1`.

   - Evidence: An imported ratio of zero survives into Strudel. The real `applyFM()` creates a zero-frequency modulator, while `fmShape({harm: 0})` is identical to its ratio-1 preview.
   - Recommendation: **Keep one optional illustration, labelled “Signal illustration”.** Correct known waveform/carrier errors and display “Preview unavailable for this source” when necessary. Reserve “what you hear” and oscilloscope claims for an actual audio-derived display.

5. **Feedback parameters are mapped correctly; their audio and simulation equivalence are not established** [observed / inferred] — [src/fmdiagram.js:15](/Users/frason/Developer/Strudel_Board/src/fmdiagram.js:15), [src/fmsignals.js:47](/Users/frason/Developer/Strudel_Board/src/fmsignals.js:47), [superdough/helpers.mjs:414](/Users/frason/Developer/Strudel_Board/node_modules/superdough/helpers.mjs:414)

   - Observed: `.fm11()`–`.fm44()` reach `fmi11`–`fmi44`. The real `applyFM()` builds self-connections through gains scaled by the modulator’s frequency.
   - Inferred: The engine takes feedback from the modulator’s **enveloped output**. `fmSignals()` applies the envelope to outgoing routes but omits it from its feedback calculation.
   - Inferred: The preview implements feedback using previous simulation samples. The engine creates Web Audio graph cycles without an explicit delay. The Web Audio specification has particular cycle-processing rules; this requires a browser render, not just a successful event query. [Web Audio rendering rules](https://webaudio.github.io/web-audio-api/#rendering-loop)
   - Recommendation: **Retain the controls, but verify them acoustically and numerically before making strong teaching claims.** Render feedback off/on, several feedback amounts, and a two-modulator cycle at multiple pitches and sample rates. I have not established that feedback is inaudible or broken in Chrome.

6. **Pictures can disagree with wired controls and with preceding FM modules** [observed / inferred] — [src/board.js:2278](/Users/frason/Developer/Strudel_Board/src/board.js:2278), [src/board.js:2351](/Users/frason/Developer/Strudel_Board/src/board.js:2351), [src/compile.js:250](/Users/frason/Developer/Strudel_Board/src/compile.js:250)

   - Observed: A module storing `index: 1.5`, driven by a Slider at 7, compiles to `.fm(slider(7, 0, 16))`.
   - Inferred: The ordinary knob shows the driven value and disables editing. The FM pictures still receive `node.params`, show the stored 1.5, and allow editing it. For a Slider or Wave, these edits can have no audible effect. A multiplying Macro introduces a different meaning: the stored value is its base.
   - Observed: Two serial FM modules do not represent independent synthesis stages. A second module at ordinary defaults leaves the first module’s `.fm2(4)`, `.fmh2(3)`, `.fm11(0.2)` and `.fmwave("square")` in the final event.
   - Why: Most default values are omitted from compilation, so upstream settings remain. The second picture does not show that inherited configuration.
   - Recommendation: **Make driven and inherited settings explicit.** Match the existing knob’s handling of cables throughout the picture. Explain or detect serial FM modules; do not blindly emit reset calls without considering import semantics.

7. **The views disagree about routing, activity and modulator count** [observed / inferred] — [src/fmdiagram.js:133](/Users/frason/Developer/Strudel_Board/src/fmdiagram.js:133), [src/fmdiagram.js:220](/Users/frason/Developer/Strudel_Board/src/fmdiagram.js:220), [src/fmsignals.js:9](/Users/frason/Developer/Strudel_Board/src/fmsignals.js:9), [src/board.js:625](/Users/frason/Developer/Strudel_Board/src/board.js:625)

   - What:
     - Tune always lays out the chain `4 → 3 → 2 → 1 → carrier`. Other connections become an “extra routes” notice.
     - Bars draws actual links, but threads one wave through a vertical ordering that can imply a serial chain even for parallel branches.
     - Routes treats having an incoming or outgoing connection as “active”, without establishing a path to the carrier.
     - The fold summary counts chain indexes, rather than contributing modulators.

   - Evidence from running the helpers:

     | Algorithm | Contributing modulators | Fold summary count |
     |---|---:|---:|
     | Two stacks | 4 | 3 |
     | Three into one | 4 | 2 |
     | Y shape | 4 | 3 |
     | All shake the note | 3 | 1 |

     With `index: 0, index2: 2`, the sound-connected rows are only `[carrier]`, but the summary counts two modulators.

   - Recommendation: **Use one graph analysis everywhere.** Distinguish “connected”, “reaches Carrier”, and “currently contributing”. For branching patches, show the real routing diagram rather than a simplified chain. Change “All shake the note” to “Three parallel modulators”, or actually include all four.

8. **Selection and gestures have inconsistent meanings; two-axis drags fragment Undo** [observed / inferred] — [src/fmpicture.js:81](/Users/frason/Developer/Strudel_Board/src/fmpicture.js:81), [src/fmpicture.js:108](/Users/frason/Developer/Strudel_Board/src/fmpicture.js:108), [src/fmdiagram.js:84](/Users/frason/Developer/Strudel_Board/src/fmdiagram.js:84), [src/main.js:711](/Users/frason/Developer/Strudel_Board/src/main.js:711), [src/store.js:66](/Users/frason/Developer/Strudel_Board/src/store.js:66)

   - What:
     - Selecting a numbered modulator changes the envelope and waveform editor. The two main knobs continue to edit modulator 1.
     - Bars changes amount horizontally; Tune and Routes change it vertically.
     - Tune’s disc uses a linear amount adjustment, while its amount arc uses a cubic adjustment.
     - Bars refuses to lower a route below `0.1`; knobs and the routing grid allow zero.
     - Ratio dragging snaps increasingly coarsely: quarters, halves, then whole numbers. An imported ratio such as `1.06` cannot be maintained through normal dragging.
     - Feedback can traverse its entire range in only eight drawing units when dragging the Bars ring.
     - Tapping an unused Tune disc creates amount 4; tapping its amount arc creates 1.5; creating a route sets 4.
     - A route-disc tap toggles feedback, although nearby prose can read as toggling the modulator itself.
     - The shared Tune/Routes drag handler treats `pointercancel` as an ordinary end, potentially invoking its tap action.

   - Observed Undo result: Reproduced two decay/sustain drag updates through the real store. One Undo left `{decay: 0.6, sustain: 0.5}`; **three more Undo operations** were needed to restore the initial state.
   - Recommendation: **One selected-modulator inspector, explicit target labels, consistent increments, and one transaction per gesture.** Keep direct manipulation as an optional shortcut. Add numeric entry and a fine-adjustment modifier. Selection must not unexpectedly enable feedback or remove a route.

9. **The default editor loses keyboard access that the older envelope editor already had** [inferred] — [src/fmpicture.js:36](/Users/frason/Developer/Strudel_Board/src/fmpicture.js:36), [src/fmpicture.js:155](/Users/frason/Developer/Strudel_Board/src/fmpicture.js:155), [src/fmdiagram.js:333](/Users/frason/Developer/Strudel_Board/src/fmdiagram.js:333), [src/board.js:1785](/Users/frason/Developer/Strudel_Board/src/board.js:1785)

   - What:
     - Bars handles and the replacement envelope handles have no keyboard handlers or focusable slider semantics.
     - This replacement envelope appears in **all three views**. Switching tabs therefore does not recover keyboard access to attack or modulators 2–4’s decay/sustain.
     - The original generic envelope, which has keyboard handling and larger hit targets, is built and then hidden.
     - Tune and Routes provide useful keyboard support, and the number grid can create routes, but some slider roles represent two-dimensional controls or feedback toggles.
     - Tab buttons lack the complete tab/panel keyboard arrangement. Selection buttons and wave choices mainly expose visual classes instead of selected-state attributes.
     - The algorithm picker uses an independent popup implementation, outside the newer shared Escape/focus-return handling. “Read more” also has weak focus management.

   - Recommendation: **Treat this as a functional defect.** Restore complete keyboard-editable fields before removing any existing knobs. Reuse shared focus/overlay behavior and expose selection, value, units and target in accessible names.

10. **Presets and algorithms are useful, but their scope is poorly communicated** [inferred] — [src/main.js:863](/Users/frason/Developer/Strudel_Board/src/main.js:863), [src/main.js:929](/Users/frason/Developer/Strudel_Board/src/main.js:929), [src/fmdiagram.js:263](/Users/frason/Developer/Strudel_Board/src/fmdiagram.js:263)

   - What:
     - Presets reset FM parameters, but leave the Instrument, its amplitude envelope, incoming control cables and upstream FM settings.
     - The preset selector immediately returns to “pick a sound…”, losing the useful identity of what was loaded.
     - Algorithms replace both connections **and their amounts**. They retain ratios, feedback, waves and envelopes.
     - Algorithm recognition considers only non-feedback connection topology. A highlighted algorithm does not mean its original amounts or feedback state are restored.
     - “All shake the note” uses three modulators, while the editor presents four.
   - Recommendation: **Keep both.** Call the first “FM preset”, show its name or “Custom”, and state its scope. Put “Algorithm” inside Routing and explain “Replaces connections and amounts; keeps ratios, waveforms and envelopes.” Preserve the existing single-step Undo.

11. **The language teaches several misleading rules** [inferred] — [src/modules.js:655](/Users/frason/Developer/Strudel_Board/src/modules.js:655), [src/fmdiagram.js:299](/Users/frason/Developer/Strudel_Board/src/fmdiagram.js:299), [src/starters.js:246](/Users/frason/Developer/Strudel_Board/src/starters.js:246)

   - What:
     - “Shaker” competes with modulator, operator, disc, bar and wave. In a music app it can also suggest a percussion instrument.
     - “Harmonic” is actually a frequency ratio. Non-integer ratios are not automatically unmusical or non-periodic; simple ratios such as 3:2 can be consonant.
     - “Index 0 is a pure sine” requires a sine carrier and no other active path to it.
     - Amount often increases spectral complexity, but “more always means brighter” is not a dependable rule for arbitrary routing.
     - The electric-piano preset’s second modulator feeds the first; it is not a separate audible tine mixed with a body.
     - There are four modulators **plus a carrier**: up to five oscillators/operators. This is not a conventional four-operator FM instrument.
     - “Four modulators, two views” is stale; there are three views.
     - Existing lessons still instruct users to drag discs or tap a dashed “+”, despite Bars now being the default.

   - Recommendation: **Standardize on the vocabulary in Q3.** Keep the accessible “very fast pitch wobble” explanation, then teach the real terms once. Update lessons and “Read more” together.

12. **The supported compiler path is sound at the event level, within a deliberate subset of Strudel** [observed / inferred] — [src/modules.js:666](/Users/frason/Developer/Strudel_Board/src/modules.js:666), [scripts/verify.mjs:684](/Users/frason/Developer/Strudel_Board/scripts/verify.mjs:684), [superdough/helpers.mjs:420](/Users/frason/Developer/Strudel_Board/node_modules/superdough/helpers.mjs:420)

   - Observed:
     - `npm test` exited **0**, with **1,156 `ok` lines**.
     - All six presets produced their specified FM event values.
     - All eight algorithms produced their specified connections and amounts.
     - **40/40 audio-setting mappings** passed focused compiler/Strudel checks when relevant conditions were enabled.
     - All six presets and eight algorithms survived an FM-event round trip: **14/14 passed**.
     - There are 41 stored settings: **40 audio settings and one view setting**, `envop`. Two controls are initially exposed, 12 are folded and 27 hidden.
   - Inferred: Route direction and frequency scaling agree with the engine: a route scales its source modulator’s output by its amount and source frequency. Ratios are relative to the carrier’s base frequency, not the next modulator in a chain.
   - Limitation: Initially testing decay2–4 alone produced no calls because sustain remained 1 and attack 0. With a shaped envelope enabled, those mappings passed. That omission is reasonable for a newly authored steady setting; it causes finding 2 when import mistakes a real decay-only envelope for one.
   - Recommendation: **Keep the existing graph/compiler approach and add targeted missing tests.** Passing event tests must be described as event verification, rather than proof that a sound or waveform is correct.

13. **FM deserves a richer editor, but its current height and duplication do not earn their place** [observed / inferred] — supplied screenshots, [src/board.js:1485](/Users/frason/Developer/Strudel_Board/src/board.js:1485), [src/fmdiagram.js:327](/Users/frason/Developer/Strudel_Board/src/fmdiagram.js:327), [docs/DECISIONS.md:652](/Users/frason/Developer/Strudel_Board/docs/DECISIONS.md:652)

   - Observed: The phone screenshot puts substantial explanatory text ahead of the ordinary knobs; the knobs are below the first screen. Tune is particularly tall because it stacks a diagram, waveform, explanation, selector, envelope and ordinary controls.
   - Inferred: Other effects also have illustrations, envelopes, presets or specialized controls. FM’s exceptional feature is the **number of overlapping editing systems**, not merely having a picture.
   - Recommendation: **Adopt the screen in Q8 incrementally.** Preserve the module shell, routing model, presets and envelope editing. Remove duplicate teaching text and Tune once its useful controls have replacements. This follows the owner’s preference for refinements.

### Answers to the numbered questions

**Q1. Every material difference from the other effect modules, and whether it earns its place**

The shared baseline matters: FM already uses the ordinary module header, sound ports, bypass, knobs, number jacks, settings fold, About fold, undo/store and compiler. Those should remain. Raw Strudel labels such as `FMH` come from the shared knob-label policy, so that particular problem is not unique to FM.

| Difference | Keep / change / drop | Reason |
|---|---|---|
| 40 audio settings rather than the usual few | **Keep capability; change presentation** | Multiple modulators require more state. One selected-modulator editor can expose it progressively. |
| Four separately identifiable modulators | **Keep** | Necessary for understanding and editing relationships. Number them everywhere. |
| Three picture tabs | **Drop Tune after replacement** | It duplicates controls and only represents a chain. |
| Editable picture rather than the passive pictures on many effects | **Keep as a shortcut** | Direct manipulation helps when its meaning is clear; it must have conventional alternatives. |
| Bars as a novel visual metaphor | **Change** | Useful for a simple chain, but width-as-pitch and one threaded wave need explanation and become misleading for branches. |
| Full routing graph | **Keep, advanced** | This represents a real capability that knobs alone cannot explain. |
| Routing number matrix | **Keep, folded** | Valuable for precise, keyboard-accessible routing. |
| Preset selector | **Keep; show current state** | Strong starting point for both learners and experts. Harmonics already demonstrates that effect presets can fit the app. |
| Separate algorithm picker | **Keep under Routing** | Topology presets differ meaningfully from complete FM parameter presets. |
| Two permanent knobs plus twelve folded knobs | **Change** | They duplicate graph controls and are disconnected from selected-modulator context. |
| Hidden envelope parameters edited only by dragging | **Change urgently** | Keyboard users cannot reach essential controls. |
| Four waveform choices per modulator | **Keep, contextual** | Real engine capability; use named choices and correct the glyphs. |
| Modulator colours plus a carrier colour and feedback orange | **Keep as reinforcement** | Identity benefits from colour, but number, label and shape must carry the meaning. |
| Both coloured amount arcs and orange feedback arcs | **Simplify** | Too many rings require a legend; selected numeric controls are clearer. |
| Different drag directions and sensitivities between views | **Change** | Expertise in one view does not transfer reliably to another. |
| Tap-to-toggle-feedback and tap-to-delete-route | **Drop as default tap actions** | Taps should select. Put mutation behind labelled controls or deliberate removal. |
| Animated illustrative wave and envelope cursor | **Keep optionally; relabel** | They can teach relationships, but currently imply a connection to actual playback that does not exist. |
| Always-visible long instruction paragraphs | **Drop from the main editing flow** | They push working controls away and repeat About/Read more. |
| “Read more” article | **Keep; revise** | FM needs deeper explanation. The common help mechanism can host it. |
| Large, changing vertical footprint | **Change** | Put sound controls and the selected envelope first; fold illustrations and advanced routing on a phone. |
| Specialized source compatibility | **Keep explicit** | FM modifies oscillator synthesis. Samples and many instrument implementations do not consume these parameters. |
| Code-oriented knob labels | **Change deliberately** | Shared policy, but especially costly here because `FM11` is otherwise unexplained. Keep code names in secondary help. |
| Special popup/focus behavior | **Drop the separate implementation** | Use the app’s shared overlay conventions. |
| Six number-input jacks, concentrated on modulators 1 and 2 | **Make the limitation explicit; expand later if needed** | The asymmetry is hard to predict. Envelopes, later modulators and extra routes lack equivalent modulation inputs. |

**Q2. What duplicates what, which should be default, and what could go**

Use **Sound** as the default: the useful parts of Bars, with selected-modulator controls and an envelope ahead of explanatory material. Use **Routing** for topology work.

| Surface | Unique value | Decision |
|---|---|---|
| Bars | Compact illustration of a simple modulation chain | Retain as an optional illustration in Sound; correct its claims and controls. |
| Tune | Ratio-position scale and two-axis editing | Retire once ratio, amount and feedback are available in the selected-modulator inspector. |
| Routes | Actual connection topology | Retain for advanced editing and automatically show it when choosing a branching algorithm. |
| Ordinary knobs | Familiar, keyboard-operable controls; cable attachment | Retain their behavior, move it into selected-modulator context. |
| Number grid | Exact routing and non-drag route creation | Retain under “Routing matrix”. |
| Algorithms | Quick connection arrangements | Retain inside Routing. |
| Presets | Coherent FM starting settings | Retain near the top. |
| Read more | Explanations and guided experiments | Retain; remove duplicated main-panel paragraphs. |

The waveform preview and Bars’ moving wave also duplicate the teaching role of showing the resulting signal. Neither currently justifies being treated as a measurement. One optional illustration is sufficient until an actual scope is provided.

Do not remove the number grid or knobs before the replacement has complete keyboard and precise numeric operation.

**Q3. Vocabulary: current names and one proposed label**

| Thing | Names currently used | Proposed visible label |
|---|---|---|
| Whole module | FM, FM synthesis, Frequency modulation; categorized as effect/Movement | **FM**, with subtitle “Frequency modulation” |
| Numbered oscillator | shaker, modulator, operator, op, disc, bar, wave; “1”–“4” | **Modulator 1**, etc. |
| Audible oscillator | carrier, note, note you hear, bottom bar, box | **Carrier** |
| Modulator frequency relative to the carrier | harmonic, harmonicity, pitch, × value; `harm`, `FMH`, `FMH2`… | **Ratio** |
| Modulation depth on a connection | index, index 2, how hard, strength, brightness, arrow number; `FM`, `FM2`… | **Amount** |
| Self-modulation | feedback, fb, orange ring, orange arc; `FB1`, `FM11`… | **Feedback** |
| Connection | route, arrow, arm, link, “op 1 into op 2”, “shakes”; `r12`, `fm12` | **Modulator 1 → Modulator 2** |
| Connection to the audible oscillator | into note, shakes the note; `index`, `fm`, `r20`, `fm20`… | **Modulator 2 → Carrier**, etc. |
| Time-varying modulator output | envelope, brightness envelope, envelope of, shaped/steady | **Modulation envelope** |
| Stages | attack/top corner/first dot; decay/second corner; sustain/held level | **Attack**, **Decay**, **Sustain**, with seconds/percent |
| Oscillator shape | wave, wave of 1, wave the shaker plays; `owave`, `fmwave` | **Waveform** |
| Connection arrangement | algorithm, who shakes whom, shape, stack | **Algorithm** |
| Numeric route editor | number grid, matrix, from ↓ into → | **Routing matrix**, with “From” and “To” |
| Inactive state | off, dashed, ghost, unused, nothing connected, index 0 | **No route to Carrier**, when that is the actual condition |

Teach the technical terms in a short glossary:

> “A modulator changes another oscillator’s frequency. Its Amount is the modulation index. Its Ratio sets its frequency relative to the Carrier, the oscillator you hear.”

“Operator” can remain in the glossary as the general synthesis term, but should not alternate with “modulator” throughout the controls.

Keep API names available in tooltips and code explanations:

- Amount, Modulator 1 → Carrier: `.fm()`
- Amount, Modulator 2 → Modulator 1: `.fm2()`
- Amount, Modulator 1 → Modulator 2: `.fm12()`
- Ratio of Modulator 2: `.fmh2()`
- Feedback of Modulator 1: `.fm11()`

The destination belongs in an amount control’s label: there is no single universal “index of modulator 2” once it sends to several targets.

**Q4. Is the sound-engine side right?**

**The main parameter mappings are right; import defaults, visual truthfulness and contextual state need work.**

| Area | Assessment |
|---|---|
| `FM_PRESETS` | All six use supported parameters and produce their specified events. Their instrument names are plausible starting-point descriptions, not verified acoustic matches. |
| `FM_ALGORITHMS` | All eight compile to the intended routes. “Two stacks” converges on one carrier; it is not two independently audible carrier voices. |
| Route direction | Correct: source modulator → destination oscillator. |
| Ratio interpretation | Correct in the engine: each modulator’s frequency is relative to the carrier base frequency. |
| Route amount scaling | Correct in the inspected engine wiring: amount × source frequency. |
| Feedback mappings | Correct at event and connection-construction levels. Rendering and the preview’s feedback model remain unverified/mismatched. |
| Per-modulator envelopes | Supported. Compiler mapping works for fully specified supported states; partial-envelope import is defective. |
| Waveforms | Sine, triangle, sawtooth and square reach the corresponding modulator fields. Routes’ glyphs are wrong for three of them. |
| `fmShape` / `fmSignals` | Useful approximate synthesis illustrations. They do not reproduce the full audio graph, scheduling, envelopes, carrier context or browser oscillator implementation. |
| Decay with sustain 1 and attack 0 | Intentionally omitted by the compiler. Changing decay alone then has no held-note effect; the UI should communicate that. |
| Disconnected routes | Parameters can exist and engine nodes can be constructed without a path to the carrier. “Configured” does not imply audible. |
| Multiple FM modules | Their event properties combine/override; they are not separate audio processors in series. |
| Sample/recorded instruments | The standard sample playback path does not apply this oscillator FM. Existing warnings are valuable. |
| Unsupported range/features | A deliberate subset, but should be documented instead of presented as the whole of FM synthesis. |

The installed engine supports up to **eight modulators**, individual FM release times and envelope curves, and additional modulator wave types including noise. The app exposes four modulators, four periodic waves, no FM release control and no curve selector. The official reference also documents these broader capabilities. [Strudel reference](https://strudel.cc/reference/#fmwave)

Those omissions do not justify expanding the initial screen. The most useful expert additions would be exact ratio entry, consistent modulation inputs, explicit envelope semantics and release/curve support when the compiler/importer/guard can preserve them.

**Q5. Where does FM belong?**

**In the current product: keep it after Instrument, but describe it as an oscillator-synthesis control.**

Strudel applies FM settings to the event used to construct the oscillator. It does not take an already rendered Instrument signal and run an independent FM audio effect on it. This also explains why serial FM modules inherit/override settings.

For basic oscillator sounds, FM is applied during oscillator construction; supersaw and pulse have their own FM integration. Strudel can also play a note pattern with FM without an explicit `.s()` call because its audio defaults supply a sound—triangle in the installed engine. That does not make FM itself a sound generator. See [superdough/synth.mjs:537](/Users/frason/Developer/Strudel_Board/node_modules/superdough/synth.mjs:537) and [superdough/superdough.mjs:180](/Users/frason/Developer/Strudel_Board/node_modules/superdough/superdough.mjs:180).

| Placement | Judgment |
|---|---|
| Separate module after Instrument | **Best near-term choice.** Preserves boards, import, cable conventions and discoverability. Add carrier/source context. |
| Part of Instrument | **Best eventual conceptual home.** Makes carrier waveform, amplitude envelope and modulation settings available together. Requires a larger interaction and migration design. |
| Own sound source | Reasonable only as a complete **FM Instrument** with notes input, carrier choice and amplitude envelope. It would be a new product abstraction. |

For a quicker learner-friendly entry point, offer a ready-made group containing Note Pattern → sine Instrument → FM. Existing grouped-module machinery makes that more practical than inventing a new engine or node type.

**Q6. Phone, mouse, keyboard and colour-independent use**

| User/input | Current assessment | Required refinement |
|---|---|---|
| Phone | Screenshot confirms excessive height. Bars’ whole SVG disables touch scrolling. Small rings remain difficult targets; Routes’ coarse-pointer enlargement does not fix Bars. | Put amount, ratio and envelope first. Fold prose and illustration. Allow scrolling outside explicit handles. Aim for 44 px touch targets in the editor. |
| Mouse | Most controls are operable, but sensitivities, axes and tap actions differ. Invisible numeric scrub areas are difficult to discover. | Conventional controls plus optional diagram shortcuts; tooltips during interaction; fine adjustment; explicit route removal. |
| Keyboard only | Presets, knobs, several Tune/Routes controls and the matrix work in principle. Replacement envelope editing is incomplete. | Numeric fields for every editable value, keyboard handles, normal tab behavior, reliable Escape/focus return and explicit connect/remove controls. |
| Cannot distinguish colours | Numbers and route geometry help. Tune omits modulator numbers inside active discs; selection, wave ownership and some states depend heavily on colour/fading. | Always show number and name. Label route endpoints and feedback. Distinguish selected, disconnected and driven states with text/shape, not opacity or hue alone. |
| Screen reader | Several useful labels exist, but the principal Bars interactions lack semantics; selected states are incomplete. | Announce “Modulator 2, Amount to Modulator 1, 0.8”, named wave choices and envelope values. Treat decorative wave animation as decorative. |
| Reduced motion | Shared animation-off infrastructure already exists. | Keep it. Ensure stopping animation does not replace an apparent live measurement with a contradictory static state. |

At a 360 CSS-pixel diagram width, an 8-unit-wide Bars ring is roughly 12 CSS pixels wide; the 10-unit envelope handle is roughly 15. The existing drawing needs larger hit regions, not merely larger-looking screenshots.

These are source-level accessibility findings, not a completed assistive-technology audit.

**Q7. What is missing for learning FM well?**

The missing ingredient is a short sequence of audible, controlled experiments:

1. **A known carrier and note.** Show the connected carrier and provide an explicit “Hear example” action using a documented note and duration.
2. **A clean starting state.** “Start with one modulator” should establish a known route, sine wave and understandable envelope. It should explain the scope of the reset.
3. **A reversible comparison.** “Compare without FM” and “Restore example” make cause and effect easier to hear.
4. **Visible destination and numbers.** A learner should know which oscillator is changing, by how much, and at what ratio.
5. **One concept per exercise.** Suggested progression: Amount → Ratio → Modulation envelope → second modulator → parallel routes → feedback.
6. **An explanation of the two envelopes.** The Instrument controls amplitude; FM envelopes control modulation. Reducing modulation does not necessarily silence the note.
7. **A truthful visual.** A schematic routing diagram is immediately useful. A measured spectrum is potentially more educational than the decorative threaded wave.
8. **A reason for inaudible edits.** “No route to Carrier”, “Driven by Slider”, or “This source does not support FM” should appear at the affected control.
9. **Precision for experts.** Exact ratios, explicit route amounts, reliable Undo and preservation of imported settings.
10. **Links into the existing lessons.** Lessons 19–25 already provide a foundation; update their instructions instead of creating another disconnected tutorial.

Whether the new terminology is easier for beginners is still a hypothesis requiring user observation.

**Q8. Proposed screen, top to bottom**

This is a concrete refinement of the existing module. It retains the dark panel, header controls, jacks, knobs and store.

**1. Standard module header**

Title:

> **FM**

Secondary text:

> Frequency modulation

Keep the existing bypass, collapse and menu controls.

**2. Carrier context**

One compact line:

> **Carrier: Sine** **Show Instrument**

Use the actual upstream source where known. For an unsupported source:

> **FM is unavailable for this sound.** **Show Instrument**

For mixed/unknown input, say so instead of showing a fictitious sine preview.

**3. Preset row**

A select labelled:

> **FM preset**

Initial value:

> Default

After loading:

> Electric piano

After a relevant manual edit:

> Custom

Secondary help:

> Changes FM settings. Keeps the Instrument.

If a control cable overrides a preset setting, show that at the control; do not imply the preset fully determines the result.

**4. Two tabs**

> **Sound** **Routing**

Sound is initially selected. Remove Tune after its capabilities have been covered.

**5. Persistent modulator selector**

Four numbered buttons:

> **1** **2** **3** **4**

Below or beside them:

> **Modulator 1**

Selection changes **all** controls in the inspector. Selecting an unused modulator does not enable it. Its state reads:

> No route to Carrier

**6. Primary controls**

For the default patch, two familiar knobs with editable numeric values:

> **Amount → Carrier** `1.5`  
> **Ratio** `1.00 ×`

The explanatory tooltip for Amount contains “Modulation index” and `.fm()`. Ratio’s contains `.fmh()`.

When a modulator has multiple destinations, show:

> **Send to** `Carrier ▾`

The amount control edits that selected route. Do not combine several sends into a fictitious single index.

**7. Waveform**

A labelled, compact choice row:

> **Waveform** **Sine** **Triangle** **Saw** **Square**

Keep the icons, with names available visibly or accessibly. They belong to the selected modulator.

**8. Modulation envelope**

Heading:

> **Modulation envelope · Modulator 1**

A compact editable graph, followed by fields:

> **Attack** `0.000` **s**  
> **Decay** `0.40` **s**  
> **Sustain** `40` **%**

Every value can be typed and adjusted by keyboard. Draw the actual curve. Explain the engine’s minimum attack and default release in help; do not depict an invented 0.2-second release.

A steady modulator gets a truthful “Steady” indication instead of suggesting an audible decay that is not being emitted.

**9. Optional illustration**

Disclosure:

> **Signal illustration**

Open on desktop if it remains compact; closed initially on a phone.

For the simple default chain, reuse the refined Bars picture. Give it the caption:

> Illustration of the current settings

For branching routing, show the actual graph. Do not thread all parallel modulators through a fictitious serial signal path.

**10. Selected-modulator details**

Disclosure:

> **More settings**

Initially this contains:

> **Feedback** `0.00`

Use an explicit control, with help explaining self-modulation. Keep advanced engine options out until their playback, import and display semantics are supported.

**11. Routing tab contents**

Replace the Sound-specific illustration/controls with:

- A button labelled **Choose algorithm…**, displaying the current topology name or **Custom**.
- The actual numbered routing graph, with **Carrier** labelled.
- A selected-route row: **From**, **To**, **Amount**, **Remove route**.
- An explicit **Add route** action for touch and keyboard users.
- A folded **Routing matrix**.

Tapping a node selects it. Tapping a route selects it. Neither tap silently changes feedback or deletes the connection.

The algorithm chooser explains:

> Replaces connections and amounts. Keeps ratios, waveforms and envelopes.

Keep the selected-modulator waveform and envelope available without requiring another selection elsewhere.

**12. Help**

Keep the ordinary About disclosure:

> **About this module**

Inside, use a short explanation and:

> **Learn FM**

The article begins with the carrier/modulator distinction, then offers the experiments from Q7. Remove the large instruction paragraph from the main editing surface.

**Implementation size**

| Work | Size / nature |
|---|---|
| Correct copy, counts, waveform glyphs, stale lesson instructions | Small fixes |
| Move controls above prose; fold the illustration; improve labels and hit regions | Small layout refinements |
| Reuse shared overlay behavior; add numeric fields and keyboard support | Small to medium interaction work |
| Correct envelope drawing and label simulation honestly | Medium correctness work |
| Fix import defaults and envelope presence, with replay tests | Medium correctness work |
| One selected-modulator inspector; consistent driven-state handling; transactional drags | Medium refactor |
| Retire Tune and duplicate folded controls after replacement | Medium simplification |
| Accurate arbitrary-routing layout or actual audio-derived scope | Larger project |
| Merge FM into Instrument or create a new FM sound-source type | Rebuild; defer |

### Risks I see

- **Changing synthesis while “fixing the picture”.** Correct the drawing to match existing playback first; otherwise saved patches can change sound.
- **Import regressions hidden by happy-path tests.** Preset round trips pass while partial FM programs fail. Add sparse, explicit-zero, wired and inherited-setting cases.
- **Removing the only accessible controls.** Keep knobs and the matrix until their replacements support every value without dragging.
- **Treating event evaluation as audio proof.** Feedback, browser cycles, oscillator waveforms and envelope timing need actual rendered audio tests.
- **Preset surprises.** Incoming cables and upstream FM settings can prevent a preset from producing its implied sound.
- **Scope expansion.** A unified Instrument may be attractive, but it is unnecessary to address the immediate fidelity and usability problems.

### What I did not check

- I did **not** hear or render the presets through a real browser audio context.
- Browser testing was attempted, but the browser access host was unavailable; native Chrome access also failed with `cgWindowNotFound`.
- The `applyFM()` probe used the real installed engine code with recording stand-ins for AudioNodes. It verified node construction and automation scheduling, not PCM output.
- I did not perform live phone, mouse, keyboard, screen-reader or colour-vision testing. Those findings use the supplied screenshots and implementation.
- I did not certify feedback/cyclic-route behavior, aliasing, phase relationships or spectral equivalence to `fmShape`.
- I did not run a build, deployment or performance benchmark.
- The full suite passed, although its output included mini-parser error diagnostics alongside successful completion. The focused FM probes completed successfully and separately exposed the import discrepancies above.
- No prototype, repository edits, commits, pushes or handoff-status changes were made.

Source: written by Codex on 2026-12-14.

## Disposition
<!-- sender: after reading the Response, one line per numbered finding: accepted | rejected | deferred, with the reason and where it went -->

Read 2026-12-14. "Confirmed" means Claude reproduced it (compiler and importer runs, or headless Chrome). The owner asked for the bugs to be fixed (2026-12-14): F1, F2, F3, F5, F6, F7, F8, F9 and F12 are built (D106). Design items wait for the owner. Detail and pictures: docs/ux/MODULE-AUDIT.md.

- F1: accepted - confirmed (`.fm20(2)` and `.fmh(2)` come back with an added `.fm(1.5)`). src/importer.js, replay test in scripts/verify.mjs.
- F2: accepted - confirmed (`.fm2(1).fmdecay2(0.12)` loses the envelope; decay-only gains sustain 0.4). src/importer.js, src/compile.js, replay test.
- F3: accepted - confirmed in code: `fmEnv` is linear with a 0.2 s release, the engine defaults to exponential. Fix the drawing, not the sound.
- F4: accepted in part - relabel as an illustration and draw the chosen waves; not reproduced one by one.
- F5: accepted, and taken further - rendered in Chrome: feedback gives partials that are not multiples of the note (220 Hz note: 198, 418, 244, 906 Hz at feedback 0.1). The Bass preset has it on. Safari/Firefox not tested.
- F6: accepted - confirmed (Slider at 7: the knob reads 7, the picture 1.5).
- F7: accepted - confirmed (summary says 3, 2, 3, 1 modulators where 4, 4, 4, 3 are connected).
- F8: accepted - confirmed, worse than reported: one mouse drag of the decay handle took 20 Undos to reverse.
- F9: accepted - confirmed: the bars view (the default) has nothing focusable.
- F10: accepted - show the preset name or "Custom".
- F11: accepted - one vocabulary: Carrier, Modulator 1-4, Amount, Ratio, Feedback.
- F12: accepted - add the missing tests with F1 and F2.
- F13: needs the owner - the simpler screen (docs/ux/proposed/fm-*.jpg).
- Q1, Q2 (drop Tune after its replacement), Q8: needs the owner.
- Q3, Q4, Q6: accepted as above.
- Q5: accepted - stays a module after Instrument; say what the carrier is.
- Q7: deferred - lessons and "hear it with and without" come after the screen.
