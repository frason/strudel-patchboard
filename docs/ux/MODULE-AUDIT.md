# Module consistency audit (started 2026-12-13)

Status: **FM done (handoff 0028); all-module audit (0027) resumes after 09:17 on 2026-12-14** (Codex usage limit). The FM faults in section 1 are fixed (D106, not committed). The new screen is not built; all "proposed" pictures are mockups.

Pictures of every module as built: [modules/](modules/) (`write`, `sounds`, `transform1`, `transform2`, `combine_view_number_out`, `effects1`, `effects2`, `fm*`).

## Verified

**C1. FM feedback is out of tune.** Rendered in Chrome with the same node graph `applyFM` builds (superdough/helpers.mjs): a 220 Hz note with index 3.5 gives partials at 220, 440, 660, 880. Adding feedback 0.1 gives 198, 418, 244, 906: not multiples of the note. A loop between two operators does the same. Inferred cause: the browser adds a one-block (128 sample) delay to a feedback loop. Consequences: the "Bass" preset (feedback 0.1) is inharmonic; the help text's "buzzy, sawtooth-like edge" is wrong; the FM picture draws ideal feedback, so it does not show what plays. Not checked: Safari, Firefox, and listening by ear.

**Not a fault:** FM on a Source or Drum Machine does nothing, but the board says so.

## Seen in the code or pictures, not yet judged

- Dial names: settled, they read as Strudel writes them (D110).
- Reverb, delay, distortion, phaser and tremolo exist as own modules, again in the Effects rack with fewer settings, and phaser and tremolo again on Output.
- Two modules titled "Source" (`sample`, `samplesource`); "Strudel Code" and "Strudel Code (pattern)".
- Default scale differs: Melody is major, Random Notes and Key are minor.
- Choices are made four ways: dropdown, icon buttons (waves, filter type), segmented buttons (Source side, envelope on/off), tiles (Effects).
- Pictures: many effects have one; DJ filter, Pan, Vowel, Acid and Orbit do not. Most transforms do not.
- Clipped text inside pictures: Phaser's bottom line, Filter's envelope hint.
- FM: three views plus separate knobs edit the same settings; a long paragraph sits inside the module; on a 390 px phone it is taller than the screen; the preset box goes back to "pick a sound" after a pick; "pick a shaker, then drag its rings" shows in views with no rings; the same thing is called shaker, modulator, operator, disc and bar.
- FM envelopes are drawn with straight lines; the engine's default is exponential (inferred from helpers.mjs; not measured).

## FM synth: what to do

Codex's report is in handoff 0028. I reproduced the claims that would change what gets built; its findings held. Where they differ: feedback (Codex left it unverified, I measured it out of tune) and Undo (worse than reported).

### 1. Fix first: it is wrong today, and no design choice is needed

| What | Effect on you | Size |
|---|---|---|
| Import adds FM that was not there, and drops or changes FM envelopes | A pasted song sounds different | medium |
| Feedback plays out of tune (Bass preset has it on) | A preset and a control do not do what they say | needs a decision, below |
| One drag takes 20 Undos | Undo seems broken | small |
| The picture ignores a Slider or Wave plugged into a knob | Shows 1.5 while 7 plays; dragging it does nothing | small |
| Default view has no keyboard controls | Cannot be used without a mouse | medium |
| Modulator count in the summary is wrong | Says 2 when 4 are connected | small |
| Envelope drawn as straight lines | Looks half as bright gone when it is nearly all gone | small |

Feedback choice: (a) keep it and say what it does ("adds grit and noise, not in tune") and take it out of the Bass preset (**my pick**); (b) build a custom audio worklet so it stays in tune, which also means the board no longer sounds like strudel.cc; (c) remove the control, which would break import of songs that use it.

### 2. Then the screen (your call)

![FM desktop](proposed/fm-compare-desktop.jpg)
![FM routing](proposed/fm-compare-routing.jpg) (existing shows Metal clang, proposed Electric piano)
![FM phone](proposed/fm-compare-phone.jpg)

- Two tabs, **Sound** and **Routing**. "Tune" goes: its controls become the Ratio and Amount knobs.
- One modulator selector drives every control below it (today the two knobs always edit modulator 1).
- ~~Plain names: Amount, Ratio, Feedback.~~ Decided 2026-12-14: names stay as Strudel writes them (`fm`, `fmh`, `fm11`), D110.
- A "Carrier" line says what is being modulated, and the preset box keeps the name of what you loaded.
- The long paragraph and the moving wave fold away. On a 390 px phone the module drops from 864 to 658 px.

Limits of the mockup: the envelope is still drawn with straight lines, the number boxes are not wired, and nothing was tried on a real phone.

Not agreed with Codex as stated: nothing major. I would ship section 1 before section 2, and keep the existing number grid and knobs until the new screen covers every value without dragging.
