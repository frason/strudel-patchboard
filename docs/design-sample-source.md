# Design: Sample Source (Feature H), GitHub only

Status: **draft for review by Codex. Nothing is built.** Written 2026-11-29 after the owner's decisions in D25 (GitHub only, design first, click-to-allow, size cap, narrow guard change, no other host or URL form).

Everything below is a proposal. Numbers marked (proposal) are not measured. Things marked (untested) must be tried before code is written.

## 1. What it is, and what it is not

Today a board can name a whole **sample pack**, `samples('github:user/repo')`. The import window asks first, the answer is remembered per pack (D5, `src/packs.js`), and the pack's own list file says what sounds exist.

A **Sample Source** is one audio file from GitHub that the person adds as a module, plays, trims, and then uses like a sound (play it, loop it, chop it). It is the smallest step beyond packs: one named file instead of a pack's list.

Not in this design:
- Analysing audio into editable events (stays in Codex's research project, D25).
- Local files, uploads, URLs on other hosts, shortened links, private repos, tokens.
- Streaming, recording, live input.
- Writing bytes into shared boards (a board stores a reference, never audio).

## 2. The one accepted form

```
github:OWNER/REPO@REF/PATH/TO/FILE.EXT
```

- `OWNER`, `REPO`: same character rules as `PACK_RE` (`[A-Za-z0-9_.-]`, owner up to 39, repo up to 100).
- `REF`: a 40-character lowercase hex **commit id**, or a branch/tag of `[A-Za-z0-9_.-]` up to 60. A branch or tag is accepted but shown as "can change" and never allowed silently (section 4). A commit id cannot change, so it is what a shared board should carry.
- `PATH`: 1 to 6 segments of `[A-Za-z0-9_.-]` each up to 60, no segment that is only dots, no empty segment, no `%`, no `\`, no `?`, no `#`, no `@` inside the path. Total length cap 300 (proposal).
- `EXT`: one of `wav`, `mp3`, `ogg`, `flac` (proposal; `decodeAudioData` support differs by browser, untested for flac).
- The app builds the fetch address itself: `https://raw.githubusercontent.com/OWNER/REPO/REF/PATH`. The person's text is never used as a URL. The host is a constant. Redirects are refused (`redirect: 'error'`), so a repo cannot send the browser somewhere else.

The existing `github:user/repo[/branch]` pack form stays exactly as it is. The two forms are told apart by the `@`, and one function decides which a string is, so a pack spec can never be read as a file spec or the other way round.

## 3. Where it lives in the graph and in the code

- New module `samplesource` (category source). Parameters: `src` (the spec above), `from` and `to` (trim, seconds, numbers with a cap), `name` (derived, not typed).
- It compiles to a sound name only: `s("pbsrc_<first 8 hex of sha-256 of the spec>")`, plus `.begin()/.end()` for the trim. **The compiled code never contains `samples(...)` or any address.** The engine registers the file out of band, in the same place packs are registered (`src/engine.js`, near `addPacks`), after consent and after the decode checks in section 5.
- Because the compiled code contains only a name string, the guard needs **no new allowed call**. The narrow guard change the owner asked for is therefore small: the importer (not the guard) learns to read `samples("github:owner/repo@ref/path.wav")`-style lines into a `samplesource` module when the spec passes the form check, and leaves everything else as code. For Codex to challenge: is it really true that `s(name)` already passes the guard for any string, and is a sound name that does not exist a silent no-op or an error?
- `checkBoard` (`src/share.js`) cleans the module: spec must pass the form check or is dropped to empty, trim numbers are clamped, unknown fields are removed.

## 4. Consent (the click-to-allow part)

State per spec (exact string, including `REF`), kept in `localStorage` key `pb.sources` (proposal: up to 24 entries):

| State | Meaning | What plays |
|---|---|---|
| `new` | spec seen, never answered | nothing, the module shows "Not downloaded. Allow github.com/OWNER/REPO?" with an Allow button |
| `allowed` | the person said yes in this browser | downloads and plays |
| `declined` | the person said no | nothing, module shows why, Allow still available |

Rules:
- A module the person **adds themselves in this browser** (types or picks the spec in the module's own field) is `allowed` by that act, with the repo name visible in the field.
- A module that **arrives** by a link, a file, the library, undo of someone else's board, or an import is always `new`. Never auto-allowed, even if the same repo was allowed for a different file or a different `REF`.
- A branch or tag `REF` never becomes `allowed` for the future: it asks again each session and the board says "this file can change". A commit id is remembered.
- Consent is shown with the repo name and `REF`, not with a file name alone. The size is shown after the first request (section 5), and the fetch is not repeated for a bigger file than the cap.
- Pressing play on a board with `new` modules plays the rest. It does not ask a second time and does not block the music.

## 5. Size, type and decoding limits (proposal, all untested)

- One file: at most 5 MB downloaded. Check `Content-Length` when present and also count bytes while reading, abort when the count passes the cap. A response with no length is read the same way.
- Decoded audio: at most 60 seconds and 30 MB of samples. Longer files are refused, not truncated, so the trim never lies.
- Per board: at most 4 Sample Source modules and 12 MB downloaded in total. A shared board over this is cleaned by `checkBoard` (extra modules emptied, not deleted).
- Content type from the server is not trusted. Decoding must succeed with `decodeAudioData`; failure is a visible message on the module ("could not read this audio file"), not a console error.
- One cached buffer per spec in memory for the visit. Not stored in IndexedDB (proposal; keeps the privacy and quota story simple). Refresh discards and fetches again.

## 6. What this does and does not protect (a correction)

D25 says a viewer's browser contacting someone else's repo shows the viewer's IP address to the repo owner. For files fetched from `raw.githubusercontent.com` that is probably not right: the request goes to GitHub, so **GitHub** sees the address and the file asked for, and the repo owner normally does not. I have not verified GitHub's logging; Codex should check before this sentence is repeated anywhere.

What clicking-to-allow does protect, which is why it stays:
- The viewer's browser does not contact GitHub for a board the viewer has not agreed to open fully.
- A branch can change after a board is shared. The commit-id form and the "can change" label address that.
- A file can be large, or malformed audio. The caps and the decode check address that.
- A board must not be able to make the browser spend data or time silently.

What it does not protect: GitHub knows which file you fetched. The audio itself may be someone else's recording. Showing the repo name does not make the content licensed. The module text should say that using a sound is the person's own responsibility for its licence.

## 7. Share links and library boards

- A share link carries the spec and trim only. The existing toast ("sample packs are not included") is extended to say files are not included either.
- Library boards that use a Sample Source must name a commit id, and their evidence label gains "required sounds available" as already planned in ROADMAP section 7.9. A library entry whose file no longer loads shows the missing-sample recovery message (ROADMAP section 10), not silence.

## 8. Security review questions for Codex

1. Is the form check complete? Please try to build a string that passes the check but makes the app fetch from a host other than `raw.githubusercontent.com`, a different path than the person sees, or a URL with credentials or a query. Include unicode lookalikes, `%2e`, trailing dots, very long strings and strings that pass a pack check but should fail a file check.
2. Does `redirect: 'error'` behave the same across Chrome, Safari and Firefox for `raw.githubusercontent.com`? Are there raw-file redirects (for example renamed repos, large-file storage pointers) that would break legitimate files, and is breaking them the right choice?
3. Is the CSP already enough? `connect-src` in `public/_headers` already lists `https://raw.githubusercontent.com`. The design adds no host. Does reading the body as a stream and decoding in the page have any other CSP implication?
4. Can the compiled name `pbsrc_<hash>` be made to collide with a built-in sound or with another file's name, and what happens then?
5. What happens when one board has `new` modules and the person presses play: any chance of a silent fetch (prefetch, warm-up, the engine's preload of "the sample files a piece needs")?
6. Is a decode bomb (small file, huge decoded size) stopped before memory is spent? Is 60 seconds and 30 MB the right bound, and is the decode in the main thread acceptable for 5 MB?
7. Is consent keyed on the right thing (exact spec with `REF`)? Would keying on repo make the owner's life easier in a way that is still safe?
8. Is putting the registered name in compiled code the right split, or should the guard know about files so a board's code and its sources can never disagree?

## 9. Tests that must exist before this ships

- Form check: a table of valid and hostile specs, the same table through the importer, `checkBoard` and the engine entry point (so all three agree).
- Consent state machine: arrival is `new`, own add is `allowed`, branch refs never persist, declining does not fetch, an allowed spec stays allowed after reload, a different `REF` asks again.
- Size and type: a mocked fetch with a body over the cap, no length, wrong type, truncated audio, and a decode failure. None may throw outside the module's message.
- Round trip: board with a Sample Source, share link, reopen, same spec and trim, no bytes in the link.
- Real-song replay: an imported song that uses `samples('github:...@ref/...wav')` produces the same events as the original code (importer rule from CLAUDE.md).
- Playback: a board with `new` modules plays the rest with no fetch and no console error; the performance harness with one decoded 5 MB file shows no new skipped notes.

## 10. Open questions for the owner

1. **Local WAV files.** D25 says GitHub only. Local files never touch the network, so they are less risky on the fetch side but have the same decode risks and cannot be shared. Keep them out until after GitHub files work? (Recommended: out.)
2. **Branch or commit only.** Allow branch names for convenience with the "can change" label, or accept commit ids only? (Recommended: allow both, as above.)
3. **Caps.** 5 MB per file, 4 files and 12 MB per board, 60 s per file. Fine to start, adjust after measuring?

## 11. Not decided here

Trim and chop user interface, waveform drawing, loop points, a "Pin" button that rewrites a branch to a commit id (needs a lookup against `api.github.com`, which is not in the CSP and is not proposed). Each is a later, separate design.
