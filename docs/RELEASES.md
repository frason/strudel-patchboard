# Release notes

What changed for the people using Patchboard, in plain words. One entry per release.

How it works (the owner's checklist is in docs/RELEASING.md):
- While you work, add a line under **Unreleased**. Start it with New, Fixed, Changed or Note, then a colon.
- To release: `npm run release` (it checks everything, then stamps **Unreleased** as the next release).
- The app shows the latest release in Settings, with a "What's new" button that lists these notes.

## Unreleased

- Changed: Patchboard has a new wordmark in the top bar (the "o" is a patch-cable jack) and a matching browser tab icon.
- Fixed: Dials on Transpose, Fast, Slow, Euclid, Every, Chop and many other modules now turn smoothly. They used to move once and then let go, so turning one took many drags.
- Fixed: Typing a note into the code (such as eb2) did nothing on boards like the Filter lesson, where the board has a separate Filter module that the code reads as part of the Instrument. The edit now reaches the Melody Sequencer, with flats shown as their sharps (eb2 as d#2).
- Fixed: A note written with a flat (eb2, bb3), as in several lessons, now shows on the Melody Sequencer grid. It used to get no square and a stray dot at the bottom of the view bar.
- Fixed: In the Melody Sequencer, the lowest view (C1) could not show the notes under it (C0 to B0), so a note there had no square to click. The view bar now goes one octave lower.
- Changed: In the Melody Sequencer, steps that play a note outside the view no longer get an arrow square or an "above/below this view" line (the scroll bar beside the grid already shows every note). A click on a square only ever adds or removes a note on that row.
- Changed: In the sequencers, a step that is held by the note before it now says so when you hover it (and how to free it: shorten that note).
## r2 · 2026-12-18
- New: "What's new" in Settings lists the release notes, and the link ending in #whatsnew opens it directly (the window has a Copy link button).
- New: The GitHub file Source has a fit setting, like the Sample module: turn it on to stretch a loop over its step.
- New: The drawing has a third step when the page is too busy: the live drawing switches off until things calm down. If the sound still breaks up, at most 12 notes sound at once for a while ("Lighten the sound when busy" in Settings turns this off).
- Changed: A knob that a cable drives says so when you hover it (it cannot be turned by hand while the cable is in).
- Changed: Space plays and stops after you click a button with the mouse. A button you reached with the keyboard still keeps Space.
- Fixed: Going from Flow to Board no longer resets the zoom to 100%.
- Fixed: The menu bar no longer shifts under the pointer while recording (the timer has a fixed width).
- Fixed: The hand cursor only shows where a module can be dragged (its title bar).
- Fixed: Dragging a module is much lighter, which helps the sound stay smooth while you move things around.
- Fixed: Stop could be undone by a change that was still being applied; it now wins.

## r1 · 2026-12-17

The first entry. It covers the recent run of performance work for big boards.

- New: The importer writes out Strudel helper functions that take settings (defaults, destructuring, ??, ternaries, scales lookups), so more pasted songs convert without leftovers.
- New: The drawing eases itself when the page cannot keep up (fewer frames and cable dots), and comes back after a calm spell. Settings has "Ease animations when busy".
- New: A warning appears as soon as the audio clock starts to slip, before notes are skipped.
- Fixed: Big boards skip fewer notes: wide views (Piano Roll, Scope) ask only for the line they show, only while on screen, and changing the board no longer redraws every cable.
- Fixed: A short link made from the same board opens without asking when the board is empty or already that board.
