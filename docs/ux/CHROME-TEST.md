# Making a piece in Patchboard, in real Chrome (13 December 2026)

Build tested: the working tree at 127.0.0.1:5175 (5c50d88 plus uncommitted D102 and D103), Claude in Chrome, viewport 1316×698, starting with the intro and then **New**. The music was built with the visible interface only.

**I could not hear anything.** The music is judged from the generated code, the on-screen playback (lit steps, moving dots on cables, highlighted code, the scope) and the console messages I read, which held no errors (one "skip hap: still loading").

Another session edited `src/naming.js`, `src/formmap.js` and `src/style.css` during the test (about 9:40 to 9:48 pm), and the page reloaded at about 9:46. The board survived; undo history did not. Afterwards I re-read the source behind problem 3 and the weak names: the `.n-far` rule and the name rules quoted here are unchanged, and `src/main.js` and `src/board.js` were not touched. I did not re-run those steps in the browser.

## What I built

Drums with a reverse every fourth cycle, a bass line an octave down through a low-pass filter, and a C G Am F progression on recorded piano with reverb.

```js
setcpm(120/4)

$: chord("<C G Am F>")
  .voicing()
  .s("piano")
  .room(0.5)

$: n("0 ~ 0 ~ 4 ~ 3 ~")
  .scale("C3:major")
  .transpose(-12)
  .s("sawtooth")
  .lpf(800)

$: stack(
  s("bd")
    .struct("x ~ ~ ~ x ~ ~ ~"),
  s("sd")
    .struct("~ ~ x ~ ~ ~ x ~"),
  s("hh")
    .struct("x ~ x ~ x ~ x ~")
)
  .every(4, rev)
```

From the code it should work as a piece. One musical weakness: the bass repeats C C G F under every chord, and nothing helps a bass follow a progression.

## Verdict

A piece with three parts, two effects and a change over time is reachable without writing code. Templates, chord names, the sound picker, "plus on a cable", editing a number in the code and the playback lights all worked well. The trouble is in the gaps between those: knowing whether anything can sound, seeing all the notes you have, and keeping the board readable while you add to it.

## Problems

S1 stops or misleads the main job, S2 costs time often, S3 is polish. "Audit" says whether [AUDIT.md](AUDIT.md) already has it.

### S1

**1. Play says "playing" when nothing can sound.** Audit: no.
Steps: New → Drum Machine → Play. The status says "playing" and the playhead runs, but there is no Output, the scope is flat and the code reads "Add an Output module and wire a sound into it".
Fix: when nothing reaches an Output, show that in the status next to Play (the code panel already has the words). Adding and wiring an Output with the first sound module would remove the step, but that changes behaviour.

**2. The Melody Sequencer hides notes that still play.** Audit: partly (strip and "±0" unexplained), ranked there as minor.
Steps: add a Melody Sequencer, click a lower cell of the side strip. The grid goes blank and looks cleared; the notes still play. Add notes there and each step becomes a two-note chord (`[-14,0]`). The "Bass line" template showed 2 of its 4 notes. A cell marked ▲ or ▼ moves the view when clicked and does not place a note (`src/board.js:1650`), so a run of clicks landed in another octave than the one I was looking at.
The strip reads as an octave control. There is no octave control, so I added a Transpose module to make a bass.
Fix: title the strip "view"; show "2 above ↑ / below ↓" on the grid edge; do not move the view under the pointer; add "octave" beside key and scale.

**3. Zoomed-out labels let clicks through to controls you cannot see.** Audit: no (new in D103).
Steps: tidy until below 60%, click near the right of a module's label to select it. An invisible button answers; I collapsed an Instrument this way. `.n-far` has `pointer-events: none` over the header and top of the module (`src/style.css:1487`).
Fix: let the label take the click (select and drag only).

### S2

**4. New modules land on top of others.** Audit: no.
Output covered the drum machine; the Melody Sequencer covered Output. Fix: place in the nearest free spot.

**5. Cable + and × are hard to get.** Audit: partly ("appear far from the pointer").
After **tidy** the gap between two modules is so small that both buttons sit half under them (seen at 87%). At 34–42% it took several tries to hit a cable at all.
Fix: draw the buttons above modules, at the pointer, with a wider cable hit area.

