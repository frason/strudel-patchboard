# Patchboard intro video (about 90 s): script and shot list

Status: draft 9 (2026-12-08) has the owner's two screen recordings cut in, with their sound; the song is shortened to about 4 s, and rows 10 and 11 have captions and cuts timed to the voice (`CUES` in the renderer; update it if those voice files are regenerated). Lines 1-6, 8 and 11 are approved; **lines 7 and 10 are new and await the owner's approval**. Rows 7 to 11 were renumbered (old row 7 is now 8, old row 8 is now 11). Voice is the owner's, cloned locally by Chatterbox Turbo (`~/Developer/chatterbox-tts/speak.py`, outside the repo); files are `.video/voice/<row>.wav`. Line 1 is the owner's pick, take C (`.video/voice-options/line1-C.wav`: lowercase "strudel", seed 3), starting 1 s in; regenerating it with `speak.py` would give a different take. Re-render: `node --import ./scripts/stub-loader.mjs scripts/video-render.mjs` (captures: `video-shots.mjs`, `video-clips.mjs`).
Decisions so far: about 90 seconds, stock AI voice first (swap in the clone later), mixed capture (Claude captures UI shots and code-panel edits, owner records the song build with real sound), rendered to MP4 with ffmpeg.

## Message (what a viewer should remember)
1. Patchboard is a patcher that writes **readable Strudel code** while you build, and you can edit that code too.
2. It is a **way to learn** Strudel: modules show what each part does, pictures show the sound.
3. Build a song in a minute.

Keep claims to what the app does today. Confirm each one on screen before it is narrated; cut any line the capture cannot show.

## Narration (target about 215 words, 2.4 words per second)

| # | Time | Narration | Picture |
|---|------|-----------|---------|
| 1 | 0:00-0:08 | "Strudel is a powerful way to make music with code, but it can be hard to learn, and easy to get wrong." | Ken Burns slow push on the owner's screenshot of strudel.cc (`.video/shots/strudel-cc.webp`), then the Patchboard board. |
| 2 | 0:08-0:18 | "Patchboard is a visual patcher. You connect modules, and it writes the Strudel code for you." | Pan across the board; code panel beside it. |
| 3 | 0:18-0:32 | "The code stays readable, with a plain explanation beside each call. Change a number there, and the knob on the board follows." | Screen capture: the code panel enlarged, the Instrument module beside it. `.lpf(900)` is edited to 2400 and the LPF knob follows. |
| 4 | 0:32-0:44 | "Turn a module off and it is not deleted, it is commented out, so your code and your ideas stay in place." | Screen capture: switch an effect off, line becomes a `//` comment, switch back. |
| 5 | 0:44-0:54 | "It teaches as you go. Pictures show what an envelope or a pitch bend does to the sound, and the x-ray shows what comes out." | Ken Burns over the Pitch env picture, then the x-ray. |
| 6 | 0:54-1:02 | "The Key module sets the scale for everything plugged into it, so notes stay in tune." | Screenshot: Key plugged into Random Notes, locked selects. |
| 7 | build | "Start with an empty board. Drag in modules, plug them together, and the code appears." | `.video/build.mov`, jump cuts and sped up: modules dragged in and cabled. |
| 8 | build | "Let's build a song. A drum pattern, a bass line, a melody in key, one effect, and play." | Same recording: reverb, two sounds, the filter, play. |
| 9 | play | "" | Same recording at normal speed with its own sound. |
| 10 | strudel.cc | "It's real Strudel, too. One click opens your song on strudel.cc, and it plays there." | `.video/open.mov`, page load cut out; its own sound when play is pressed. |
| 11 | close | "Already know Strudel? Paste your code in. Want company? Open a room and play together. Patchboard, free in your browser." | Import dialog, then Rooms page, then logo and the site address. |

## Shots to capture (Claude, scripted, after the perf test finishes)
- S1 strudel.cc screenshot, supplied by the owner (replaces the earlier neutral mock, 2026-12-08).
- S2 board screenshots at 2x: full board, Key + Random Notes, Pitch env picture, x-ray open, Rooms intro page.
- S3 code panel clip: add module, edit a line in the code panel and watch the board update, switch an effect off and on.
- S4 import dialog with a pasted Strudel snippet.

## Owner's recordings (2026-12-08, with system audio)
- `.video/build.mov`: the song build and playback (232 s source, about 10 s of it playing).
- `.video/open.mov`: "Open in strudel.cc" and playing it there (19 s source).
- The cut times are in `cuts` in `scripts/video-render.mjs`.

## Production pipeline
1. `brew install ffmpeg` (not installed yet).
2. Voice: macOS `say` as the stand-in now; ElevenLabs or a local clone later by replacing the audio files only. Narration is one text file per row so a re-render is cheap.
3. Ken Burns: ffmpeg `zoompan` on each screenshot, 1920x1080, 30 fps.
4. Captions burned in from the same narration text.
5. Output `.video/patchboard-intro.mp4` (git-ignored).

## Open items
- Owner to approve or edit the narration.
- Music bed: use only audio made in Patchboard itself (no licensing questions).
- Real screen capture of the app needs the CPU free: wait for the long perf test.
