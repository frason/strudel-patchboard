# Design: the contextual final-voice tap

Status: **declined by the owner on 2026-11-30 (D43); kept for the record, nothing built. Measured prototype only (section 3).** Numbers marked (proposal) are not measured. This is item 4 of `docs/ROADMAP.md` section 8 ("two tap views") and the first prerequisite in the order the owner adopted (D13).

## 1. What exists and what is missing

`compileTap(graph, nodeId)` (D11, `src/compile.js`) is the **raw cable tap**: the pattern exactly as module `nodeId` leaves it, with only that module wired to a neutral Output. It answers "what does this cable carry?". It deliberately leaves out everything downstream (later transforms, effects, the Mixer, Duck, orbit, master volume) and only lists them under `outside`.

Missing is the other question, the one a person asks when listening to a song: **"what does this voice actually play in the song?"** A bass Melody Sequencer whose cable goes through a Fast, an Instrument, a Mixer channel at half volume and an Orbit plays something different from what the raw cable shows.

## 2. Definition

The **final voice** of a sound source `N` is the events that come out of the Output because of `N`, with the other sound sources not counted. It is an **event view** (the same record as the raw tap, `src/events.js`), not audio: it is what `queryEvents` returns for the board with the other voices taken out.

What it can honestly contain: every transform downstream of `N`, the instrument and effect values that are written as controls (gain, pan, lpf, speed, begin/end), the Mixer's channel gain and mute/solo, the master volume as a control. What it cannot contain, because they act on audio and not on events: reverb and delay mixing, Duck's sidechain, orbit sharing, the limiter. These are listed as `outside`, as D11 does, with the "partial" label kept.

## 3. Prototype and evidence (what I measured on 2026-11-30)

Method (scratch script, not kept): for each built-in lesson board with two or more sound sources (synth, sample, drums, samplesource, codesource), make one copy per source with **every other source muted**, compile each, evaluate in real Strudel over 4 cycles, and compare the union of those events (whole event with all control values) with the whole board's events.

Result: **14 of 18 boards are equal.** The four that differ show the two things a design must handle:

| Boards | Why they differ | What it needs |
|---|---|---|
| 2 (Sequence), 20 (FM sounds side by side) | A **Sequence** (`cat`) plays its voices one after another. A muted voice is dropped, so the others are played twice as often (24 events against 12 on lesson 2). The voice's *position in time* is part of its meaning. | A muted voice must stay in its slot as silence, not be removed. |
| 15 (Ducking), 16 (Trance) | A **Duck** module only writes anything when a kick (trigger) is plugged in: muting the kick silences the ducked voice (0 events against 20 and 146). | The ducked voice must still be compiled when its trigger is not counted. |

My first attempt also counted FM modules as voices and got eight apparent differences; those were my mistake (an FM module is part of a voice, not a voice) and are not in the table.

What the 14 equal boards cover (Banks, stack, a whole song with six voices, Harmony with a Key, Views, Instruments, Chords and arpeggios, FM envelopes, FM on separate orbits, the Mixer lesson, Random notes, the nine-voice Feature test) is only what the built-in boards contain. **It is not a proof for any board.**

## 4. Proposed compiler change

One compiler, two options on the existing `compile`/`compileTap` path (so the raw tap and the voice view cannot drift apart):

1. `voice: nodeId`: every sound source that is not upstream of `nodeId` is treated as muted. "Upstream" means the lineage of `nodeId` (its inputs and the Key, Slider or Macro that drive its parameters).
2. `keepSlots: true`: a muted voice inside a position-dependent combiner (Sequence `cat`, Arrange) compiles to `silence` in its place, so the others keep their turns. Today a muted source is dropped (`MUTE_KIND` 'silence').
3. `ducked: 'keep'`: a Duck whose trigger is not counted still writes its `.duck(...)`, `duckdepth` and `duckattack` controls on the ducked voice, and the trigger's own events are not in the result.

The result adds to `outside` a new field `mixedWith`: the other voices that share a downstream module whose behaviour depends on all voices together. Known case (inferred, not yet measured): **Arpeggiate** collects the notes of whatever reaches it into one chord, so voices merged before it cannot be separated. Others (any `collect`-like or cross-voice transform) are to be found by the property test in section 6. When `mixedWith` is not empty the view says so, shows the merged result and labels it "mixed with other voices", never a falsely clean one.

## 5. What the person sees (proposal)

- The x-ray menu on a module keeps **"Show what comes out"** (raw) and gains **"Show what this voice plays in the song"** for sound sources and for modules that lie on exactly one voice's path. The pinned x-ray says which of the two views it is, and its `outside` line lists what could not be included (reverb, delay, Duck, limiter, orbit peers).
- A voice that is muted, soloed out, or whose Mixer channel is muted shows empty with the reason ("muted in the Mixer"), not a blank picture.
- No new cable thumbnails: "show all cables" stays a separate item.

## 6. Tests that must exist before this ships

- **Union property:** for every lesson and every library board, the union of the final voices of all sound sources equals the whole board's events over N cycles (N proposal: 8), **or** the board is on a short, named list of boards where the view says `mixedWith`. A board that differs without being flagged fails the test.
- **The two measured cases:** a Sequence and a Duck board pass with `keepSlots` and `ducked: 'keep'` and fail without them (the table in section 3 as a test).
- **Mixer:** channel gain, mute and solo change the voice's events and its label; a Mixer with solo on another channel gives an empty voice with the reason.
- **Key, Slider and Macro** upstream: a parameter driven by a cable is part of the lineage and its value appears in the voice's controls.
- **Order of calls:** `every`/`off`/`jux`/`superimpose` downstream of a voice keep call order (D13 asked for this explicitly).
- **Two Outputs, a muted Output, no Output:** same behaviour as the raw tap (first Output only; an error message when there is none).
- **Real song replay** (importer rule): Corporeal, Oleander, Riding 46 and the nine-voice Feature test: the union of voices equals the board.
- **Performance:** one query per view as today; the x-ray's 40 ms hold-back (D12) applies unchanged. A voice view compiles the whole board once, so its cost is about that of reading the whole board; to be measured with `npm run perf:play`, not assumed.

## 7. Questions for the owner

1. **Mixer solo and mute:** when the voice is silent because of a solo elsewhere, show it empty with the reason (recommended), or show what it would play if heard?
2. **Master volume** (Output volume and master effects written as controls): include as controls on the voice (recommended, it is part of what the Output does), or leave out as the raw tap does?
3. **Which first:** this view, or "show all cables" (thumbnail per cable)? The roadmap lists this one as the prerequisite.

## 8. For Codex to review

- Is "mute every other sound source" the right definition of a voice, or is there a board where it gives a different answer from the real mix other than the Sequence, Duck and Arpeggiate cases above? Please try boards with Mixer solo, Orbit between voices, `jux`/`off`/`superimpose` after a merge, `segment` or `chunk` after a merge, and two voices on one Instrument.
- Is the list of things that act on audio and not events (section 2) complete?
- Which downstream transforms are not linear in the union of voices (anything that collects, samples or counts across voices)? A generated test over all transforms would settle it.
