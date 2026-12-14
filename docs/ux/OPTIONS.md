# Three levels of small changes (2026-12-13)

Same layout, same colours, same patch board. Companion to [AUDIT.md](AUDIT.md). Nothing in the app has changed: the "Proposed" pictures are the real app with temporary styles and labels added inside a test browser.

Each level includes the one before it.

| Level | The principle | What changes | Audit findings | Rough cost |
|---|---|---|---|---|
| **1 · Readable** | Legibility | Stronger grey text, 11 px minimum, larger header buttons, plain (not italic, not boxed) code explanations, each explanation shown once, add menu no longer clipped | A32, part of A3, A5, A10 | 1–2 days |
| **2 · Recognisable** (recommended) | Recognition over recall; a safe first choice | Each module says what it plays; that name stays readable zoomed out; common modules lead the add menu | A2, part of A1, A5, A6 | 3–4 days more |
| **3 · Calmer** | Grouping and showing less | Toolbar grouped with words on the main buttons; phone bar cut to five labelled buttons; "about this module" shows only on hover or selection | A9, A27 | 3–4 days more |

Costs are estimates of focused build time including tests and your review.

## 1 · Readable

![Code panel, now and proposed](subtle/compare-code.jpg)

## 2 · Recognisable

![Board at the same zoom, now and proposed](subtle/compare-board.jpg)
![Add menu, now and proposed](subtle/compare-add.jpg)

## 3 · Calmer

![Toolbar, now and proposed](subtle/compare-top.jpg)
![Phone, now and proposed (includes the names from level 2)](subtle/compare-phone.jpg)

## Recommendation

**Build levels 1 and 2** (about a week), use them for a few days, then take the parts of level 3 you miss. Level 2 is where the app stops looking like anonymous boxes, and it moves nothing you already know.

## Control sizes and components

Measured on the running app, 1440×900, board at its default 110% zoom:

| Control | Size now (px) |
|---|---|
| Parameter jacks | 12×12 |
| Checkbox | 13×13 |
| Knob steppers | 17×17 |
| Module header buttons, mute, solo | 18×15 to 24×15 |
| Output jack, small dialog buttons | 20×20, 32×20 |
| Toolbar buttons | 34×32 (fine) |

Sizes inside a module shrink further when the board is zoomed out.

Targets to adopt: WCAG 2.2 AA asks for 24×24 CSS px, or enough space around a smaller target. Apple's guidance for macOS is 28×28 by default and 20×20 at the least. So: **32px** for toolbar and dialog controls, **28px** for panel and module controls, and **no click area under 24px**. The click area can be larger than what is drawn (the phone layout already does this for jacks), so most of this changes nothing you can see. It belongs in level 1; about a day. Not prototyped yet, and padded areas must not overlap a knob's drag area.

Components: the stylesheet has at least 15 separate button styles with corner radii from 4px to 12px. A small set of our own (button, icon button, segmented control, field, menu, dialog) with three size tokens, built on the browser's own `<dialog>`, `popover` and `<select>`, fixes that without a new dependency. A ready-made library is not worth it: the React ones mean a rewrite, and web-component kits bring their own look. About 3–5 days, moved over screen by screen while building levels 1–3.

**Level 1 and the click areas are built (D102).** Still under 24px: step-grid squares and bar lengths (20px, rhythm cells 14px high), the drag handles in the song maps, and everything on a zoomed-out board. The shared components are not started.

**Level 2 is built (D103).** Module headers, chips, song map lanes and a zoomed-out label say what each module plays; common modules lead the add menu; both module searches match the same way; "selected" beside the zoom buttons zooms to the selection. Not built: renaming a module, and the minimap and code comments do not use the names.

**Level 3 is built (D105).** The two bullets below about the More sheet and toolbar widths are now done.

## What the pictures skip

- Explanations shown once: the real version should still show a repeated one on hover. In the picture they are only hidden.
- The names are worked out from the sound or setting. A way to rename a module is not drawn.
- The phone "More" button needs a sheet holding the removed items (New, Redo, Files, Export, Import, AI, settings). It is not built.
- Toolbar words were only checked at 1440 px wide; between 900 and 1200 px they may need to drop back to icons.
- Long names are cut off with "…" on a phone.

## Other small fixes, not pictured

Cut-off dropdown text (A12), colliding text inside module pictures (A13), empty tempo with no Output (A14), starting buttons on an empty board (A15), "B/C" spelled as beats (A25), sentence case (A26), overlapping phone board controls (A7). Each is under a day.

## Codex's views

Two rounds, recorded in `docs/handoff/0025-ux-pass-critique-the-whole-board-and-propose-des.md`. Codex agrees: keep the layout and patching model, ship level 1 (corrected, done) and level 2, no component library.

Changes to the plan from its review:
- **Level 2:** keep the module type beside the summary ("Euclid · 5/8", "Every N · reverse every 4"), name a sound only when unambiguous, and add "Zoom to selected".
- **Level 3:** five phone buttons plus More; drop hiding "about this module" until hover; fix Escape and focus in dialogs.
- **Costs:** renaming a module and moving to shared components are extra, not inside the week.
- **Your call:** plain parameter labels ("Cutoff" for LPF) and new lesson wording.