**6. Tidy and fit make the board unreadably small or covered.** Audit: A1, A23.
Six to nine modules tidy to 30–46%. Fit tucks the top module under the Flow/Board buttons, and the minimap covers module controls.

**7. The zoom buttons move.** Audit: no (new in D103).
"selected" appears and disappears with the selection, shifting −, %, + sideways. I aimed at **fit** and hit the percentage.
Fix: keep the button in place, dimmed when nothing is selected.

**8. Song form map is hard to find and says little here.** Audit: no (A2 covers only its names).
It is only in the Output module's ⋯ menu. It opens empty while playing and says "Press Read again" above a button named **Read the map**. It explains dragging part edges when there are no parts. My `every(4, rev)` does not show, because the map counts note starts.
Fix: put it beside the transport; hide the part text without an Arrange; use one name for the button; say that reordering does not show.

**9. Output is hard to find.** Audit: partly (A4).
It is last in the module list and not in the add menu's first screen. Searching "out" listed Note Pattern, Hit Pattern and others first, matched on description.
Fix: name matches first; offer Output in the add menu while the board has none.

### S3

| # | Problem and steps | Small fix | Audit |
|---|---|---|---|
| 10 | Intro: **Next** moves up between pages 1 and 2. A second click at the same spot fell outside and closed the intro. | Fixed height for the intro. | no |
| 11 | A first visit opens a lesson, not an empty board; after **New** the tempo box is blank and the "Empty patch" toast covers the zoom bar. | Show 120 greyed; lift the toast. | A14 (tempo only) |
| 12 | Clicking a knob's number does not let you type. Cmd+A then selected all five modules and raised the bar with Delete. I typed −12 in the code instead. | Click the number to type. | no (A24 is the bar) |
| 13 | A module's ⋯ menu has no "add effect after"; the cable is the only way to insert. | Add that menu item, opening the same picker. | no |
| 14 | A red "notes skipped" appeared while hovering sounds in the picker. | Do not report previews, or say "loading sound". | no |
| 15 | The insert picker opens with paragraph-long descriptions. | One line each. | yes (menus table) |

## Module names (level 2)

**Helped.** "kick · snare · hat", "C G Am F", "reverse every 4", "low-pass 800 Hz", "Piano" and "−12" made the zoomed-out board readable, and the song map lanes (Piano, Sawtooth, kick · snare · hat) and narrow Flow chips much clearer. This is the best part of the build.

**Weak or misleading.**
- "C major" on a new Melody Sequencer names the key, which every melody shares.
- "for Sawtooth" says where the notes go, not that they are a bass line.
- Two new Instruments both read "Sawtooth" until one sound was changed (D103 records this).
- In the header at normal zoom the words are often cut: "kick · snare…", "for Sa…", "C G A…".
- At 34% the labels are clear but cover the controls (problem 3).

Small fix: for a note source, add its range to the name ("low · for Sawtooth").

## Narrow window

The Chrome window would not resize (the viewport stayed 1316 px), so I loaded the app in a 700×696 frame on a blank page of the same origin, using a script. That tests the narrow layout, not a real narrow window or touch.

- Flow view is readable and the names in the chips work well.
- The Flow/Board buttons float over the lowest card and its jacks.
- Board view stacks Flow/Board, the hand tools and the zoom bar over modules (A7).
- The code view is comfortable and Play stays reachable.

## Not tested

Sound by ear; a real narrow window, phone or touch; keyboard only; Arrange and song parts; Take; lessons and the Learn menu; Saves; rooms, share links, AI helper, import and export (excluded or not needed).

## Fixed after this test (not committed)

- Problem 3: the zoomed-out label now takes the press; it selects and drags the module, so nothing hidden under it answers.
- Problem 7: "selected" stays in the zoom bar, greyed when nothing is selected.
- Problem 9, the search part: descriptions are matched only from four letters, so "out" finds modules by name. Offering Output in the add menu is not done.
- Problem 1: the status says "no Output", "not wired" or "silent" instead of "playing" (D104).
- Problem 2: a line under the grid counts the notes outside the view and brings them into it; marked squares no longer move the view (D104). There is still no octave setting.
