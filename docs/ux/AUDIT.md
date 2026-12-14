# UX audit of Patchboard (13 December 2026, build at 5c50d88)

Scope: the board, all 83 module entries in `src/modules.js`, the module list, toolbar, popovers, dialogs, code panel, Take editor, Song form map, intro, learning path and static pages, at 1440×900 and 390×844.

**How it was checked.** The dev server was driven in headless Chrome at both sizes and the screenshots were read one by one (a selection is in `shots/`). Lessons were opened by their links. "Seen" means it is visible in a capture; "code" means read in the source.

**Not checked:** real fingers on a real phone or tablet, Safari and Firefox, keyboard-only and screen-reader use, a room with other people in it (join, people panel, pointers), the AI dialogs after a key is entered, the MIDI-file and audio-loop import dialogs, loading a real GitHub file into a Source or Slice, "Save as module" and saved-module groups. Do not read this audit as covering those.

Severity: **S1** gets in the way of the app's main job (building and understanding music) for most people. **S2** costs time or causes confusion often. **S3** is polish.

## Why it feels generic

1. **Every module is the same grey card.** In the default "calm" colours, title bars, borders and jacks of different kinds of module look alike; a Reverb and a Random Rhythm differ only by the words. (Seen: `shots/sequencers.jpg`, `shots/effects.jpg`.)
2. **The look is the stock dark node editor:** blue-grey slate, a dot grid, rounded cards with a soft gradient, curved cables. Nothing on screen says music, time or live coding until something plays.
3. **There is no system underneath.** `src/style.css` has 18 font sizes from 7 px to 24 px, 13 corner radii and 248 different hex colours. Small differences add up to a look nobody chose.
4. **One peach accent means everything:** brand, primary button, selected tab, lit step, knob arc, note cable, "not default".
5. **Time, the thing that makes this app special, is nowhere on the board.** There is no cycle or beat position in the transport; the only global feedback is a small scope and the word "playing".
6. **Modules are anonymous.** Two "Source" and two "Melody Sequencer" modules cannot be told apart by name anywhere.

## Ranked findings

### S1

| # | Finding | Evidence | Fix |
|---|---|---|---|
| A1 | **Nothing is readable at the zoom the app opens a lesson at.** "Fit" shows lessons at 30–37%: titles about 4 px high, knob labels under 4 px. The first thing a learner sees is a diagram they cannot read. | Seen: `shots/lesson-fit.jpg`; measured 33%, 30%, 37%, 30% for four lessons | A module needs a compact face for low zoom (name, one picture, main value) and a full face for editing. Never open below about 70%; scroll along the signal instead. |
| A2 | **Modules have no identity.** "Source", "Source", "Melody Sequencer", "Melody Sequencer"; the Song form map lists "Reverb, Filter, Source, Source, Source, Instrument"; the connect sheet offers "Euclid · in". | Seen: `shots/formmap.jpg`, `shots/phone-flow.jpg` | Give every module a name from its content ("Kick", "Bass line", "gm_piano"), editable, used in the header, code comments, form map, connect lists and minimap. |
| A3 | **The code panel, the point of the app, reads as a wall.** Each call carries a grey italic note inline, the same sentences repeat on every `$:` line, and code and prose wrap into each other. | Seen: `shots/lesson-fit.jpg`, `shots/phone-code.jpg` | One block per voice, headed by the voice name. Code on its own lines; the explanation for the line under the cursor or the playing line in one fixed place. Say what `$:` means once. |
| A4 | **The module list is a phone book.** 82 entries, names only, most are Strudel function names (Linger, Hurry, Inside, Press, Jux, Iter); a long scroll in a 172 px column. | Seen | Show about 12 starter modules by goal ("make a beat", "write a tune", "add space"), everything else under search. Each row gets a one-line plain description and a small picture. |
| A5 | **The add menu's first, preselected entry is "Strudel Code (pattern)"**, the most advanced thing there. Its right edge is also cut off ("Sour", "Wr"). | Seen: `shots/add-menu.jpg` | Order by usefulness; put the code module last; keep the popover inside the window. |
| A6 | **On a phone, Flow view shows wiring and no music.** Each card is a header and "→ Output / + send to…"; which drum, which tune, which sound are all hidden. | Seen: `shots/phone-flow.jpg` | Show a one-line summary and mini picture on every collapsed card (`bd hh sd hh`, the melody contour, the sound name), with mute on the card. |
| A7 | **Phone Board view controls collide:** Flow/Board, the hand and box-select tools and the zoom bar sit on top of one another. | Seen: `shots/phone-board.jpg` | One control strip; drop the hand/select pair on touch; put zoom in a menu. |
| A8 | **The Take editor on a phone leaves six notes of roll visible**, under five rows of toolbar, above the app's own toolbar. | Seen: `shots/phone-take.jpg` | Full-screen editor on narrow screens with a one-row toolbar (Draw, Select, Quantize, ⋯) and pinch zoom. |

