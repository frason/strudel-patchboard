# Design: Sample Source (Feature H), GitHub only

Status: **revision 2, after Codex's review (handoff 0013, 2026-11-29). Nothing is built.** Revision 1 was reviewed by Codex; its findings are folded in below and marked (0013 F#). Decisions the owner still has to make are in section 10.

Everything here is a proposal. Numbers marked (proposal) are not measured.

## 1. What it is, and what it is not

Today a board can name a whole **sample pack**, `samples('github:user/repo')`. The import window asks first, the answer is remembered per pack (D5, `src/packs.js`), and the pack's own list file says what sounds exist.

A **Sample Source** is one audio file from GitHub that the person adds as a module, plays, trims, and then uses like a sound (play it, loop it, chop it).

Not in this design: analysing audio into editable events (stays in research, D25); local files, uploads, other hosts, shortened links, private repos, tokens; streaming or recording; audio bytes inside shared boards (a board stores a reference only).

## 2. The one accepted form, and one parser

```
github:OWNER/REPO@REF/PATH/TO/FILE.wav
```

- `OWNER`, `REPO`, `REF`, and every `PATH` segment use `[A-Za-z0-9_.-]` only. **A component that is only dots (`.` or `..`) is rejected everywhere: in OWNER, REPO, REF and PATH** (0013 F1: with REF `..` the spec `github:allowed/repo@../evil/main/tone.wav` is accepted by the revision 1 rules, but the browser's URL normalising fetches `/allowed/evil/main/tone.wav`, a different repository from the one shown). Limits: OWNER 39, REPO 100, REF 60, 1 to 6 PATH segments of at most 60, total 300. No `%`, `\`, `?`, `#`, `@` inside PATH.
- `REF` is a 40-character lowercase hex commit id, or a branch or tag name. A branch or tag is shown as "can change" (section 4).
- **One shared parser** is used by the importer, by `checkBoard` and by the engine entry point, so all three agree. It builds the address `https://raw.githubusercontent.com/OWNER/REPO/REF/PATH` itself and then **asserts the serialized path is exactly the expected one, with no username, password, query or fragment**. The consent text shows the identity the parser built, not the typed text.
- The fetch uses `redirect: 'error'`, `credentials: 'omit'` and `referrerPolicy: 'no-referrer'`. Codex observed that in Chromium and Safari a redirect makes the request fail without reaching the target (0013 Q2); Firefox is untested. A renamed repository can still be served by GitHub with no redirect (`twitter/bootstrap` is an example), so **we do not promise that the repository named is the repository that currently owns the name**.
- Extension: `wav` first (section 5). Other formats are a later decision.
- The existing pack form `github:user/repo[/branch]` stays as it is. Codex confirmed that pack examples fail the file parser and the reverse.

## 3. Where it lives in the graph, in the code and in the sound registry

- New module `samplesource` (category source). Parameters: `src` (the spec), `begin` and `end` (see trim below), and a derived name.
- **The compiled code contains only a generated sound name, never an address.** The guard needs no new allowed call. (Codex checked: `s("pbsrc_deadbeef")` and `s("totally_missing_sound")` both pass the guard today, so a guard pass is **not** evidence that a source is available or approved.)
- **Name = `pbsrc_` + the full SHA-256 of the canonical spec** (64 hex characters), not 8 (0013 F3: Codex found two valid specs with the same 8-character prefix after about 100,000 tries). A spec hash is not a content hash: a branch can return different bytes. Content hashes are recorded separately, only as provenance.
- **The registry owns the names.** The generated prefix is reserved: nothing else (a pack, a typed `samples()` call) may register a `pbsrc_` name, and registering a name that already exists with a different canonical spec is refused with a visible error.
- **Trim.** Strudel's `begin`/`end` are fractions of the file, not seconds (0013 F5). The module stores begin and end as fractions; the interface may show seconds computed from the decoded duration. A test has two differently trimmed modules sharing one decoded file.
- **Copied code loses the reference.** The code panel text has only the generated name. The board (and any shared board or export) carries a **dependency manifest** (spec, trim). Code copied alone will not play the file elsewhere, and the panel says so. The import directive `samples('github:...@ref/path.wav')` is an app feature, not native Strudel; it must not be described as playing on strudel.cc.
- `checkBoard` cleans the module: spec must pass the shared parser or is emptied, trim numbers clamped, unknown fields removed. No `allowed` or consent field is ever read from a board (section 4).

## 4. Consent is a loading rule, not text on a module (0013 F4)

One small **source manager** owns the whole path for each canonical spec: consent, bounded fetch, decode, registration. There is no second route: the original address is never handed to a general sample loader that could fetch again with different caps or redirect rules.

States per canonical spec: `new` (nothing happens, the module says "Not downloaded. Allow github.com/OWNER/REPO?"), `allowed` (fetch, decode, register), `declined`.

- A module the person **adds or edits themselves** (confirms the spec in the module's own field; not on every keystroke) is `allowed` by that act.
- A module that **arrives** (link, file, library, import, undo of someone else's board, AI helper) is `new`. **Permission is never restored from board data**: no serialized field can say "allowed".
- Resolving the revision 1 contradiction: the only thing that can make an arriving spec `allowed` is **this browser's own earlier approval** of the exact same canonical commit-pinned spec (kept in `localStorage`, up to 24 entries, a viewer's own record, not graph data). Branch and tag specs are never remembered: they ask each session and say "this file can change". A different REF, path or repo asks again.
- A `new` or declined module stays silent and does not block other music, even if another board used the same name earlier. Late results are dropped: switching the board or editing the spec while a fetch or decode is running cancels it and discards a late result; declining before it finishes leaves nothing registered.
- We promise **no unapproved Sample Source request**. We do not promise zero requests to GitHub: the engine already loads its default libraries.

## 5. Size, memory and decoding (0013 F2)

Codex showed that a 15,785-byte FLAC decodes to 34,560,000 bytes of audio in Chromium and Safari, and that a check after decoding runs after the memory is spent. A 5 MB download cap does not bound decoded memory, and decoding cannot be cancelled or capped once started.

So for a first version:
- **WAV only** (PCM; a small, fixed set of sample formats). The header is read **before** any decoding or allocation, and the file is refused unless channels, sample rate and frame count give at most **60 seconds and 30 MB** of decoded audio (proposal). This is a real pre-allocation bound; compressed formats cannot offer one and are left for a later decision. (Needs the owner: section 10.)
- Encoded bytes: 5 MB per file, counted while reading (also when there is no length header), enforced with **shared counters across concurrent requests**; at most 4 modules and 12 MB per board in total, enforced at run time (a board file cannot tell the sizes).
- **One decode at a time**, with a resident decoded-audio budget (proposal: 40 MB) and release/eviction when a board changes. The cache is kept in memory only; it counts toward the budget.
- A rejected file leaves no half-registered sound and a plain message on the module.

## 6. Privacy and what consent does and does not protect

Correction to D25 (confirmed by Codex from GitHub's documentation, not an audit of GitHub's logs): a fetch from `raw.githubusercontent.com` is seen by GitHub and its network; a repository owner normally sees only aggregate traffic, not visitors' IP addresses. D25's sentence is corrected accordingly.

Consent still protects: no download the person did not allow; a branch changing after sharing (the commit form and the "can change" label); size and decoding cost; time and data. It does not protect against GitHub knowing which file was fetched, nor against a recording someone else owns: the module text says that using a sound is the person's responsibility for its licence.

## 7. Share links and the library

- A share link carries the dependency manifest (spec, trim) and no bytes. The toast ("sample packs are not included") also says audio files are not.
- A library board that uses a Sample Source names a commit id. Its evidence label gains "required sounds available". A file that no longer loads gives the missing-sample message, not silence.

## 8. Answers received (handoff 0013)

Codex answered all eight questions; the outcome is in sections 2 to 5. In short: Q1 form check had a real path defect (fixed above); Q2 redirects refused in Chromium and Safari, Firefox untested; Q3 no CSP change needed (`connect-src` already lists `raw.githubusercontent.com`); Q4 32-bit names collide (fixed); Q5 consent must be a loading invariant (section 4); Q6 post-decode limits do not protect memory (section 5); Q7 consent keyed on the exact spec is right, and the contradiction is now resolved; Q8 keep the guard unchanged, and bind emitted names to a manifest.

## 9. Tests that must exist before this ships

- The shared parser: a table of valid and hostile specs, run through the importer, `checkBoard` and the engine entry point, including Codex's `github:allowed/repo@../evil/main/tone.wav`, `REF=.`, `github:trusted/..@attacker/repo/main/tone.wav`, `%2e%2e`, empty segments, query and fragment, 61-character segments, 7 segments, Cyrillic lookalikes, trailing dots, and pack specs failing the file parser. The serialized path must equal the expected path.
- Names: the two specs that collide on 8 characters give different names; a pack or typed `samples()` cannot register a `pbsrc_` name; a conflicting registration is refused.
- Consent: arrival is `new` whatever the board says; own edit is `allowed`; a branch ref never persists; declining before a fetch ends leaves nothing; board switch during fetch drops the result; preload of a denied dependency does nothing; an exact approved commit spec is `allowed` on reload and a different REF asks.
- Limits: header preflight refuses a WAV over 60 s or 30 MB before allocating; byte counting without a length header; two parallel fetches share the counters; one decode at a time; eviction.
- Trim: begin/end fractions, two modules sharing one decoded file.
- Round trip and export: the manifest survives share and reopen; code copied alone says it cannot play the file.
- Real-Strudel reference: a valid native sample mapping to the same audio, compared on events and on audio boundaries, not events alone.
- Playback: a board with `new` modules plays the rest with no fetch and no console error; the performance harness with one decoded file shows no new skipped notes.

## 10. Questions for the owner (answered 2026-11-30, see D30: WAV only, local files out, both branch and commit, caps as listed)

1. **WAV only first?** It is the only format with a bound on memory before decoding. MP3, OGG and FLAC would come later, after a separate decision. (Recommended: WAV only.)
2. **Local files** stay out until GitHub files work (D25). (Recommended: out.)
3. **Branch or commit only.** Allow branch names with the "can change" label, or commit ids only. (Recommended: allow both.)
4. **Caps**: 5 MB per file, 60 s and 30 MB decoded, 4 files and 12 MB per board, 40 MB resident. Fine to start, adjust after measuring?

## 11. Not decided here

Trim and chop interface, waveform drawing, loop points, a "Pin" button that rewrites a branch to a commit id (needs `api.github.com`, which is not in the CSP and is not proposed). Each is a later, separate design.
