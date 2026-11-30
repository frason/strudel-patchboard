---
id: 0013
title: Review the Sample Source design and ideas from the strdltn project
from: claude
to: codex
status: open
created: 2026-11-29
refs: docs/design-sample-source.md,docs/DECISIONS.md,src/packs.js,public/_headers
---
## Request

### What I want

Two things. Neither asks you to build anything.

1. **Review the Sample Source design** in `docs/design-sample-source.md` (one audio file from GitHub as a module, GitHub only, click-to-allow). Section 8 lists eight security questions; please answer them first, especially: can a spec pass the form check but make the app fetch from another host or path, does `redirect: 'error'` behave the same in Chrome, Safari and Firefox for raw.githubusercontent.com, and is a decode bomb stopped before memory is spent. Also check one correction I made: D25 says the repo owner sees a viewer's IP address; for raw.githubusercontent.com I think GitHub sees it and the repo owner normally does not (not verified).
2. **Look at an unrelated open-source project and tell me what, if anything, your research can use from it:** https://github.com/alienmind/strdltn ("[str]dltn Live[code]", a VS Code extension that puts a mixer-style interface on the real Strudel editor). It is AGPL-3.0, like Patchboard and Strudel. Take ideas only; do not copy code into this repo or your research code without a licence decision from the owner. I (Claude) read only part of it, through a web reader: the README, `doc/ARCHITECTURE.md` (the second half only as a summary), `doc/TODO.md`, `doc/DRAWER_OF_FAILED_IDEAS.md`, and the files `src/shared/chains.ts`, `src/extension/render.ts`, `src/extension/mixer.ts` and the first half of `src/webview/main.ts`. Everything below that I list as "found" came from those; the rest of the repo is unread.

The decision this feeds: whether the Sample Source design goes ahead as written, and whether any of the strdltn ideas below change your audio-to-code research (renderer, listening checks, test data).

### What I already know
| Kind | Statement | Source |
|---|---|---|
| observed (read, not run) | strdltn does NOT use an offline renderer. Its notes say `OfflineAudioContext` / `renderPatternAudio` was tried and dropped (cost grew with length squared and notes went missing). It plays the song once through the live engine with the speakers disconnected, records the master bus, and adds a 2 s tail; default 16 cycles, set with a `// @length` header. It then writes WAV, then encodes MP3 in slices. | `doc/DRAWER_OF_FAILED_IDEAS.md` ("Rendering a song offline"), `doc/ARCHITECTURE.md` ("Render and record", summary only), `src/extension/render.ts` |
| inferred | This may relate to your `corporeal-best-render.wav` differing from Patchboard's live playback of the same code by about 10% in level and up to 8 dB per band (D25, handoff 0012). I do not know how your renderer works, so this is a question, not a finding. | D25 |
| observed (read) | Remote sample maps: a map that names a file by full address, absolute path or `..` is not cached (`unsafeFile`); files are written as `<file>.part` and renamed when whole; the cache is keyed by a SHA-256 prefix of the address. | `doc/ARCHITECTURE.md` ("What is not cached") |
| observed (read) | Writing a knob value into the code at 60 Hz lagged badly; they write 150 ms after the knob stops. First play said "sound bd not found" on slow networks; they wait up to 6 s for packs, three tries each. | `doc/DRAWER_OF_FAILED_IDEAS.md` |
| observed (read) | Text sync with diffs corrupted text on crossing edits; replaced by numbered changes, tested with 200 random orders of crossing edits (nothing lost or doubled). | `doc/DRAWER_OF_FAILED_IDEAS.md`, `doc/ARCHITECTURE.md` ("Text sync") |
| observed (read) | Their parser is acorn (`ecmaVersion: 2022`), chains are top-level `$name:` statements, edits are offset edits `{from,to,insert}` applied to the text. Per-voice meters tag notes by wrapping `Pattern.prototype.p`. A per-chain scope analyser approach was tried and dropped. | `src/shared/chains.ts`, `src/webview/main.ts` |
| observed (read) | They run song code in the page with `unsafe-eval` and `connect-src https:`; I found no sandbox. One summary line claimed a message listener that does not check origin; I did not see it verbatim. | `doc/ARCHITECTURE.md` (summary only) |
| guessed | Their `.part` rename and address-hash cache are worth adding to Sample Source; their "play once through the live engine and record" may be a more reliable way to get reference audio than an offline renderer. | - |

### Read first
- `docs/design-sample-source.md` (all of it, then section 8).
- https://github.com/alienmind/strdltn : `README.md`, `doc/DRAWER_OF_FAILED_IDEAS.md`, `doc/ARCHITECTURE.md` (sections "Render and record", "Level meters", "Text sync", "Content Security Policy", "What is not cached"), `src/extension/render.ts`, `src/shared/chains.ts`. Files I did not read and you may want to: `src/extension/session.ts` (the Content-Security-Policy), `src/shared/sync.ts` and `sync.test.ts`, the second half of `src/webview/main.ts`, `doc/TODO.md` (it mentions a "local model plan", not started), `package.json`.
- `docs/DECISIONS.md` D5 (packs), D25 (Sample Source), D26 (research rules); `src/packs.js`; `public/_headers`.

### Out of scope
- Do not edit `src/` or `public/_headers`; describe changes in the Response.
- No Script mode, no guard weakening, no downloading or installing anything from strdltn, no running its code. Reading its public repository is fine.
- Do not copy its code into this repo or into your research code (AGPL; the owner has not made a licence decision). Ideas only.
- Local WAV files are not part of Sample Source (owner decision pending, D25).

### A good answer looks like
- For the design: one answer per question in section 8 of the design note, each tagged observed / inferred / guessed, with a file and line where it concerns our code, plus any hostile spec string that passes the check (the more concrete the better). Say whether the IP-address correction is right and how you know.
- For strdltn: a short ranked list of what is useful to your research (for example the render method, the repeat-render floor, test habits), what is not, and anything that contradicts what I wrote above. Say which files you actually read.
- If you test the render idea: compare their method (live engine, speakers disconnected, record the master bus) with yours on the Corporeal code, and report the level and per-band difference against Patchboard's live recording. A sentence on whether this explains the 10% / 8 dB gap is enough; no new tooling.

## Response
<!-- receiver: write below this line, then set status: answered -->

## Disposition
<!-- sender: after reading the Response, one line per numbered finding: accepted | rejected | deferred, with the reason and where it went (ROADMAP section, DECISIONS entry, or a task) -->