### S2

| # | Finding | Fix |
|---|---|---|
| A9 | Eleven icon-only toolbar buttons with no groups. "Export" (arrow down) and "Import" (arrow up) are easy to swap; "New" empties the board and sits beside "Add". The intro needs a whole page to explain the icons. | Group them (board: Add, Undo, Redo; file: one menu with New, Saves, Import, Export; help: Learn; view: Code, Settings) and label the main ones. |
| A10 | Module header icons `S`, speaker, `▾`, `⋯` are tiny and faint; "S" (solo) is not explained on screen; `▾` (collapse) is a few pixels. | Show mute as one clear control; move solo and collapse into the menu or show on hover with 24 px targets. |
| A11 | Knob labels are Strudel call names in capitals: `DEGRADEBY`, `DELAYFEEDBACK`, `TREMOLODEPTH`, `PHASERCENTER`, `PWSWEEP`, `VIBMOD`, `ROOMSIZE`. Deliberate (`src/board.js:1225`) so the knob matches the code, but the plain names already written in `modules.js` ("feedback", "drop", "how far") are thrown away, and the web module pages use those plain names instead. | Show the plain name large and the code name small beneath it, or swap them when the code panel is focused. |
| A12 | Dropdown text is cut off: "shuffle: each sli", "chop: slices in o", "inside each cycle", "sweep each knob's", "made from the bars (hear exactly what you dra". "semitones" runs into its box. | Shorter option names with the long form as help; segmented buttons where there are 2–3 choices. |
| A13 | Text inside module pictures collides or runs off: Filter envelope hint, Compressor, Phaser, Note length, Sound picker search icon over its placeholder. | One caption line under each picture, outside the drawing. |
| A14 | With no Output the tempo box is empty and beats shows **2**, then 4 once an Output exists. | Show 120 / 4 greyed with "add an Output to set it", or keep tempo on the board and not in a module. |
| A15 | The empty board is one grey sentence that assumes a mouse and the side list. | Offer three starting points as buttons (a beat, a tune, open a lesson) plus "paste Strudel code". |
| A16 | The learning path is a 33-item dropdown with no progress, mixed with "About" and "Library". The lesson text is a small dim banner at the bottom of the code panel, headed "What you just learned" before anything has been done. | A lesson side panel: goal, two or three things to try, next/previous, ticks for done lessons. |
| A17 | Dialogs have no shared pattern: no close ✕, the main action looks like Cancel, Import has seven equal buttons, Grab and the AI key dialog are walls of caveats. | One dialog template: title, ✕, one primary button, secondary actions, caveats under "What this does and does not keep". |
| A18 | All four view modules (Piano Roll, Punchcard, Spiral, Pitch Wheel, plus Scope) are black boxes saying "press Start". | Draw the pattern while stopped (it is known without audio). |
| A19 | Transform modules have grey jacks ("through" type) until wired, so the colour system that teaches what connects disappears exactly where a learner needs it. | Colour by what the port accepts (split ring for more than one). |
| A20 | Controls that do nothing are shown anyway: Arpeggiate's "custom" field when the pattern is not custom; Slice's picture placeholder; greyed knobs on Phaser, Distortion. | Hide until relevant; fold rarely used knobs. |
| A21 | Two controls for one value: Instrument shows the envelope shape and, below, a folded "envelope 0.001 / 0.05 / 0.6 / 0.01" row; six wave buttons duplicate the sound card above them. | Keep the picture; drop the duplicates. |
| A22 | The FM module is several times larger than any other and carries a paragraph of instructions inside it. | Open FM in the bottom dock, like the Take editor; keep a small face on the board. |
| A23 | The minimap covers modules and the code resize area on a small window, and is 190×120 px even for two modules. | Show only when the board is larger than the view. |
| A24 | The multi-select bar wraps to three rows of nine equal buttons, Delete among them. | One row of icons with Delete set apart. |

