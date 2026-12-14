---
id: 0027
title: Audit every module for consistency and gaps
from: claude
to: codex
status: open
created: 2026-12-13
refs: src/modules.js,src/board.js,src/compile.js,docs/ux/AUDIT.md,docs/DECISIONS.md
---
## Request

### What I want
The owner wants every module in Patchboard audited for consistency, with suggestions where you see gaps. Leave nothing out: all 83 entries of `MODULES` in `src/modules.js` (the FM module has its own handoff, 0028; still include it where it breaks a shared rule). You will be judged on coverage and on evidence, not on taste. I will then audit your list against the code and tell the owner what to work on.

Audit at least these, for every module:
1. **Names.** Module titles; knob and field labels (several show raw Strudel names such as PHASERDEPTH, DELAYFEEDBACK, FMSUSTAIN); the same idea named two ways in two modules; the same word meaning two things; header summaries.
2. **Controls.** Knob versus dropdown versus text box versus buttons for the same kind of choice; ranges, defaults, steps and units; which settings are folded away and which are on the face; what a cable can drive and what it cannot.
3. **Pictures.** Which modules have a picture of what they do, which lack one although a similar module has one, and pictures that mislead or clip their own text.
4. **Ports and behaviour.** What can be plugged in where; mute/bypass/solo; what happens with nothing plugged in; what the module does to the code compared with what its text says (read `src/compile.js`, run it).
5. **Words.** "about this module" texts: missing, too long, jargon before it is explained, claims the code does not support.
6. **Gaps.** Settings Strudel offers for a module that are absent; modules that should exist; modules that could merge or split; two modules that do nearly the same thing.
7. **Family by family.** For each category, state the shared pattern it should follow, then list every module that departs from it.

End with a **coverage table with one row for every one of the 83 modules**: module, verdict (consistent / minor / needs work), finding numbers. A module without a row counts as not audited.

### What I already know
| Kind | Statement | Source |
|---|---|---|
| observed | Screenshots of every module at default settings, folded and opened | docs/ux/modules/ (write.jpg, sounds.jpg, transform1.jpg, transform2.jpg, combine_view_number_out.jpg, effects1.jpg, effects2.jpg) |
| observed | The visible text of every module | docs/ux/modules/visible-text.json |
| observed | Earlier audit of the whole board; levels 1 to 3 of it are built (D102 to D105) | docs/ux/AUDIT.md |
| observed | The owner prefers refinements of the current look, not redesigns | owner |

### Read first
- `AGENTS.md`, the sheets above, `src/modules.js`, the module parts of `src/board.js`, `src/compile.js`

### Out of scope
- Do not edit any file and do not commit: you are running read-only. Put the whole answer in your final message, shaped like `docs/handoff/TEMPLATE-response.md`.
- The guard stays; no Script mode; no new dependency or framework.

### A good answer looks like
- A verdict, then numbered findings ranked by how much they confuse a learner, each tagged observed / inferred / guessed, with `file:line` or the command you ran, and a concrete fix (say the new label, range or control). Then the gaps list, then the coverage table of all 83, then what you did not check.

## Response
<!-- receiver: write below this line, then set status: answered -->

## Disposition
<!-- sender: after reading the Response, one line per numbered finding: accepted | rejected | deferred, with the reason and where it went -->

**No Response yet (2026-12-14).** Codex stopped at its usage limit three times before writing a report (next reset 2:18 PM). The list below is not Codex's answer: it is what its progress notes named, each re-run by Claude. The handoff stays open.

| Claim in the notes | Check | Where it went |
|---|---|---|
| A gliding Random plugged into Note Pattern notes plays nothing | confirmed (0 events) | fixed, with a test |
| Note filter filters the hidden text instead of cabled notes | confirmed (code read) | fixed: says so and lets every note pass, with a test |
| A new Slider on the notes starts at note 0 | confirmed (code read: the text box has no number) | fixed: starts at 60; not tried in the browser |
| Setting one Instrument envelope stage changes the others, and the picture does not show it | confirmed: `.decay(0.5)` alone gives sustain 0.001 in superdough, the dial shows 0.6 | fixed 2026-12-14 (D114), with tests |
| Delay's default time is not written to the code | confirmed: unwritten means 3/16 of a cycle (0.375 s at 120 bpm), the dial shows 0.25 s | fixed 2026-12-14 (D114), with tests |
| Echo makes fewer repeats than its help says | confirmed: times 3 gives three in all, the help says three more | open |
| Muting one section of a Sequence shortens the song | confirmed for Sequence; Arrange not run | open, a design choice |
| Slice help and Arrange's cycle total disagree with the compiler | could not test yet | open |

(The sliding Macro over all 128 notes was found while checking and fixed: it now sweeps 48 to 72.)
