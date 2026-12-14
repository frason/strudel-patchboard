# Icon audit (2026-12-14)

Question: replace the home-made icons with [Lucide](https://github.com/lucide-icons/lucide)? Nothing has been changed yet.

![now and Lucide side by side](icons/compare.jpg)

## What draws an icon today

| Source | Count | Where |
|---|---|---|
| Drawn set, `src/icons.js` | 27 | toolbar, tool switch, selection bar |
| Text characters (`▾ ⋯ ☰ ★ ← → ＋ × ✓ ♪ ● ■ ✎ ▭ ↶ ↷ ▲ ▼ ↯ ? S`) | about 25 | module headers, sound picker, take editor, record window, lists |
| One-off drawings in `src/board.js` (speaker, power) | 2 | module headers |
| Sound family drawings, `src/soundicons.js` | 25 | sound picker and sound button |
| Effect tiles, `src/fxrack.js` | 5 | Effects rack |
| Wave and filter shapes, `src/board.js` | 8 | wave buttons, filter type |

## Problems found

1. The same action is drawn two or three ways: undo (drawn in the toolbar, `↶` in the take editor, where it looks broken), close (drawn, `✕`, `×`), mute (drawn in the selection bar, a different speaker in module headers), add (drawn, `＋`).
2. Characters come from whatever font the computer has, so size, weight and alignment differ between Mac, Windows and phones. `▾ ▸` render very small.
3. `☰` means both "show the module list" and "list view".
4. Solo is the letter `S`, which does not say what it does.

The 27 drawn icons are already close to Lucide's style, so the toolbar would barely change. The gain is in the characters.

## Recommendation

| Do | What |
|---|---|
| Replace | All 27 drawn icons, the characters used as icons, and the speaker and power drawings |
| Keep our own | Wave and filter shapes (they show the sound), effect tiles, sound family drawings (Lucide has drum, guitar, piano and mic, but nothing for brass, winds, strings and others, and two styles side by side would look worse) |
| Keep as text | Arrows inside sentences and code, `×` for "times" (`×2`, `×½`) |

- Keep play, stop and record filled; Lucide draws them as outlines.
- Solo: `headphones`.
- How: the `lucide` npm package, importing only the icons used, behind the existing `icon(name)` function. Licence ISC (keep its notice). Adding the package is a download, so it needs the owner's yes.
- Test every changed button for its accessible name, and check 390 px width.

## Done (2026-12-14, D113)
The interface icons are Lucide. Kept as they were: wave and filter shapes, effect tiles, sound families, `×` for "times", the round `?` on inputs, `M` and `S` on Mixer strips, `m` on drum rows.

## Instruments: does Lucide have them?

![our family drawings next to Lucide](icons/instruments.jpg)

25 families. A fair Lucide icon exists for 8 (keys, guitar, voice, drums, synth, loops, pitched, other). Six are a stretch or wrong (`drumstick` is a chicken leg). Eleven have none: mallets, organ, bass, strings, brass, maracas, closed hat, open hat, cymbals, cymbal, tambourine. Lucide Lab (the extra set) has no instruments either.

**Recommendation:** keep our drawings for all sound families, redrawn to Lucide's rules (24 px grid, 2 px line, round ends) if they should match. Mixing 8 Lucide icons with 17 of ours would look uneven.

## Instrument icons: chosen (2026-12-14, D115)
Options: [icons/instrument-options.jpg](icons/instrument-options.jpg). What went in: [icons/instrument-mix.jpg](icons/instrument-mix.jpg), except Clap, which stays ours.
