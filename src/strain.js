// Easing the drawing when the page cannot keep up (D140). Notes are scheduled by the same page that draws the scopes, punchcards, cable dots and the
// output waveform, so when notes arrive late or the page stalls while playing, the drawing is slowed down in steps and the sound gets the time back.
//   level 0: everything at the screen's own rate
//   level 1: the live drawings every 2nd frame, at most 25 cable dots
//   level 2: the live drawings every 4th frame, no cable dots or flashes
//   level 3: the live drawing is switched off, the same as Animations off in Settings (D145)
// Trouble moves it up one step (at most one step every 8 seconds, so each step has time to help); a long calm stretch moves it down one step.
// Nothing here touches the sound, the board or the code.
export const STEPS = [1, 2, 4, 4];            // draw one frame in this many
export const DOTS = [80, 25, 0, 0];           // most cable dots on screen at once
export const UP_EVERY_MS = 8000, CALM_MS = 90000;
export function createStrain({ now = () => Date.now(), onChange = () => {} } = {}) {
  let level = 0, lastUp = -Infinity, lastTrouble = -Infinity, eased = 0;
  const move = (to) => { if (to === level) return; level = to; onChange(level); };
  return {
    get level() { return level; },
    get easedTimes() { return eased; },
    // something went wrong while playing (a note arrived late, the speakers ran dry, the page stalled)
    trouble() { const t = now(); lastTrouble = t; if (level < STEPS.length - 1 && t - lastUp >= UP_EVERY_MS) { lastUp = t; eased++; move(level + 1); } },
    // call often: steps back down once it has been calm for a while
    tick() { const t = now(); if (level > 0 && t - lastTrouble >= CALM_MS && t - lastUp >= CALM_MS) { lastUp = t; move(level - 1); } },
    reset() { lastTrouble = -Infinity; lastUp = -Infinity; move(0); },
    // true on the frames that should draw
    draws(frame) { return frame % STEPS[level] === 0; },
    maxDots() { return DOTS[level]; },
    // true while the live drawing should be off altogether (step 3)
    get still() { return level >= STEPS.length - 1; },
  };
}
// Lighter sound (D145). When the speakers keep running dry even though the drawing is already off, the audio itself is too heavy for the computer.
// Then the number of notes sounding at once is capped (the oldest die out first, as in Strudel's setMaxPolyphony). Back to normal after a calm stretch.
export const LIGHT = { UNDERRUNS: 3, WITHIN_MS: 30000, CALM_MS: 120000, VOICES: 12 };
export function createLight({ now = () => Date.now(), onChange = () => {} } = {}) {
  let on = false, hits = [], last = -Infinity;
  return {
    get on() { return on; },
    // the sound broke up; `maxed` is true when the drawing is already at its last step
    trouble(maxed) { const t = now(); hits = hits.filter((x) => t - x < LIGHT.WITHIN_MS); hits.push(t); last = t; if (!on && maxed && hits.length >= LIGHT.UNDERRUNS) { on = true; onChange(true); } },
    tick() { if (on && now() - last >= LIGHT.CALM_MS) { on = false; hits = []; onChange(false); } },
    reset() { hits = []; last = -Infinity; if (on) { on = false; onChange(false); } },
  };
}
// Early warning (D144): the audio clock should advance one second per second of page time. When it falls behind over a few seconds, the audio
// thread is starved and the sound is already slowing, before any note has been skipped. Feed it the audio clock now and then; it answers true once
// per slipping window. A window is WINDOW_MS long, the first SETTLE_MS after play starts are ignored, and the audio must run below SLIP of real time.
export const DRIFT = { WINDOW_MS: 4000, SETTLE_MS: 8000, SLIP: 0.99 };
export function createDrift() {
  let start = null, mark = null;
  return {
    sample(audioSec, pageMs, playing) {
      if (!playing || !Number.isFinite(audioSec)) { start = null; mark = null; return false; }
      if (start === null) start = pageMs;
      if (pageMs - start < DRIFT.SETTLE_MS) { mark = null; return false; }
      if (mark === null) { mark = { a: audioSec, p: pageMs }; return false; }
      if (pageMs - mark.p < DRIFT.WINDOW_MS) return false;
      const ratio = (audioSec - mark.a) / ((pageMs - mark.p) / 1000);
      mark = { a: audioSec, p: pageMs };
      return ratio < DRIFT.SLIP;
    },
  };
}
export const strain = createStrain();
export const light = createLight();
