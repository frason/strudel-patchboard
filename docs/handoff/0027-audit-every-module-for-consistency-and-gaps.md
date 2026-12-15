---
id: 0027
title: Audit every module for consistency and gaps
from: claude
to: codex
status: ingested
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

Verdict: **Needs work, with four earlier findings resolved and a fifth partly resolved in `fd0e3c4`.** All **83 module entries** are covered below. The most consequential remaining problems are Harmonics changing notes it promises to leave alone, master volume changing a mix’s balance, and legal trigger cables accepting settings that have no effect. I would fix those before adding controls or pictures.

I compared the original audit against the committed source and decisions, and reran `npm test` on `fd0e3c4`. It passed, including the generated test-plan check for **83 modules, 277 parameters, and 1,726 direct cable pairs**. The earlier audit separately compiled and evaluated fixtures for all 83 modules, including **792 guarded default and control variants** and **66 mute or bypass cases**, using the installed Strudel engine under Node. Those runs queried events, generally over one cycle, with longer queries for specific findings. The earlier fixture counts are for the pre-commit snapshot. The current results below distinguish those reproductions, current source checks, and design proposals. The worktree was clean and I made no edits. [Test plan](docs/TEST-PLAN.md) · [Decisions D106–D128](docs/DECISIONS.md:681)

### Findings

The numbering preserves the original audit order, including items that closed before this response. Start with open findings **3–5 and 7–8**.

1. **Instrument envelope dials used to misstate what played** [observed, **resolved by D114**]
   - Changing only attack to `0.1` used to make the engine use `[.1, .001, 1, .01]` while the other dials still showed `.05`, `.6`, `.01`. The cause was omitting apparently unchanged stages even though Strudel’s defaults depend on which stages are written.
   - `envToWrite` now chooses a set of calls that reproduces all four displayed values. Current tests cover changing one dial, importing a lone `.decay()`, a recorded instrument’s default, and old-board migration. Keep this rule for any future envelope control. [Compiler](src/compile.js:566) · [Envelope selection](src/modules.js:940) · [Regression tests](scripts/verify.mjs:3988)

2. **Delay time used to disagree with the picture and engine** [observed, **resolved by D114**]
   - A fresh Delay showed `0.25 s` and emitted only `.delay(.4)`. The installed engine’s omitted time is `3/16` of a cycle, or `0.375 s` at 120 BPM and four beats per cycle.
   - New Delay writes `delaytime(0.25)`. Imported code with no time displays `auto`, and the picture now accounts for cycle length in that mode. The distinction between an explicit value and an engine default is the right pattern for other modules. Feedback wording and the use of Auto in wired ranges remain separate issues in 20 and 23. [Delay definition](src/modules.js:584) · [Delay picture](src/fxpics.js:18) · [Regression tests](scripts/verify.mjs:4002)

3. **Note Pattern’s number input still has inconsistent consumers and controls** [observed and inferred, **partly resolved**]
   - Three original reproductions no longer apply. Gliding Random now gets `.segment(8)` and produces 16 onsets over two cycles in the committed test. The fresh Slider connection now starts at MIDI `60` instead of converting note text to a number. Note filter now reports that it cannot inspect cabled notes and passes them through instead of filtering the hidden text.
   - **Harmonics still has the stale-text path.** Its source lookup accepts a cabled Note Pattern and passes it to `noteMask`, which reads `params.text`. For example, give the Note Pattern repeated C-sharps by cable while its hidden default text still contains C, then pick C in Harmonics. The selection can follow the hidden Cs. Apply the same source check as Note filter, expose the limitation beside **Only some notes**, and report the fallback.
   - The face shows `segment` for stepped Number Pattern and stepped Random even though compilation skips it. Root and octave also appear while scale is off. Show **Notes per cycle** only when the source is sampled, and root/octave only in scale mode. The roll builds a separate expression for supported cables and omits the wired pattern’s velocity. Use the same compiled inputs for the roll where feasible, or state exactly what the roll is previewing. [Note Pattern controls](src/modules.js:135) · [Connection defaults](src/main.js:679) · [Harmonics source lookup](src/compile.js:310) · [Roll code](src/rollview.js:247) · [Regression tests](scripts/verify.mjs:3974)

4. **Harmonics replaces notes that its help promises to leave untouched** [observed, **open**]
   - In the earlier `c3 e3 → piano → Harmonics` fixture, **Only some notes**, with C selected, produced `s: "user"` on **both** events. Unselected E got a fundamental-only partial set, so it lost the piano sound. The current compiler still writes the replacement oscillator for the whole branch in build-wave mode. Even the modeled saw, square, and triangle are finite approximations.
   - Preserve the original sound on the unselected events if the UI promises that behavior. Until then, label the mode **Build wave for all notes** and explain that the selection changes which bars are used. Make **Filter wave** state its supported source waves before the user starts drawing. Test with a recorded piano as well as a synth wave. [Harmonics definition](src/modules.js:595) · [Compiler](src/compile.js:864)

5. **Mixer and Output can change the balance they promise to preserve** [observed, **open**]
   - With no Mixer, a branch already set to `.postgain(.2)` beside a unity branch, then Output at `.5`, yielded `.5` on both branches. The compiler still switches to multiplication based on whether **any** Mixer exists in the graph. Adding an unrelated Mixer can change the same patch’s generated master call. A Mixer strip also writes a new `postgain`, replacing a previous strip’s value. A centered strip omits `.pan()`, so an upstream pan of `.2` survives a strip that reads **centre**.
   - Make master volume always multiply. Test `.2 × .5 = .1` against a unity branch at `.5`, with and without a disconnected Mixer, then test nested strips. Decide explicitly whether strip pan is **Inherit** or **Centre**, and migrate saved boards accordingly. Correct the meter help too. The colored bar is scaled by the strip fader in `mixer.js`; the pre-fader trace and the event-derived bar are distinct. Neither measures the rendered audio. [Mixer compiler](src/compile.js:751) · [Master compiler](src/compile.js:1009) · [Mixer drawing](src/mixer.js:100)

6. **A muted part used to lose its turn in Sequence and Arrange** [observed, **resolved by D124**]
   - In the original two-part probe, muting the second part compacted `cat()` or `arrange()`, changing when the first part returned. The current compiler writes a rest for a wired, muted slot and still omits an unused slot. The tests check Sequence, Arrange, read-back, and all-muted behavior.
   - Keep that distinction in help and in the Arrange summary. The earlier Duck issue is also closed separately by D108: a deliberately muted side leaves the other side playing. There is no need to revive the previously declined audition redesign to fix this. [Muted-slot helper](src/compile.js:389) · [Regression tests](scripts/verify.mjs:4083)

