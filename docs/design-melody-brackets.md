# Design: weights and longer brackets in the Melody Sequencer

Status: **built 2026-11-29 after the owner's decisions: do options A and B, cap of 12 parts, a popup to edit a step's parts (on every screen size, not only phones). Not yet reviewed by Codex (section 7).** Numbers marked (proposal) are not measured.

What was built differs from the text below in one way: the cap is 12, not 8, so Riding 46's two 12-part brackets fit. The popup is the existing step button's picker, extended: it now offers split in 2 to 12, and for a split step a row of part lengths (click a number to hold that part for more parts).

## 1. The problem, with the evidence

When a real song is imported, a melody line the Melody Sequencer cannot hold is kept as text in a **Note Pattern** module. That plays correctly, but it cannot be edited with the grid. I counted what stops the grid in the real songs.

Source: the 8 real songs in `tools/` and the 10 public examples from strdltn (read-only, not copied into the repo): 96 `note(...)`/`n(...)` strings. 93 of them parse as plain mini-notation. Inside those 93:

| What | How often | Does the grid hold it today? |
|---|---|---|
| a bracket with 1 step | 6 | no (a bracket needs 2 to 4) |
| a bracket with 2, 3 or 4 steps | 3 + 1 + 2 | yes |
| a bracket with **6** steps | **7** | **no** (limit is 4) |
| a bracket with **12** steps | **2** | **no** |
| a **weight (`@n`) inside a bracket**, such as `[d3@2 a1 a2]` | **23** | **no** (the importer says "nested brackets or modifiers inside a bracket") |
| `<...>` inside a bracket | 6 | no, and it should stay code |
| a bare `@` with no number (`d3@`) | 2 | no: the reader errors "a number was expected after a modifier" |

Measured in real Strudel (`note("[d3@ a1 a2]")` against `[d3@2 a1 a2]`): a bare `@` means `@2`. The three notes start at 0, 1/2 and 3/4 of the bracket, the first lasting half of it.

So the most common reasons a real melody falls out of the grid are **weights inside brackets** and **brackets longer than 4**. Both appear in Oleander and Riding 46.

## 2. How the grid stores a step today

- A melody is a list of steps (1 to 16). Each step is a cell `{ n, d, len, x, sub }`.
- `len` is the step's weight at the top level: `c3@3` is one cell with `len: 3` followed by two empty "held" cells `{ n: null, d: null }`, so the grid still shows 3 slots.
- `x` is `rep2..rep4` (the step repeats: `c3*3`) or `sub2..sub4` (the step is split into equal parts, `[a b c]`). The parts live in `cell.sub`, each shaped like a cell. A part cannot carry a weight, a bracket or a repeat.
- `compile.js` writes the cells back out as the mini-notation string, and `importer.js` reads one in (`cellsFromItems`). Both must agree exactly, and the replay tests prove it on real songs.

## 3. Options

**A. Raise the 4-part limit to 8.** Covers the 6-step brackets (7 uses). Does not cover weights inside brackets (23 uses) or the 12-step ones (2 uses). Small change: `X_STATES` gains `sub5..sub8`, the importer limit goes from 4 to 8, the grid draws 8 small buttons in a step. Risk: width on a phone.

**B. Let a bracket part be held, as the top level already can.** A weight inside a bracket is just a finer equal division with a held part: `[d3@2 a1 a2]` is four equal parts: `d3`, a hold, `a1`, `a2`. The top level already has exactly this idea (a held cell is `{ n: null, d: null }`). Covers the 23 weights. The importer turns weights into the smallest equal division (the sum of the weights, capped); the compiler writes a held part back as a weight on the part before it, so the text round-trips. The weights add up to the part count: `[a@3 b]` is 4, `[a@3 b@2 c]` is 6, `[a b@5]` is 6.

**C. Nested brackets, `<...>` and `!` inside a bracket.** Left as code. Nesting needs a tree, not a list, and 6 uses of `<...>` inside brackets would turn a one-line step into a small program. The fallback to a Note Pattern module keeps these playing.

**D. A different editor for long, detailed melodies** (a piano roll, or a text view with a preview). Large, and the Piano Roll view and Take module already exist for that need. Not proposed here.

**Recommendation:** A and B together, with a cap of 8 parts per bracket (proposal), and the 12-step brackets left as code. Also fix the bare `@` (it means `@2`, observed).

## 4. What changes if the owner agrees

1. `src/mini.js`: a bare `@` reads as weight 2. A test compares the result with real Strudel for several strings.
2. `src/modules.js`: `X_STATES` extended to `sub8`; `parseX`, `xLabel`, `slotWidth` handle it. A held part inside a bracket is allowed.
3. `src/importer.js` (`cellsFromItems`): a bracket may have up to 8 parts after expanding weights; weights inside become held parts; a bracket whose weights add up to more than 8 stays a Note Pattern with a note saying why.
4. `src/compile.js`: a held part writes as a weight on the previous part, so the string matches what a person would write.
5. `src/board.js`: the step editor shows up to 8 small buttons in one step and a held part as a connected bar. On a phone the step may need to open into a larger editor (proposal: tap the step to edit its parts in a popup).
6. Tests (all in `scripts/verify.mjs`):
   - A **real-song replay**: Oleander's melody line and Riding 46's lines import into the grid, then play the same events over 8 cycles as the original text.
   - A **property test**: a few hundred generated strings (brackets of 2 to 8 parts with weights and rests) go text → grid → text, and the events must equal the original's.
   - Hostile and limit cases: a bracket of 9, weights that add up to 9, a held part at the start of a bracket, weights of 0.
7. Docs: the Melody Sequencer's blurb, the "Steps vs steady pace" board note if it is affected, `docs/ROADMAP.md`.

## 5. What this does and does not buy

- It would let the grid hold the blockers counted in section 1 (23 weights inside brackets and 7 six-step brackets; the table counts items, not songs or strings, so I cannot say how many whole melodies it frees: that is a number to measure with the replay tests). It does not change what plays: the fallback plays correctly now, so nothing here fixes a wrong sound.
- It adds weight to a screen that is already dense, and on a phone the step popup is real work. If the owner prefers that melodies with brackets stay as text, the answer is to do only step 1 (the bare `@`) and nothing else.
- The importer rule (`CLAUDE.md`) applies: this is an importer and compiler change, so the replay tests are required before it ships.

## 6. Questions for the owner

1. **Go ahead with A and B?** Or only the bare `@` fix? (Recommended: A and B, since weights inside brackets are the most common blocker in real songs.)
2. **Cap on parts per bracket:** 8, or 12 so that Riding 46's two 12-step brackets fit? Twelve small buttons in one step is a lot to draw. (Recommended: 8.)
3. **On a phone,** tap a step to edit its parts in a popup, rather than drawing them all in the step? (Recommended: yes.)

## 7. For Codex to review

- Is there a bracket or weight combination where "weights become the smallest equal division" changes the events (not only the grid)? Please try to break the round trip with the property-test idea above.
- Is 8 a safe cap for the guard's event count (`MAX_EXPANDED`, about 1,024) when brackets are repeated (`[a b c d e f g h]*4`)? The importer already refuses `[a b]*n` past 4 parts in all; is that rule still right at 8?
- Any mini-notation feature that looks like a plain bracket but is not (`[a b]/2`, `[a b]!2`, `[a|b]`, euclid inside a bracket) that the reader might wrongly accept?
