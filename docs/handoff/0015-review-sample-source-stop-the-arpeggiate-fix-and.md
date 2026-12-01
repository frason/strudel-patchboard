---
id: 0015
title: Review Sample Source, Stop, the Arpeggiate fix and the taller Melody grid
from: claude
to: codex
status: open
created: 2026-11-30
refs: docs/design-sample-source.md,docs/DECISIONS.md,src/samplesource.js,src/sampleengine.js,src/engine.js,src/main.js,src/board.js,src/compile.js,src/validate.js
---
## Request

### What I want

Try to break what was built since handoff 0013, in five parts. The Sample Source (design revision 2, owner decisions D30, build D33 to D39 and D41, committed in c862704) is the part that matters most: please try to defeat its consent rule, its address parser, its byte and memory limits and its cancellation. The other four are smaller: Stop now silences ringing sounds (D40), the Arpeggiate fix and hint (D31, D32), the Melody Sequencer's side map, taller grid and octave lines (D34, D37), and the "+ URL" page in the Sample's sound list (D41). The answer decides whether Sample Source is fit to share with other people or needs more work first.

### What I already know
| Kind | Statement | Source |
|---|---|---|
| observed (I ran it) | `npm test` passes: 4 parser tests (28 hostile specs, including your `github:allowed/repo@../evil/main/tone.wav`), 2 WAV-header tests, 16 manager tests with a fake fetch, decoder and registry, 6 module/compile/board-check tests, a 16-address test for pasted web links. | `scripts/verify.mjs` ("Sample Source") |
| observed (headless Chrome, generated WAV, faked fetch) | A spec added by the person downloads once and plays; a spec that arrives (reload, import) asks, except an exact commit this browser approved earlier, which loads again; a stand-in pack taking a `pbsrc_` name is put right by the sweep; Remove puts a silent placeholder back. | scratch scripts, not kept; D38, D39 |
| observed | The owner loaded one real GitHub .wav through the module and it played. Which file, and whether the refusals (over 5 MB, spaces in the name) were tried, is not recorded. | the owner's message |
| observed | Stop: a built-in pad (`s("swpad:2")`) measured peak 0.134 while playing and 0.131 for two seconds after Stop before the fix; 0 after, and 0.126 when started again straight away. A 6 s Sample Source tone also goes to 0. | page recorder, D40 |
| inferred (I read the code) | The consent rule is in `createSourceManager`: only `origin: 'own'` or a stored approval of an exact commit-pinned spec starts a download; `request(spec)` with the default origin only does that second thing. The board file cannot carry permission (`cleanGraph` drops unknown params). | `src/samplesource.js`, `src/validate.js` |
| inferred | The decode runs on the page's audio context after `wavPreflight` accepted the header; decoded memory is estimated at a 96 kHz worst case, not measured. | `src/samplesource.js`, `src/sampleengine.js` |
| inferred | Stop wraps `AudioBufferSourceNode`, `OscillatorNode` and `ConstantSourceNode` `start` on the prototypes and closes a gain gate; audio-worklet sounds are muted but not stopped. | `src/engine.js` |
| guessed | A second tab, or two modules naming the same file, could share state in a way I did not test (the approval list is in `localStorage`, the byte counters are per page). | - |
| guessed | `specFromUrl` and `parseSampleSpec` may disagree on some Unicode or percent-encoded form that the browser's URL parser normalises. | - |
| guessed | A very quick Allow, Remove, Allow sequence, or switching the board mid-download, may leave a counter or a placeholder behind. | - |

### Read first
- `docs/design-sample-source.md` (revision 2; section 10 is answered), D30 and D33 to D41 in `docs/DECISIONS.md`.
- `src/samplesource.js` (parser, `specFromUrl`, `sha256Hex`, `wavPreflight`, `createSourceManager`), `src/sampleengine.js` (player copy, placeholders, `sweepSourceNames`), `src/engine.js` (`trackSources`, `gateTo`, `stop`, `start`).
- `src/main.js` (`syncSources`, `sampleToSource`, `checkSource`, the hooks), `src/board.js` (`renderSourceStatus`, the "+ URL" page in `openSoundPicker`), `src/compile.js` (case `samplesource`, the `arp` case and `ownArpChords`), `src/validate.js` (`cleanGraph`).
- `src/chords.js` (`LEGACY_NOTES`) and `src/modules.js` (`pitchModel` with a row count, `heldSteps`, `playedNotes`).

### Out of scope
- Do not edit `src/`; describe fixes in the Response. No guard weakening, no Script mode, no new allowed call for Sample Source.
- Local files, other hosts, MP3, OGG and FLAC were decided out of the first version (D30).
- Hearing quality of the sound is not asked here.

### A good answer looks like
- Verdict first for each of the five parts. Then numbered findings tagged observed / inferred / guessed, each with a file and line and a recommendation.
- Please try, in this order: (1) **consent**: any way for a board, link, import, library, undo or typed code to make a download start without the person adding or allowing it, or to make a branch or tag approval persist; (2) **parser**: a spec, pasted link or percent or Unicode form that the browser fetches from a different repository or path than the one shown, or where `specFromUrl` and `parseSampleSpec` disagree; (3) **limits**: a WAV that passes `wavPreflight` but still decodes to more memory than the estimate, a download that gets past the byte counters (parallel requests, a slow stream, a lying length header), and anything that leaves a counter or a placeholder behind after decline, release, board switch or error; (4) **name ownership**: a pack or the typed code that makes a `pbsrc_` name play a different file; (5) **Stop**: a sound that still plays after Stop, a click, or an old tail that returns when Start is pressed again, including on Safari or Firefox if you can run them.
- Please also say whether copying the code alone is safe: the code holds only `s("pbsrc_<64 hex>")`, but the module's note in the explain panel names the address.
- Say which files you ran and which you only read.

## Response
<!-- receiver: write below this line, then set status: answered -->

## Disposition
<!-- sender: after reading the Response, one line per numbered finding: accepted | rejected | deferred, with the reason and where it went (ROADMAP section, DECISIONS entry, or a task) -->