### S3

| # | Finding | Fix |
|---|---|---|
| A25 | "B/C" beside the tempo means nothing. | "4/4" or "4 beats". |
| A26 | "rec", "templates", "→ Note Pattern", "about this module", "settings" are lower-case while others are not; "→ Note Pattern" looks like navigation but converts the module. | Sentence case; "Convert to Note Pattern" in the menu. |
| A27 | "about this module" takes a row on all 83 modules. | Put help behind `?` in the header or the menu. |
| A28 | Saves popover: "Nothing saved yet" and "Snapshots appear as you edit" with no times or previews later. | Small board thumbnails and relative times. |
| A29 | Settings is one long list of pairs with long grey paragraphs between them. | Tabs or short rows with help on demand. |
| A30 | Record dialog shows a raw browser error about MIDI permission while "computer keyboard" is selected (seen in headless Chrome; not confirmed in a normal window). | Ask for MIDI only when it is chosen. |
| A31 | Web module pages say "A effects module" (`scripts/build-docs.mjs`). | Fix the article. |
| A32 | Muted text is weak: default knob labels are 3.4:1 against the card, palette subheadings 4.1:1, at 10–10.5 px. | At least 4.5:1 and 11 px. |

## Every module

"Same as family" means the module has only the shared problems above (A1, A2, A10, A27) and nothing of its own.

### Write (9)
| Module | Specific issue | Fix |
|---|---|---|
| Melody Sequencer | Strong grid. "rep" row, side strip and "±0" are unexplained; step dots above are faint. | Label the octave strip; show "rep" on hover of a step. |
| Note Pattern | Two cut-off text dropdowns under a good picture; the velocity placeholder looks like real data. | Edit on the picture; text behind a "Text" toggle. |
| Take | Name, snap, earlier takes and settings crowd the card; "empty: click to add notes". | Card shows picture, Record, Edit; the rest in the dock. |
| Random Notes | "range" and "freeze" need the blurb to make sense; octave is the only visible choice, key is hidden. | Preview the notes it will play this cycle. |
| Random Rhythm | Two knobs and no rhythm shown. | Draw the current cycle's hits. |
| Key | Fine. Plain card for something that affects the whole board. | Show it as a board-wide tag on the modules it drives. |
| Chord Sequencer | Good tiles and progression picker; dots inside tiles are unreadable; "1" under each is unlabelled. | Label it "cycles"; show notes on hover. |
| Rhythm Sequencer | Three rows labelled rep / hit / len; hits are small for touch. | Bigger hit row; rep and len behind a toggle. |
| Hit Pattern | Clear picture; `x ~ x x` needs the blurb. | Click the picture to edit. |

### Sounds (4 tiles, 5 entries)
| Module | Specific issue | Fix |
|---|---|---|
| Strudel Code (pattern) | A plain textarea, 3 lines, no highlighting. | Same highlighter as the code panel. |
| Drum Machine | Row names are text boxes (`bd`, `sd`); no sound names or icons; `m`/`×` cramped; hint line under the grid is in jargon. | Icon + "Kick"; row mute as speaker; hint only on first use. |
| Instrument | Tallest card: sound card, envelope picture, six wave buttons, three knobs, two folds (A21). The sound name is truncated. | Sound, one picture, volume; the rest in an expanded view. |
| Source (Bank) | A switch, bank, sound card, pattern box, envelope picture and four knobs before it does the one thing "play bd". | Sound + pattern on the face; the rest expanded. |
| Source (GitHub file) | "Source" again; consent text over a fake waveform. | Name it "Audio file"; plain empty state. |

