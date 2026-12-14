# Learning path: what to take from "Breath of Strudel" (2026-12-14)

Source: <https://github.com/vakofmaya/BreathOfStrudle> by vakofmaya, **CC BY 4.0**. We may adapt it, commercially too, if we credit the author, link the licence and say what we changed. Nothing from it is in the app. This is a proposal, not built.

## The course

12 modules and a final project, about 32 hours by its own estimate, written for strudel.cc and aimed at Minimal Techno. Order: the environment, cycles and mini-notation, oscillators, filters, samples and drums, envelopes, building core sounds, chords and melodies, effects, variation, song structure, live performance, then one complete track. Each module opens with a goal and ends with graded challenges and hidden answers.

## How much of it the board can do

All its JavaScript examples, run through our importer (parsed only):

| Examples | Count |
|---|---|
| Total | 437 |
| Nothing skipped, built fully from modules | 329 |
| Nothing skipped, but part is kept in a Strudel Code box | 81 |
| Some lines skipped | 16 |
| Nothing imported | 11 |

Re-run after D120 (2026-12-14). Of the 27 not fully imported: 11 are lists of alternative lines, 7 MIDI or OSC output, 1 uses names defined elsewhere, 8 are one-off calls.

### What did not fully import before D107 (52), by root cause

`lastOf`, `firstOf` and `density` (D107), and muted lines and `hush()` (D108), are now supported. The table above shows the figures after it; the one below, the causes before it.

One unsupported call can make the importer report the lines around it too, so this counts examples, not lines. (51 distinct: one example appears twice.)

| Cause | Examples | Ours to fix? |
|---|---|---|
| `lastOf` / `firstOf` | 12 | Yes, small: `firstOf` is what Every N already writes; `lastOf` needs a first/last choice |
| A list of alternative lines, not a runnable program | 11 | No |
| `density` (amount of noise or crackle) | 8 | Yes, small |
| MIDI and OSC output | 7 | No, not something the app does |
| `hush`, or a muted `_$:` line | 2 | No, deliberate |
| `noise` added to a synth | 2 | Yes |
| High-pass and band-pass filter envelopes | 2 | Yes |
| `soundAlias`, `loop`, `addVoicings`, `chooseCycles`, `chunk` with `add`, `seq` | 1 each | Maybe |
| Uses names defined in another example | 1 | No |

The course says `every` is the same as `lastOf`. In Strudel `every` is an alias of `firstOf` (`@strudel/core` pattern.mjs): correct that in anything we adapt.

## What ours lacks

- 34 lessons; the first 18 have no section. Sidechain and a 21-module trance come before chords.
- FM is 7 lessons in a row in the middle of the path.
- Pulse width and harmonics come after "a whole song". "Feature test" is listed as a lesson.
- No lesson on waveforms, envelopes, building a drum or bass sound, or Arrange.
- Lessons say what you learned; none asks you to do something.

## Proposed path

| Part | Existing lessons | New lessons | Course modules |
|---|---|---|---|
| 1. Make a beat | 1–7, 13 | | 1, 2, 5 |
| 2. Play notes | 8, 12, 17, 18 | Waveforms | 3, 8 |
| 3. Shape a sound | 9, 32, 33 | Envelopes; Build a kick and a bass | 4, 6, 7 |
| 4. Space and mix | 10, 15, 26, 27, 28 | Reverb and distortion | 9 |
| 5. Make it move | 11, 14, 29, 30 | Waves as slow movement | 10 |
| 6. Finish a track | 31, 16 | Arrange a song; Play it live | 11, 12, final |
| Optional: FM | 19–25 | | |

"Feature test" leaves the path and stays as a demo board.

Each lesson gets: a one-line goal, the board, one **Try this** task, and a **Show me** button that applies the answer. That is the course's best habit, and a board can do it better than text.

## Not to copy

- The long reading. A lesson here should stay a few sentences beside a board that plays.
- Techno only. Keep our instruments, chords and trance boards.
- Keyboard shortcuts, MIDI and `.hush()`: they belong to strudel.cc.

**Built (D122, 2026-12-14):** the regrouping, the seven new lessons, and a goal, Try this and Show me on every lesson.
The seven new lessons were then reworked from modules 3, 6, 7, 9, 10, 11 and 12.

Those gaps were then filled by four more lessons (D125): Other filters, Swing and chance, Chop up a break, Build up to the drop.

## Order of work

1. Regroup and reorder the existing lessons (small; lesson links keep working, the numbers in titles change).
2. Add goal, Try this and Show me to each.
3. Write the 7 new lessons, crediting the course where one is adapted from it.