7. **Effect cables suggest more freedom in processing order than Strudel provides** [inferred, **open**]
   - Effect cards mostly write parameters on events. A later write to the same parameter can replace an earlier one, and distinct audio effects run in Strudel’s processing order. A dial omitted as a default can also leave an upstream value in force. For example, a Filter can write a new cutoff while leaving an earlier resonance intact. The standalone cards, the Effects rack, and Output’s effects make these overlaps easy to create.
   - Add one shared explanation to effect help: “These controls set values on each event. Setting the same value again can replace the earlier setting.” Identify settings that inherit, and flag same-parameter overlaps where a learner can act on them. Show the bus on Delay, Reverb, DJ filter, Orbit, and Duck. Reserve promises about serial audio processing for cases the engine actually supports. [Parameter emission](src/compile.js:249) · [Strudel audio effects and processing order](https://strudel.cc/learn/effects/)

8. **Legal trigger cables can silently discard meaningful settings** [observed, **open**]
   - In the earlier probes, `Hit Pattern → Echo → Source` played the extra hits with no echo attenuation. `Hit Pattern → Mixer → Source` kept the rhythm while losing the strip level. `Hit Pattern → Loop at → Source` changed when the hits occurred but did not set the sample playback properties needed to fit the clip. The current routing still allows these chains. `struct` uses the trigger as timing.
   - For Echo on triggers, show **Timing only** and disable decay volume, or reject the connection. Mixer can keep trigger mute and solo, with level and pan disabled and explained. For Loop at, require a suitable sample path or state up front that a trigger only changes timing. Check Hurry and Note length for the same distinction before promising sample speed or duration from a trigger cable. [Rhythm consumption](src/compile.js:582) · [Transform dispatch](src/compile.js:712) · [Mixer compiler](src/compile.js:751)

9. **Echo counted one repeat too many in its explanation** [observed, **resolved by D124**]
   - `echo(3, .125, .5)` produced six events from two notes, or three plays per original. The current module help and generated code note both count the original. Preserve that wording. Echo and Delay remain distinct in 32. [Echo control and help](src/modules.js:469) · [Code note](src/compile.js:1105)

10. **Shuffle and Sometimes freeze the whole output cycle** [observed, **open**]
    - Putting `<c3 d3>` through Sometimes at chance `0`, then setting Freeze to `1`, repeated D3. Shuffle also freezes the phrase itself. The current compiler still appends `.ribbon(loop, 1)` to the transformed pattern. “The choices stop changing” can be read as fixing the random choices while the melody continues to alternate.
    - Use **Freeze output cycle** in these transforms. Explain `0 = keep playing new cycles`, `1 and up = repeat that cycle of the result`. Random Notes, Random Rhythm, and stepped Random can retain the shorter Freeze label with an explanation that the dial picks an index. [Compiler](src/compile.js:652) · [Shared Freeze control](src/modules.js:98)

11. **Chord voicing choices can produce silence or silently ignore input** [observed and inferred, **open**]
    - With the default C-minor Key, the **Left hand** dictionary produced zero onsets in the first cycle and an engine warning for `Cm`, with no compiler issue. The installed dictionary is built around seventh chords. Current compilation still lets that selection through. Invalid voicing mode and anchor text can also be omitted silently.
    - Label the dictionary **Left hand (seventh chords)**. Check the actual chord symbol and warn on unsupported symbols rather than changing their voicings silently. Make voicing mode a list of accepted values such as `above`, `below`, `duck`, and `root`, and give the anchor a validated note field with an example like `c4`. Keep the existing warning for Key scales that cannot resolve chord degrees, and surface that compatibility before playback. [Chord controls](src/modules.js:178) · [Chord compilation](src/compile.js:450) · [Installed voicing dictionaries](node_modules/@strudel/tonal/voicings.mjs:13)

12. **Views need to say where their data comes from** [observed and inferred, **open**]
    - Piano Roll, Punchcard, Spiral, and Pitch Wheel use provenance to select from final player events. From the code, a view placed before Transpose can therefore draw the played, transposed pitches. A downstream branch can also contribute copies of the same originating events. “Coming from the modules before it” implies a local signal read.
    - In a two-Scope chain, `.analyze(1).analyze(2)` left only analyzer `2` on the events. The first Scope cannot receive its own ID on that path. The help also hardcodes `.analyze(1)` even though the compiler assigns IDs.
    - Label the four event views **Played events from this branch**, with **No pitched notes** for Pitch Wheel where appropriate. If a local read is desired, make it a separate, bounded feature. For Scope, warn when a downstream Scope replaces its analyzer, or deliberately share a single analyzer on that path. [View event collection](src/views.js:48) · [Scope compiler](src/compile.js:553) · [Scope help](src/modules.js:816)

13. **Several effect pictures misrepresent valid values** [observed and inferred, **open**]
    - Compressor threshold `0 dB` falls through `Number(p.threshold) || -20`. The preview helper gave roughly `−15.3 dB` from a `−3 dB` input at a ratio of 4. That input is below the chosen threshold. Phaser depth `0` similarly draws as `.75`. Reverb draws a visible wet tail with room `0`. Vibrato says “half the depth” where its drawing and numeric caption use the full excursion on each side. Pitch env says the bend is present “at the start” even with a nonzero attack.
    - Handle valid zeros explicitly. At zero room, leave the dry marker and remove the wet tail. At zero Phaser depth, show that modulation is off. Use **±0.50 semitones** for Vibrato and **Peaks at +12 st after 10 ms** for the default Pitch env example. [Reverb and Compressor helpers](src/fxpics.js:29) · [Compressor picture](src/fxpics.js:148) · [Pitch and Phaser pictures](src/fxpics.js:262)

14. **Wired dials and pictures can show different settings** [inferred, **open outside the FM exception**]
    - The board resolves a Slider or Macro value for the dial, but the general preview path still reads stored parameters. Filter cutoff and a Source’s wired sustain are good checks. The same problem applies to wired parameters in the effect pictures that consume stored values. A Wave or Random cable also needs a clear indication of whether a picture represents an example or a value at a particular time.
    - Reuse FM’s resolved-parameter approach for static drivers so the dial, caption, and picture agree. For a changing driver, show a labeled **Example** or sample at a defined phase. Label prerecorded preview loops as illustrations and mark bypassed pictures accordingly. The earlier claim that FM’s picture ignores a static Slider or Macro no longer applies. [Board refresh](src/board.js:2350) · [FM refresh](src/board.js:2438) · [Effect picture parameters](src/fxpics.js:32)

15. **Wave promises repetition for random shapes** [inferred, **open**]
    - The Wave preview says “cycles, then repeats” for `rand` and `perlin`. It draws a fixed illustrative sequence while the compiler uses Strudel’s random signals. This confuses the distinction between Wave and Random and between a slower wander and a frozen sequence.
    - Keep the repeat caption for periodic shapes. For random shapes, use **Example wander · speed 4 cycles** and explain that this sets the speed of change. Keep Random’s explicit step, cycle, glide, and applicable Freeze settings. Perlin is already available and needs no new module. [Wave compiler](src/compile.js:960) · [Wave preview](src/previews.js:59)

16. **Slice’s words and picture disagree with its cut rules** [observed and inferred, **open**]
    - A trimmed source at `.2–.8` compiled to boundaries `[.2, .35, .5, .65, .8]` in the earlier probe. The current help still emphasizes equal parts of the whole file and says source trims are replaced. Slice supports unequal cuts, and a common upstream trim can be respected. Splice has separate rules.
    - The picture searches an `in` chain and stops at a fixed sound output such as Filter or a combiner with numbered inputs. A legal `GitHub Source → Filter → Slice` can therefore lose its waveform even when the compiler knows what it cuts. Chop uses the same picture lookup.
    - Use **Cuts the selected part. Drag dividers to make unequal parts. Splice uses equal parts of the whole file.** Explain when differing trims are discarded. Share source provenance with the compiler, and show **Multiple files feed this input** when a single waveform would misrepresent the result. [Slice definition](src/modules.js:419) · [Picture lookup](src/board.js:2205)

17. **Arrange’s last handle and folded duration disagree with its model** [inferred, **open**]
    - The last block’s right edge stays at the end of a normalized strip regardless of its duration. The drag handler tries to infer duration from that edge. For the last block, `before = others`, so the formula returns `−others` and reaches the minimum after clamping. The same geometry is used in the order strip.
    - The folded total sums saved lengths. It can say 12 cycles when only one four-cycle section is connected, or when a Number Pattern specifies a two-cycle plan.
    - Use pointer delta or a different handle for the last block. Keep keyboard and numeric entry. Compute the folded summary from the same connected-section plan as the compiler, including muted rests, and label the jack **Order · Number Pattern**. [Length drag](src/board.js:1983) · [Folded summary](src/board.js:654) · [Arrange compiler](src/compile.js:770)

18. **Blank fields and missing inputs need different messages** [observed and inferred, **open**]
    - Blank Hit Pattern becomes `x`, blank Bank Source pattern becomes `bd`, blank Note Pattern is a rest, and empty Strudel Code source is silent. Blank Mask falls back to passing the pattern. Those are defensible initial defaults, but deleting text in some fields can start a hit while deleting text in others stops it.
    - Keep initial templates, then make cleared note and rhythm text a rest or preserve the last valid value while editing. Where blank means “pass all,” as with Mask, say so. Replace generic missing-input wording for Take and GitHub Source with **Add notes in Edit or Re-record** and **Choose and allow a GitHub WAV**. Those are actions on the card. Keep the useful distinction that an optional rhythm jack can be empty, while a connected and muted rhythm is silence. [Text fallbacks](src/compile.js:426) · [Source input handling](src/compile.js:578) · [Take compilation](src/compile.js:853)

19. **Note filter and Arpeggiate accept more contexts than their controls can explain** [observed and inferred, **open**]
    - Note filter accepts a notes cable from Take, Random Notes, or a preceding Transpose, yet can pass everything because it needs to read the direct Melody or plain named Note Pattern. Picking no keys also passes everything. A chord passes as a whole when any picked note matches. The new cabled-note warning in 3 handles one instance of this broader restriction.
    - Arpeggiate shows its custom pattern outside Custom, and the chord-count control can be irrelevant on the automatic direct-Chord path. Its prose about single notes is less useful than the compiler’s explanation that a single note may be repeated.
    - Put Note filter’s status beside the keyboard: **Keep events containing these notes**, **No notes picked · passes all**, or **This input cannot be filtered here**. For Arpeggiate, show the text only in Custom and display **Follows each chord** where count is automatic. [Arpeggiate and Note filter definitions](src/modules.js:193) · [Note filter compiler](src/compile.js:623)

20. **Number sources disagree about the dial’s range and midpoint** [observed and inferred, **open**]
    - For cutoff `50–20,000 Hz`, the dial’s exponential midpoint is `1,000 Hz`; a sweep Macro at `.5` uses the cubic mapping and gives `2,543.75 Hz`. “Sweep each knob’s range” gives little reason to expect that difference. Fresh sources can take on a destination range, reused Slider and Wave warn, Number Pattern reports out-of-range values, and Random clamps per destination.
    - Use the same position-to-value law for a dial and a Macro sweeping its range, or explicitly label the scaling difference. Show each destination’s effective range. Separate **Auto** from the numeric range for settings such as Delay time, Source sustain or variation, and Reverb tone, so a sweep cannot select an internal sentinel as a value. Validate `min ≤ max` in Slider. Keep deliberately reversed Wave sweeps and label their direction. [Dial mapping](src/board.js:61) · [Macro and Random compilation](src/compile.js:195) · [Connection range rules](src/main.js:669)

21. **Cable availability needs a rule learners can infer** [inferred, **open; inventory updated for D119 and D128**]
    - Cutoff is wireable on Instrument, Source, and Filter, while their resonance controls are not. Sample speed lacks a jack while gain and pan have one. Delay exposes all three jacks, while event Echo exposes none. Phaser exposes rate and depth but excludes center and sweep. Reverb exposes amount and size but excludes tail tone and damping. In FM, the new selected-modulator knobs share a visual role, but only the first two modulators’ amount, ratio, and self-feedback are wireable. D128 changes the editor, not this parameter metadata.
    - Use live continuous controls as the first criterion. Prioritize resonance, sample speed, and useful envelope amounts. Keep enums and topology choices as selections. Add cable support to counts only where the engine preserves the promised behavior and bounds. For FM, explain the asymmetry on the selected controls if operators 3 and 4 stay static. Instrument `noise` and crackle `density` are already wireable where supported. [Instrument and Source controls](src/modules.js:225) · [Effects controls](src/modules.js:569) · [FM controls](src/modules.js:673) · [Selected FM knobs](src/fmdiagram.js:239)

22. **Units and bounds should identify the musical quantity** [inferred, **open**]
    - Keep D110’s raw names and use units in the readout. Use seconds for envelope stages and Delay gap, cycles for Late, Off and Echo spacing, a fraction of a step for Note length and Press, Hz for oscillator rates when in Hz mode, and **cents** for Phaser sweep. Use `4:1` for compressor ratio and dB for threshold and knee. For Pan show L/C/R alongside the raw ratio, and show `×` for rate and level multipliers where helpful.
    - Allow Random Rhythm density `0–1` in `.05` steps, including zero. Random Notes `irand(7)` selects `0–6`; label its plain name **Scale notes available** and allow `1–14` if a single repeated pitch is useful. Couple Euclid hits and rotation to its steps, so hits cannot exceed steps and rotation ends at `steps − 1`. Offer exact values such as `1/3`, `2/3`, and `3/2` for Fast and Slow, whose quarter-step UI misses some common ratios. Preserve exact imported values. [Random and time controls](src/modules.js:148) · [Euclid controls](src/modules.js:381) · [Phaser units](src/fxpics.js:249) · [Strudel time modifiers](https://strudel.cc/learn/time-modifiers/)

23. **Keep code names and make the plain aliases precise** [inferred, **open; the proposal to replace raw dial names no longer applies**]
    - D110 and D111 settle this: `phaserdepth`, `fmsustain`, and other Strudel names belong on the card, and a label can toggle to plain English. Fix specific mappings. `delayfeedback` is **Feedback**, a retained fraction, and does not directly count repeats. Segment’s alias should be **Samples per cycle** on the general transform and **Notes per cycle** on Note Pattern. Add **Sweep** aliases for `hpenv` and `bpenv`, and show `lastOf` when Every N actually writes it. Distinguish click density from hit probability.
    - Improve title discovery with palette aliases or subtitles: **Offset copy (Off)**, **Stereo copy (Jux)**, **Rotate each cycle (Iter)**, **Resample steps (Segment)**, **Transpose by a pattern (Add notes)**, and **Pitch envelope**. Keep the two Source IDs under one product name and show **Bank** or **GitHub file** in the header. Distinguish **Strudel Code · sound pattern** from **Strudel Code · transform**. Label Duck’s green jack **Trigger sound**, preserving the distinction from a red timing trigger. [Plain-name table](src/modules.js:1007) · [Duck definition](src/modules.js:777) · [Naming decisions](docs/DECISIONS.md:728)

24. **Inactive, wired, bypassed, muted, and soloed states need distinct feedback** [inferred, **open**]
    - The mute button creates its title and icon from the initial state. The later refresh changes its class without updating that title, speaker, or `aria-pressed`. Solo already updates its pressed state. Inactive controls can still take edits. Examples include Random’s rate-dependent controls and Instrument detune outside Supersaw. Conditional noise controls are an improvement, but a connected control that becomes irrelevant should explain why.
    - Refresh icon, accessible name, and pressed state together. Hide or disable unused controls and keep the reason visible. Give an explicitly disabled dial accessible state, including when a cable supplies it. Visibly distinguish temporary source Solo from a Mixer strip’s saved solo. Keep the implemented split between the **13 silence controls**, **53 bypass controls**, and **17 entries without either**. A View does not need a bypass merely for symmetry. [Mute policy](src/modules.js:1193) · [Button creation](src/board.js:1347) · [State refresh](src/board.js:2339)

25. **Headers should summarize the effective setting** [inferred, **open; Every N’s picture is corrected already**]
    - Fast and Slow both show `×2`. Use **Rate ×2** and **Duration ×2**, respectively. A four-step steady-pace sequence can occupy half a cycle while the folded row says “all in a cycle.” Use the effective duration for both shorter and longer steady patterns. Euclid can show more hits than steps although compilation caps hits. Every N’s current picture honors first or last, but the header should say **Reverse · first of 4** or **Reverse · last of 4**. At Output say **4 beats/cycle**.
    - Reuse the computed values that feed the compiler or preview. Use the same concise envelope names and units on the Bank and GitHub sides, where both expose those settings. Preserve the content-based summaries added in D103. [Header names](src/naming.js:78) · [Folded summaries](src/board.js:654) · [Every N preview](src/previews.js:114)

26. **Write modules teach different defaults and grid conventions** [observed and inferred, **open**]
    - Melody starts in C major and Random Notes and Key in C minor. Cabling a fresh Key can change the mode of a melody before the learner touches it. Key help mainly teaches Melody even though Take, Chord Sequencer, and Random Notes can also use it. Note Pattern’s wired scale is separate and should say so. Melody’s one-sentence help leaves out repeats, substeps, holds, chords, and the octave view.
    - Align the fresh defaults, or initialize an untouched new Key from its first destination. Preserve existing explicit keys. Label tiny duration fields **Steps** or **Cycles** according to the playing mode. Use a common velocity scale from `0–1` and clearly defined fine and coarse editing. Melody’s bar editor is pointer-driven in the source. Give it keyboard increments and use grid labels such as **Step 3, E3, on**, with a pressed state. Surface field tips for dropdowns and text as well as knobs. [Write definitions](src/modules.js:108) · [Velocity editor](src/board.js:1740)

27. **Some choices are too long for their controls, and related actions use different words** [observed and inferred, **open**]
    - The supplied sheets clip choices such as Shuffle, Chop, Inside, Macro, and Harmonics. The long source labels remain. Use **Each slice once / Allow repeats**, **In order / Interleave**, **Within cycle / Across cycles**, **Sweep range / Scale setting**, and **Build wave / Filter wave**. For Slice use **Original speed / Fit each step** and keep the Strudel names in help.
    - Keep icon buttons for recognizable shapes, segmented buttons for short binary choices, and dropdowns for longer lists. Share action labels across Every N, When, Sometimes, Superimpose, Off, Jux, Chunk, and Inside: **Repeat events ×2**, **Rate ×2**, **Rate ÷2**, **Pitch +12 st**, and **Reverse**. Keep useful field roles such as **Then**, **Copy**, and **Right side**. Give Vowel a pronunciation example beside the letter where the mapping is clear. [Choice dictionaries](src/modules.js:74) · [Transform definitions](src/modules.js:361) · [Supplied transform sheets](docs/ux/modules/transform2.jpg)

28. **Add pictures where they answer a specific question** [observed inventory, **guessed priority; open**]
    - First candidates are Random Notes and Random Rhythm, to show what one variation contains, and Echo, to distinguish finite copies of events from Delay’s audio tail. A short cycle or step strip would also help When and Mask. Stack and Sequence could share a tiny parallel-versus-consecutive example.
    - Reuse the existing preview styles for later candidates. Show the pitch changes of Arpeggiate, Transpose, and Add notes, the time changes of Fast, Slow, Reverse, Repeat, Loop at, Iter, Palindrome, Segment, Linger, Hurry, Chunk, Inside, and Press, and the selection changes of Degrade, Shuffle, and Sometimes. Superimpose, Off, and Jux could share a copy diagram. DJ filter, Pan, Acid, and Duck can use smaller response, position, or recovery indicators. Orbit primarily needs a bus indicator, and Vowel a pronunciation cue.
    - Key and the two Code entries can remain compact without a graph. Keep the existing grids, roll views, envelopes, sample pictures, Euclid example, Every N strip, Mixer strips, and Arrange timeline. Mark example pictures as examples and reuse bounded event queries. [Module picture declarations](src/modules.js:100) · [Preview drawing](src/previews.js:31) · [Module sheets](docs/ux/modules)

29. **Move explanatory captions out of plots when they cannot fit** [observed in supplied sheets, inferred in current layout, **open; old FM layout findings superseded**]
    - Phaser’s bottom caption and Filter’s envelope hint clip in the sheets. Some Source and envelope captions are also crowded. The compact SVG text and fixed drawing dimensions remain. Use a wrapping caption outside the graph for a full sentence, keep the plot’s labels short, and give the caption the same readable size as surrounding copy. Check the result at normal board zoom and phone width.
    - For FM, D126–D128 replace the old three-view and duplicate-control findings. The current source shows Bars and Routes, one modulator selection, the selected knobs beneath the picture, and a **note** label at the bottom of Bars. Treat Bars as a map and Routes as the place for editing connections. The remaining shared review is readability, names, and cable availability. I did not measure the new FM screen on a phone. [Picture drawing](src/fxpics.js:12) · [Current FM card](src/fmdiagram.js:175) · [Filter and Phaser captures](docs/ux/modules/effects2.jpg)

30. **Every module has help, but several need a shorter first layer** [observed and inferred, **open; FM’s long explanation now folds**]
    - The audit found no missing `blurb`. Harmonics, GitHub Source, Slice, Arpeggiate, and Note Pattern run roughly 120–175 words in their main explanations. Keep D105’s visible **About this module** row. Start with one sentence on what the card does and one on what to connect, then put notation, examples, and restrictions in further detail.
    - Replace **Sample** with **Source’s rhythm input** in Hit Pattern, Rhythm Sequencer, and Random Rhythm. Start Source with **Play a bank sound or an approved GitHub WAV**, with distinct details for each side. Both Code entries should say **Uses Patchboard-approved Strudel calls**. In Effects, name the displayed value **amount** or **speed** as appropriate. For FM, use **modulator** consistently in the main instructions, and explain *operator* once where it appears in routing or code. The old Tune and always-visible long-copy observations no longer apply. [Write help](src/modules.js:119) · [Source help](src/modules.js:243) · [FM help](src/modules.js:673) · [Effects help](src/modules.js:722)

31. **A few engine settings fill concrete gaps in existing cards** [inferred and guessed, **open list narrowed by the commit**]
    - The priority candidates are **Reverse** for sample playback, **Fit to step** on the GitHub file side, the Filter envelope’s **Release**, and an explicit tempo-synced Delay mode. The source speed controls are positive, only Bank exposes Fit, Filter’s face stops at sustain, and Delay can currently choose seconds or the engine’s automatic gap. High-pass and band-pass envelopes now pass the guard and round-trip under D120. Instrument noise mix is already in D119.
    - Start with the existing cards. Use a separate Reverse switch so the speed magnitude can remain positive and logarithmic. Give Filter release a seconds readout and explicit Auto. Give Delay **Seconds / Sync to cycle**, with beat or cycle fractions in sync mode. Verify the installed implementation, import/export, and guard support for every added setting. [Source and Filter controls](src/modules.js:243) · [Superdough implementation](node_modules/superdough/superdough.mjs:503) · [Strudel sample controls](https://strudel.cc/learn/samples/) · [Strudel effects](https://strudel.cc/learn/effects/)

32. **Retain distinct musical roles and reduce duplicate explanations** [inferred and guessed, **open as a refinement**]
    - Keep **Echo** for event copies and **Delay** for audio repeats. Keep **Chop** for breaking up a hit, **Slice** for choosing and ordering parts, and **Loop at** for fitting the recorded loop to cycles. Keep Fast and Slow as discoverable reciprocal actions, When as a custom cycle mask alongside Every N’s regular interval, and Degrade as a transform alongside Random Rhythm as a source. Keep the existing grid-to-text conversions and the Bank/GitHub Source switch.
    - The Effects rack is useful for quick settings, standalone cards for detail, and Output for master controls. Share wording, units, and applicable ranges. A future **Expand rack to modules** action is worthwhile only if emitted parameters and bus behavior survive the conversion. Give Duck’s two sound branches and bus explicit labels. If Duck gains a bypass, both branches should continue to play with ducking disabled. [Shared effect calls](src/compile.js:800) · [Rack, Orbit, and Duck definitions](src/modules.js:722)

### Answers to the numbered questions

**Q1. Names.** Keep the D110/D111 code-to-dial link. Fix aliases that teach the wrong quantity, use descriptive palette aliases for opaque titles, and make headers report the actual mode, value, or duration. Findings 23 and 25 give the exact replacements. The conflicting pairs with the greatest practical cost are Echo/Delay, Mixer/Output level, red timing trigger/green Duck trigger sound, and Freeze on a generator versus Freeze on a complete phrase.

**Q2. Controls.** Keep grids for steps, text for notation, knobs for amounts, and pickers for named choices. Put the first action and useful live controls on the face, and leave secondary shaping and import detail in Settings. Show a setting only when it acts, with a brief reason if a cable or mode makes it inactive. The cable comparison below is for the current definitions. Findings 20–22 and 26 cover the proposed limits, steps, defaults, and units. [Control and port definitions](src/modules.js:1027)

| Family | What takes a number cable now | Main inconsistency |
|---|---|---|
| Write | Note Pattern notes field | Fixed, stepped, and continuously changing inputs need different controls. Key is a separate connection. |
| Sounds | Instrument cutoff, gain, pan, detune, noise, density. Bank and GitHub Source cutoff, gain, pan, sustain. Bank variation. Drum Machine gain and pan. | Resonance, speed, trim, most envelope stages, and choke group lack jacks. Conditional controls need explicit state. |
| Transforms | Fast, Slow, Transpose, Repeat, Late, Note length, and Degrade expose their principal amount. | Most other timing amounts, copy settings, rates, chances, and counts are manual. Some count arguments need integer limits and some controls cannot act on triggers. |
| Combine | Arrange’s order uses a Number Pattern port, which is distinct from a dial cable. | Mixer faders and pan are manual. The port should name which number producer it accepts. |
| Effects | Filter cutoff, all three Delay dials, Reverb amount and size, Distortion drive, both Vibrato controls, the three Pulse width controls, Pitch env bend, selected FM parameters for modulators 1–2, Pan, DJ filter, Lo-fi, Tremolo rate and depth, Phaser rate and depth, Acid, and Duck depth and recovery. | Resonance, most envelope stages, Reverb tone and damping, Phaser center and sweep, Compressor, and the analogous FM parameters for modulators 3–4 are manual. |
| Views, Number, Output | Views have pattern or sound inputs. Number modules supply values. Output volume accepts a number. | Preserve Output tempo and beats per cycle as board settings. Distinguish an inherited, converted, or clamped destination value from the source value. |

**Q3. Pictures.** The useful existing distinctions are editors that show their stored notes, waveforms tied to a loaded file, illustrative effect pictures, and live views of played events. Label those roles. Fix wrong values, wires, provenance, and clipped captions before extending coverage. The first new pictures I would build are a Random Notes roll, Random Rhythm hit strip, and Echo event train. Findings 12–17 and 28–29 explain which modules have or lack a picture and what to change.

**Q4. Ports and behavior.** Keep typed jacks: notes require a voice, triggers supply timing, sound goes to effects or Output, Key supplies pitch context, and numbers drive specific fields. Where pass-through transforms and combiners preserve a type, make restrictions on the next operation visible. Findings 3–8, 11–12, 18–19, and 24 identify exceptions. The essential empty states are **needs an input**, **optional input absent**, **wired part muted**, and **input present but unsupported here**. They should have different messages and, where applicable, different generated code.

**Q5. Words.** All 83 have About text. Findings 4, 7–12, 16, 18–19, and 30 identify the inaccurate or incomplete explanations. A useful first sentence says what changes, and a second says where to plug the card in. Define *cycle*, *orbit*, *feedback*, *velocity*, and *modulator* where they first affect a choice. Put syntax, exceptions, and longer examples behind the existing About affordance.

**Q6. Gaps.** These are additions for demonstrated workflows, in order of usefulness. Settings already present at `fd0e3c4` include Source sustain, Bank variation and choke group, Reverb tail tone and damping, Distortion output level, Wave perlin, Instrument noise, and Every N first/last. High- and band-pass envelopes are also supported by the guard and importer. They are excluded from the gap list. [Decisions D107–D120](docs/DECISIONS.md:693)

| Priority | Gap | Proposed control or scope |
|---|---|---|
| High | Recorded-loop controls differ between Source modes | Add **Reverse** to Bank and GitHub file, and **Fit to step** to GitHub file. Make speed the first additional live jack. Verify interaction with trims, Slice, and Loop at. |
| High | Filter’s envelope has no release control | Add folded **Release**, in seconds with Auto. Verify the installed low-, high-, and band-pass calls, then add narrow guard and read-back coverage where needed. |
| Medium | Delay time has fixed seconds and one automatic tempo ratio | Add **Seconds / Sync to cycle** with an explicit fraction, using the existing Auto behavior for imported omitted time. |
| Medium | Drum Machine lacks a quick per-row level control | Add row level or velocity after confirming whether learners need hit accents, a persistent row level, or both. Keep one clearly named control for the chosen job. |
| Medium | Slice order is text-only | Consider a Number Pattern order jack. Specify integer part numbers, rests, and out-of-range behavior before accepting arbitrary number sources. |
| Medium | Reusing a number source is hard to inspect | Show destinations, their effective ranges, and whether values are clamped, inherited, or remapped. Add per-destination range and invert only if the simpler display proves insufficient. |
| Low, guessed | Single-part level needs a Mixer or code when the source’s gain is unsuitable | Consider a small **Level** module after resolving postgain composition in 5. Define whether it multiplies or replaces level, then use the same rule in Mixer and Output. |
| Low, guessed | Effects rack is hard to grow beyond its quick controls | Consider **Expand to effects** after proving event and bus equivalence. No new duplicate effect is needed. |

**Q7. Family by family.** The departures below include smaller inconsistencies and optional teaching improvements. The coverage table distinguishes those from behavior defects.

| Family | Shared pattern | Departures and exceptions |
|---|---|---|
| Write, 9 | State whether the output is notes, rhythm, or key. Show the pattern or explain the generator. Share timing, rest, and velocity language. | Melody, Rhythm, and Chord Sequencers need mode-aware grid and duration labels. Chords needs dictionary validation. Take needs an action-specific empty state. Hit Pattern has a blank-field fallback and outdated Source wording. Note Pattern has cable-dependent controls and preview gaps. Random Notes and Random Rhythm need clearer bounds, Freeze, and examples. Key has a conflicting fresh default and incomplete connection help. |
| Sounds, 5 | Make the chosen sound and required inputs visible. Distinguish automatic defaults, editable shaping, and optional rhythm. | Instrument’s earlier envelope mismatch is closed, with conditional controls and live jacks remaining. Bank Source and GitHub Source need shared naming, envelope wording, and loop controls. Drum Machine needs consistent grid labels and could use row level. Strudel Code (pattern) needs an explicit guard scope and a distinct title role. |
| Transform, 34 | Show what changes about the incoming pattern, what types retain that meaning, and whether the transform is active. Use bypass consistently. | Arpeggiate and Note filter need context. Fast, Slow, Transpose, Repeat, Late, Note length, Swing, Loop at, Iter, Segment, Linger, Hurry, and Press benefit from clearer time or pitch amounts and examples. Reverse and Palindrome are already legible compact transforms. Degrade, Shuffle, Sometimes, Euclid, Every N, Mask, and When need clearer chance, bounds, cycle, or mask language. Chop and Slice need short choices and reliable source pictures. Superimpose, Off, Jux, and Echo need precise copy and volume language. Chunk and Inside need common action names. Add notes needs a discoverable transposition alias. Strudel Code needs a clear guard and transform role. |
| Combine, 4 | Keep type and input order clear. Distinguish parallel playback, fixed turns, and level control. | Stack follows the pattern. Sequence’s lost-turn behavior is fixed and help can reflect the rest rule. Mixer needs compositional level and explicit pan. Arrange’s timing is fixed for muted sections, but its summary and last drag handle still need work. |
| Effects, 20 | State the affected event setting or bus, show its effective value, and use the same units in controls and pictures. | Filter and Delay need explicit handling of inheritance and time modes. Harmonics needs a truthful selection mode. Reverb, Distortion, Vibrato, Pulse width, Lo-fi, Pitch env, Tremolo, Phaser, and Compressor need the applicable picture, unit, or cable refinements. Vowel, DJ filter, Pan, Effects, Orbit, Acid, and Duck need pronunciation, scope, position, duplication, bus, response, or routing cues as applicable. FM’s old screen issues are superseded. The selected controls still have different cable capabilities, and its terms should match the other cards. |
| View, 5 | Say whether the card draws final events or analyzed audio, what it follows, and what an empty picture means. | Piano Roll, Punchcard, Spiral, and Pitch Wheel need accurate played-event provenance language. Pitch Wheel needs a no-pitch state. Scope needs analyzer IDs and a rule for stacked Scopes. |
| Number, 5 | State the output range, when values change, and what the destination will receive. | Slider needs ordered bounds and clear first-connection behavior. Macro needs matching dial scaling. Wave needs a nonperiodic caption for random shapes. Random needs active controls per rate and visible per-target limits. Number Pattern needs destination-aware wording for literal values versus Arrange order. |
| Output, 1 | Describe the board-wide result and preserve relative part levels. | Master volume currently depends on the presence of a Mixer. Use one multiplying rule, show beats per cycle, and describe master effects as settings applied to all outgoing parts. |

### Coverage table

One row per `MODULES` entry, in source order. **Consistent** means I found no module-specific correction beyond shared guidance or optional improvements. **Minor** means the remaining issue is mainly naming, controls, help, or presentation. **Needs work** marks incorrect or misleading behavior, or a control that materially fails its stated purpose. Numbers may refer to resolved findings where they explain the current verdict.

| # | Module | Verdict | Findings |
|---:|---|---|---|
| 1 | Strudel Code (pattern) `codesource` | minor | 18, 23, 30 |
| 2 | Melody Sequencer `melody` | minor | 19, 25, 26 |
| 3 | Take `take` | minor | 18, 19, 26 |
| 4 | Hit Pattern `hitpattern` | minor | 8, 18, 30 |
| 5 | Note Pattern `notetext` | needs work | 3, 4, 18, 20, 26, 30 |
| 6 | Random Notes `randnotes` | minor | 10, 19, 22, 26, 28 |
| 7 | Random Rhythm `randrhythm` | minor | 10, 22, 28, 30 |
| 8 | Key `key` | minor | 11, 26 |
| 9 | Chord Sequencer `chords` | needs work | 11, 19, 25, 26 |
| 10 | Arpeggiate `arp` | minor | 19, 28, 30 |
| 11 | Rhythm Sequencer `rhythm` | minor | 8, 25, 26, 30 |
| 12 | Drum Machine `drums` | minor | 24, 25, 26, 31 |
| 13 | Instrument `synth` | minor | 1, 7, 21, 24, 31 |
| 14 | Source, Bank `sample` | minor | 8, 14, 18, 20–23, 25, 30–32 |
| 15 | Source, GitHub file `samplesource` | minor | 14, 16, 18, 20–23, 25, 29–32 |
| 16 | Fast `fast` | minor | 21, 22, 25, 28, 32 |
| 17 | Slow `slow` | minor | 21, 22, 25, 28, 32 |
| 18 | Note filter `notefilter` | needs work | 3, 19, 30 |
| 19 | Reverse `rev` | consistent | 24, 28 |
| 20 | Transpose `transpose` | consistent | 12, 19, 22, 28 |
| 21 | Repeat `ply` | consistent | 21, 27, 28 |
| 22 | Late `late` | minor | 14, 21, 22 |
| 23 | Note length `clip` | minor | 8, 14, 21, 22 |
| 24 | Strudel Code `code` | minor | 7, 23, 30 |
| 25 | Swing `swing` | consistent | 21, 22, 28 |
| 26 | Degrade `degrade` | consistent | 10, 21, 28, 32 |
| 27 | Shuffle `shuffle` | needs work | 10, 27, 28 |
| 28 | Sometimes `sometimes` | needs work | 10, 21, 27, 28 |
| 29 | Euclid `euclid` | minor | 21, 22, 25 |
| 30 | Every N `every` | minor | 23, 25, 27, 32 |
| 31 | Mask `mask` | minor | 18, 28 |
| 32 | Chop `chop` | minor | 16, 27, 32 |
| 33 | Slice `slice` | needs work | 16, 27, 30–32 |
| 34 | Loop at `loopat` | needs work | 8, 21, 28, 32 |
| 35 | When `when` | minor | 27, 28, 32 |
| 36 | Superimpose `superimpose` | minor | 27, 28 |
| 37 | Off `off` | minor | 22, 23, 27, 28 |
| 38 | Jux `jux` | minor | 7, 21, 23, 27, 28 |
| 39 | Echo `echo` | needs work | 7–9, 21, 22, 28, 32 |
| 40 | Iter `iter` | minor | 23, 28 |
| 41 | Palindrome `palindrome` | consistent | 24, 28 |
| 42 | Segment `segment` | minor | 23, 28 |
| 43 | Linger `linger` | consistent | 22, 28 |
| 44 | Hurry `hurry` | minor | 8, 22, 28 |
| 45 | Chunk `chunk` | minor | 27, 28 |
| 46 | Inside `inside` | minor | 27, 28 |
| 47 | Press `press` | minor | 22, 28 |
| 48 | Add notes `addnotes` | minor | 23, 28 |
| 49 | Stack `stack` | consistent | 24, 28 |
| 50 | Mixer `mixer` | needs work | 5, 7, 8, 24 |
| 51 | Sequence `cat` | consistent | 6, 24, 28 |
| 52 | Arrange `arrange` | needs work | 6, 17, 25 |
| 53 | Filter `filter` | needs work | 7, 14, 21, 23, 29, 31 |
| 54 | Delay `delay` | minor | 2, 7, 14, 20, 23, 31, 32 |
| 55 | Harmonics `harmonics` | needs work | 3, 4, 27, 30 |
| 56 | Reverb `reverb` | minor | 7, 13, 14, 20, 21, 32 |
| 57 | Distortion `distortion` | minor | 7, 14, 21, 32 |
| 58 | Vibrato `vibrato` | minor | 13, 14, 22 |
| 59 | Pulse width `pulsewidth` | minor | 14, 21, 22 |
| 60 | Vowel `vowel` | minor | 7, 27, 28 |
| 61 | DJ filter `djf` | minor | 7, 28, 32 |
| 62 | Lo-fi `lofi` | minor | 14, 22 |
| 63 | Pitch env `pitchenv` | minor | 13, 14, 21–23 |
| 64 | FM `fm` | minor | 14, 21, 23, 29, 30 |
| 65 | Pan `pan` | minor | 5, 7, 22, 28 |
| 66 | Effects `fx` | minor | 7, 30, 32 |
| 67 | Orbit `orbit` | minor | 7, 28, 32 |
| 68 | Tremolo `tremolo` | minor | 7, 14, 22, 32 |
| 69 | Phaser `phaser` | minor | 7, 13, 14, 21–23, 29, 32 |
| 70 | Compressor `compressor` | needs work | 13, 21, 22 |
| 71 | Acid `acid` | minor | 7, 28 |
| 72 | Duck `duck` | minor | 6, 7, 22–24, 28, 32 |
| 73 | Piano Roll `pianoroll` | needs work | 12 |
| 74 | Punchcard `punchcard` | needs work | 12 |
| 75 | Spiral `spiral` | needs work | 12 |
| 76 | Pitch Wheel `pitchwheel` | needs work | 12 |
| 77 | Scope `scope` | needs work | 12 |
| 78 | Slider `slider` | minor | 3, 14, 20, 24 |
| 79 | Macro `macro` | needs work | 3, 14, 20, 27 |
| 80 | Wave `wave` | minor | 14, 15, 20 |
| 81 | Random `random` | minor | 3, 10, 14, 15, 20, 24 |
| 82 | Number Pattern `numpat` | minor | 3, 17, 20, 31 |
| 83 | Output `output` | needs work | 5, 7, 22, 25, 32 |

### Risks I see

- **Changing defaults can change existing songs.** D114 provides the right precedent: preserve the heard value on load, then expose what the engine plays. Apply the same care to Mixer pan, master gain, and explicit effect defaults. Use real-song event replay alongside focused fixtures for the particular value being changed.
- **A correct event record can still produce a misleading audio picture.** Keep visual claims tied to their source. For Reverb, Phaser, Compressor, and FM, distinguish an illustrative curve from a measurement. Check audible behavior in the browser before changing DSP explanations beyond what the event and engine code establish.
- **A wider set of cable targets can admit values the manual control cannot produce.** Test continuous signals, stepped values, integer counts, Auto, and per-target bounds where a jack is added. Use the existing guard and bounded queries.
- **The saved audit notes and pictures describe several points in time.** `docs/ux/MODULE-AUDIT.md` still calls the new FM screen a mockup. D126–D128 and `src/fmdiagram.js` describe the committed screen. Use the source and decisions for implementation status, and the supplied sheets for visual observations.

### What I did not check

- I did not rerun the full bespoke 792-variant matrix after the commit. I checked each finding against the committed files and ran the current repository suite. I did not exhaust every cable permutation, imported value, modulation shape, or multi-cycle arrangement.
- I did not run a fresh browser, measure current clipping at each zoom or phone width, drag Arrange’s handle, or test with a screen reader. Those current UI conclusions are source inferences or observations from the supplied captures, as marked.
- I did not render or listen to PCM, compare browsers, operate MIDI or the microphone, or download and audition a GitHub WAV or sample pack. The GitHub Source fixture exercised generated code without downloading audio.
- I did not repeat the FM deep dive from handoff 0028. I checked the revised screen against the shared rules and marked superseded findings. The layout on a real phone and browser-specific FM sound remain outside this pass.
- I did not enumerate every unexposed Strudel function. The gap list is limited to capabilities that address a specific Patchboard task and can be checked against the installed engine.

Source: final message of the owner's local Codex session, 2026-12-14.

## Disposition

Checked by Claude Code on 2026-12-14 against 04532c9. "Ran" = reproduced by compiling or evaluating a patch; "read" = confirmed in the source; "not re-run" = taken from the report, to be reproduced before it is built. The first batch (F3, F8, F11, F13, F17, F24) was built the same day on the owner's go-ahead: tests in scripts/verify.mjs for F3, F8, F11 and F13; F17 and F24 checked in the browser. The rest waits for the owner.

F1: accepted, already done - resolved by D114; npm test passed.
F2: accepted, already done - D114.
F3: accepted (ran: a cabled Note Pattern's hidden text is used, with no warning) - first batch; src/compile.js accentSource; test in scripts/verify.mjs. The face and roll parts: not re-run, deferred.
F4: accepted, owner chose the wording fix 2026-12-14 - help corrected and a warning for sounds that cannot be kept (D130); the sound of saved patches is unchanged.
F5: accepted, owner chose "always scale" 2026-12-14 - the master volume is always .mul(postgain(v)) (D130). Strip pan inherit-or-centre: not re-run, deferred.
F6: accepted, already done - D124.
F7: accepted - built in part (D132): one shared note on every effect and a shared-orbit line on Delay and Reverb; overlap flags not built.
F8: accepted (ran: Echo and Loop at are applied to the trigger text; a Mixer drops the strip settings) - first batch: say so on the card and in issues; src/compile.js; test in scripts/verify.mjs.
F9: accepted, already done - D124.
F10: accepted - built (D132).
F11: accepted (ran: the left hand dictionary gives 0 events for Cm and no issue; ireal gives 5) - first batch; src/compile.js, src/modules.js; test in scripts/verify.mjs. Voicing mode and anchor fields: not re-run.
F12: accepted - built (D132): views say "played events from this branch"; a Scope taken over by a later one warns.
F13: accepted (read: threshold 0 draws as -20, phaser depth 0 as 0.75, reverb room 0 keeps a tail) - first batch; src/fxpics.js; test on the helpers.
F14: accepted - built (D131): pictures use what Sliders and Macros send; a changing cable is captioned as an example.
F15: accepted - built (D132).
F16: accepted - built (D131): Slice wording matches its cut rules; the picture follows every source and says when there are several.
F17: accepted (read: for the last block the drag formula gives a negative length) - first batch; src/board.js; the folded total not re-run.
F18: accepted - built (D131): cleared hit and sound text is a rest with a message; Take, Source and Mask say what to do.
F19: accepted - built (D131): Note filter says what it is doing; Arpeggiate shows custom text only in custom and marks an automatic count.
F20: rejected for the curve change (read: src/compile.js writes .pow(3) for a Macro on a log dial) - changing it changes the sound of saved patches. Say it in the Macro's help (wording pass).
F21: deferred - new jacks are new scope.
F22: accepted - built in part (D132): units in the readouts; range, coupling and third-value changes not built.
F23: accepted - built (D132), except Bank or GitHub file in the Source header.
F24: accepted (read: the mute button's title and icon are not refreshed) - first batch; src/board.js.
F25: accepted - built in part (D132): envelope summaries on the two Source sides not changed.
F26: needs the owner for aligning default keys; the rest deferred.
F27: accepted - built (D132), keeping Strudel words in the choices.
F28: deferred - new pictures after the fixes.
F29: accepted - built (D131): long captions wrap under the picture.
F30: accepted - built (D132): short help on the card, detail behind Read more.
F31: needs the owner - new controls (Reverse, Fit on GitHub files, filter release, delay sync).
F32: deferred - no change wanted now; "Expand rack to modules" is new scope.
Q1: accepted - see F23 and F25.
Q2: deferred - see F20 to F22 and F26.
Q3: accepted - wrong values first (F13), new pictures later (F28).
Q4: accepted - see F3, F4, F8, F11.
Q5: deferred - wording pass.
Q6: needs the owner - see F31.
Q7: accepted as a checklist for the wording pass.