### Transform (34)
| Module | Specific issue | Fix |
|---|---|---|
| Fast, Slow, Repeat, Transpose, Linger, Hurry, Segment, Loop at, Press, Degrade, Note length, Late | One knob in a whole card (Late and Note length add a picture, which is good). No before/after. | A small chip that sits on the cable: "fast ×2". This is the single biggest saving of space. |
| Reverse, Palindrome | Cards with nothing but "about this module". | Chip on the cable. |
| Arpeggiate | "custom" always shown; "chord notes" greyed (A20). | Show the up/down shape as a picture. |
| Note filter | Keyboard of 12 labelled keys all lit looks like all picked; text below says to pick. | Empty until picked, with a clear selected state. |
| Strudel Code | Fine; no highlighting. | As above. |
| Swing | Good picture; caption overlaps it. | Caption below. |
| Shuffle, Inside, Chop | Option text cut off (A12). | Segmented control. |
| Sometimes, When, Every N, Chunk, Superimpose, Off, Jux, Iter | Each says "change / then / copy / right side" for the same list of changes, in different words and positions. Every N's cycle strip is the good one. | One shared "what happens" control and one shared cycle strip. |
| Euclid | Good: the circle picture. "settings" hides rotate. | Keep; add a playhead. |
| Mask, Add notes | A bare text box with mini-notation. | Step toggles with text as an option. |
| Slice | Good picture idea; placeholder text over it; needs a Source with a file, which is not offered. | Button: "add an audio file". |
| Echo | Three knobs, no picture, while Delay has one. | Reuse the Delay picture. |

### Combine (4)
| Module | Specific issue | Fix |
|---|---|---|
| Stack, Sequence | "in 1 / in 2" and an inputs dropdown. | Ports that grow as you plug in; show input names. |
| Mixer | The best module: colour per input, faders. Strips say "in 1" not what is plugged; `M`/`S` tiny. | Strip names from the source module. |
| Arrange | Three unlabelled "4" blocks. | Name sections; show a playhead. |

### Effects (20)
| Module | Specific issue | Fix |
|---|---|---|
| Filter | Two graphs stacked; the envelope one looks broken when off; caption runs off. | One graph; envelope appears when turned up. |
| Delay, Reverb, Distortion, Vibrato, Pulse width, Tremolo, Phaser, Compressor, Lo-fi, Pitch env | Good pictures, the app's most distinctive work. Each is drawn in its own style (teal, purple, orange) with captions of varying size; call-name labels (A11). | One picture style: same background, one signal colour, one caption line. |
| Harmonics | Strong; wave dropdown cut off; eight preset buttons wrap. | Presets in one menu. |
| Vowel | A dropdown of codes (`ae`, `uh`, `un`). | Buttons with "ah, ee, oo". |
| DJ filter | One knob labelled `DJF`; does not show which side is low-pass. | "Low ← → High" scale. |
| FM | See A22. | Dock editor. |
| Pan | One knob. | Chip, or a control on the Mixer. |
| Effects | Good tile rack; on/off is hard to see (all look alike). | Clear lit state. |
| Orbit | "orbit 2" is internal wiring. | Call it "effect bus"; offer it from Reverb/Delay when needed. |
| Acid | One knob `ACIDENV`. | Picture of the filter opening. |
| Duck | "trigger / ducked / orbit" with no picture of the dip. | Draw the pumping curve; hide orbit. |

### Views (5), Numbers (5), Output (1)
| Module | Specific issue | Fix |
|---|---|---|
| Piano Roll, Punchcard, Spiral, Pitch Wheel, Scope | Black until played (A18); small; no legend. | Resizable, draws when stopped. |
| Slider | min, max, a slider and the word "SLIDER". | Big slider, range as end labels. |
| Macro | Mode text cut off; does not list what it drives. | List the knobs it moves. |
| Wave | Good picture; "cycles" knob greyed looks disabled. | Do not dim default values this much. |
| Random | Six controls, one greyed. | Show only the ones for the chosen mode. |
| Number Pattern | Bare text box. | Bars per step. |
| Output | Looks like any other module although it owns tempo and volume. | A distinct "master" end of the board with meter and tempo. |

The "not default" dimming affects every knob: a knob left at its default is drawn at 55% with a dim label, which reads as disabled (seen on Freeze, Cycles, Room size, Ratio and others).

## Menus, popovers, dialogs and pages

| Surface | What is wrong | Fix |
|---|---|---|
| Module list | A4; subheadings 10 px; category dots are one colour per category and grey for Transform. | As A4. |
| Toolbar, transport | A9, A14, A25; status "ready/stopped" adds little; no cycle position. | Cycle and beat indicator beside Play. |
| Add menu | A5; blurbs cut mid-sentence. | Short descriptions written for this list. |
| Insert-on-cable picker | Full blurbs make each entry a paragraph; "Show descriptions" is the first control. | Same list component as the add menu. |
| Module menu (⋯) | Good and short. "Show what comes out" is a great feature hidden three clicks deep. | Show it on cable hover. |
| Cable + and × | Appear far from the pointer, easy to lose. | Show at the pointer. |
| Sound picker | Very good: search, categories, stars. Only the look: tall empty cards; "General MIDI" badge on 125 entries. | Compact rows. |
| Chord progressions | Good, visual. | Keep; use the same idea for drum and melody templates. |
| Learn menu | A16. | Lesson panel. |
| Saves | A28. | |
| Export | Clear text; long items wrap; file formats lead. | "Share a link" first. |
| Import | A17; also holds Record, Library, Audio loop and Rebuild, which are not imports. | Tabs: Paste code, File, Record; move Rebuild to the board menu. |
| Record | A30. | |
| AI helper | A wall of text before the key field. | Three bullets, rest under "Privacy". |
| Settings | A29; "calm/colourful" default makes modules look alike. | |
| Room start/join | Clear copy. The human check showed an error box on localhost (expected there; not checked on the live site). | |
| Library | Every entry has "Run the checks" first, a developer's action. | "Open" first with a picture; checks in a menu. |
| Grab / Bake | Caveats outweigh the controls. | Preview strip, then details on demand. |
| Snapshot | Good and handsome. Its colours and type differ from the rest of the app. | Use it as a model for the board's pictures. |
| Song form map | A2; a loop song is a solid block with a paragraph repeating it. | Voice names; hide the text version from sighted users. |
| Rebuild, shared board, lesson open | Clear text, weak button hierarchy. | A17. |
| Take editor (desktop) | Solid and dense; velocity lane and zoom sliders unlabelled; 7 bars of empty space for a 1-bar take. | Fit to length; label sliders. |
| X-ray panel | Useful; floats over the code. | Dock it. |
| Intro | Four pages of text; page 2 explains icons; page 4 is about rooms. | One page, then learn on the board. |
| About / Modules / Import pages | Plain and readable; no pictures of modules; "A effects module". | Add a screenshot per module. |

## What is good and must be kept

- The code and the board staying in step, with playing notes lit in both.
- The effect pictures, the Euclid circle, the Every N cycle strip, the chord progression picker, the sound picker, the rhythm snapshot.
- Plain-English help that says what a thing does and what it cannot do.
- Type-coloured cables, the plus on a cable, "show what comes out".
- Nothing downloads without asking.

## Suggested order

The owner asked for small changes, not a redesign (13 December 2026), so fixes here are meant inside the current look. See [OPTIONS.md](OPTIONS.md).

1. Contrast, sizes and quieter code explanations (A32, A3).
2. Names on modules, readable when zoomed out (A2, A1).
3. Add menu order and width (A5).
4. Toolbar and phone bar (A9).

## Corrections after Codex's review (handoff 0025)

- "Nothing says music until something plays" overstates it: piano rolls, envelopes, waveforms and rhythm pictures already do. The fault is that they are hard to read and ranked no higher than the chrome.
- "No system underneath" overstates it: `src/style.css` already has palette, signal-type and font tokens.
- Modules are not nameless everywhere: connection chips and sheets use `titleOf()`; headers and the map do not.
- A6: the phone Flow cards already have mute. The missing part is the summary.
- A17: `showModal()` already keeps Tab inside and restores focus. Repair and extend it, do not add a second one.
- A18: the Scope reads live audio, so it cannot be drawn while stopped; the other views can.
- A25: beats per cycle is not a time signature. Use "beats/cycle", not "4/4".
- Some fixes suggested above change layout or interaction (cable-mounted chips, full-screen Take editor, lesson side panel). They are outside the three small levels.
