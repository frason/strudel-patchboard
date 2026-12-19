import { wake as wakeAnims } from './anim.js';
import { changesBetween, playShowMe, stopShowing } from './showme.js';
import './style.css';
// A pinch on a trackpad arrives as ctrl + wheel. The board zooms itself; whatever it does not handle must never zoom the whole page (that hides the top bar).
document.addEventListener('wheel', (e) => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
if (import.meta.env.DEV) import('./capture.js');   // developer-only audio capture; stripped from the build
import { createStore, storage } from './store.js';
import { createRoomUI } from './roomui.js';
import { createBoard, buildPalette, h, openSoundPicker } from './board.js';
import { nothingToHear, moduleRank, STARTERS, CODE_TYPES } from './naming.js';
import { createCodePanel } from './codepanel.js';
import { createEngine } from './engine.js';
import { sourceManager, ensurePlaceholders, soundPicture } from './sampleengine.js';
import { parseSampleSpec, sampleNameSync, specFromUrl } from './samplesource.js';
import { createViews } from './views.js';
import { icon } from './icons.js';
import { presetCells } from './chords.js';
import { getPrefs, setPref, onPrefs, DEFAULT_PREFS } from './prefs.js';
import { strain, light, createDrift, LIGHT } from './strain.js';
import { loadCatalog, onCatalog, soundsFor, sampleItems, SAMPLE_CATS } from './catalog.js';
import { INSTRUMENTS, CATEGORIES as INST_CATS } from './instruments.js';
import { compile, EMPTY_NOTE } from './compile.js';
import { shortCode } from './shortcode.js';
import { strudelFile, parseImport, b64 } from './io.js';
import { importStrudel, skippedAsComments } from './importer.js';
import { numberTarget } from './codenums.js';
import { applyCodeEdit } from './reconcile.js';
import { tapBpm } from './tap.js';
import { queryPatch, layoutSnapshot, drawSnapshot } from './snapshot.js';
import { patchText, checkSync } from './textsync.js';
import { LESSONS, lessonFromHash, lessonHash } from './starters.js';
import { patternToDrums } from './todrums.js';
import { loopToPattern, resultToTracks } from './onsets.js';
import { CONVERTERS } from './convert.js';
import { openRecorder } from './recordui.js';
import { createTakeDock } from './takedock.js';
import { auditionGraph, arranges, sectionOf } from './audition.js';
import * as MY from './mymodules.js';
import { mergeGraph } from './recorder.js';
import { approvePacks, approvedPacks } from './packs.js';
import { chatPack } from './aidocs.js';
import { createXray } from './xray.js';
import { openGrab } from './grabui.js';
import { evidenceFor } from './evidence.js';
import { isTooDense, MAX_EXPANDED } from './guard.js';
import { buildFormMap, drawFormMap, describeMap, MAP_LENGTHS } from './formmap.js';
import { createSongBar } from './songbar.js';
import { makeShareFragment, readShareFragment, describeBoard, checkBoard, SHARE_PREFIX } from './share.js';
import { shortIdOf, makeShort, loadShort } from './shortlink.js';
import { parseReleases } from './releases.js';
import RELEASES_TEXT from '../docs/RELEASES.md?raw';
import { turnstileOn, mountTurnstile } from './turnstile.js';
import { loadLibrary } from './library.js';
import { sliderValues } from './slider.js';
import { wavBytes, recordingSeconds, recordingName } from './wav.js';
import { noteName } from './takecode.js';
import { parseMidi, pickGrid, isMidiFile } from './midifile.js';
import { cleanParams, LIMITS } from './validate.js';
import { flipSource } from './sourceswitch.js';
import { getAI, setAI, clearAI, consumeAiNotice, AI_MODELS, askAI, extractCode, stripCode, reviewPrompt, parseReply, lintStarter, STARTER_SYSTEM, REFINE_SYSTEM, REVIEW_SYSTEM } from './ai.js';
import { thirdStops, defaultParams, FM_ALGORITHMS, fmLinkKey, SCALES, MELODY_TEMPLATES, DRUM_PRESETS, FM_PRESETS, SOMETIMES_FNS, EVERY_FNS, pitchModel, X_STATES, parseX, leafAt, stepHas, CATEGORIES, MODULES, MUTE_KIND, NOTE_NAMES, MAX_TRACKS, resizeTracks, resizeCells, fmt, cellNotes, noteRank, ENV_KEYS, soundEnv } from './modules.js';
import { effectiveKey, makeNode, nodeById, wiresFrom, duckStrips, wiresInto, uid, validateShape, normalize, whyNot, clone, insertPlan, spliceInto, removeNodesBridged } from './graph.js';

// Link to this app's source code (the AGPL asks public copies to offer it). Fill in once the repository exists.
const SOURCE_URL = 'https://github.com/frason/strudel-patchboard';

// ---------- state ----------
const startHash = location.hash;   // what the address said when the page opened (a lesson link is read from here: the first lesson shown below would otherwise rewrite it)
storage.capturePrevious(); // before the first autosave of this session overwrites it
const saved = storage.autosaved();
let startGraph;
let firstLesson = null;
try {
  if (saved) { startGraph = validateShape(saved); normalize(startGraph); }
} catch { startGraph = null; }
const droppedAtStart = startGraph && startGraph.dropped && startGraph.dropped.length ? startGraph : null;
if (!startGraph) { firstLesson = LESSONS[0]; startGraph = firstLesson.graph(); }

const store = createStore(startGraph);
setTimeout(() => { if (consumeAiNotice()) toast('For safety, saved API keys are no longer kept by default. If you use the AI helper, paste your key again (tick "Remember on this device" to keep it).', [], 14000); }, 1200);
setTimeout(() => droppedAtStart && noteDropped(droppedAtStart), 800);
const engine = createEngine();
if (import.meta.env.DEV) { window.__engine = engine; window.__lessons = () => LESSONS.map((l) => ({ title: l.title, code: compile(l.graph()).code })); }   // developer-only, for audio capture experiments
let showNotes = localStorage.getItem('pb.notes') !== '0';
let evaluated = { code: '', segments: [] };
let current = compile(store.graph);

// ---------- My modules: the saved list ----------
function myLibrary() { try { const v = JSON.parse(localStorage.getItem('pb.modules')); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; } }
function saveLibrary(all) { try { localStorage.setItem('pb.modules', JSON.stringify(all)); return true; } catch { return false; } }
function putModule(recipe) { const all = myLibrary(); all[recipe.id] = recipe; return saveLibrary(all); }

// ---------- layout ----------
const app = document.getElementById('app');
const playBtn = h('button', { class: 'play-btn', id: 'play', title: 'Start (Space)', 'aria-label': 'Start' });
const recDot = h('i', { class: 'rec-dot' }), recText = h('span', { class: 'rec-text' }, 'rec');
const recBtn = h('button', { class: 'rec-btn', id: 'rec-audio', title: 'Record the sound to a WAV file. It starts the piece if it is not playing; press again to stop and save.', 'aria-label': 'Record the sound' }, recDot, recText);
let dl = null;   // while the sounds of a piece download: { cancelled }
function setPlayUI(on) {
  if (dl) return;   // the button is a progress bar until the download is done
  playBtn.classList.remove('loading'); playBtn.style.removeProperty('--pct');
  playBtn.replaceChildren(icon(on ? 'stop' : 'play', 20)); playBtn.classList.toggle('on', on); playBtn.title = on ? 'Stop (Space)' : 'Start (Space)'; playBtn.setAttribute('aria-label', on ? 'Stop' : 'Start');
}
// The play button turns into a progress bar while the sounds the piece needs download, and turns back into play when they are all here
function playLoading(done, total) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  playBtn.classList.add('loading'); playBtn.classList.remove('on'); playBtn.style.setProperty('--pct', pct + '%');
  playBtn.replaceChildren(h('span', { class: 'play-fill' }), h('span', { class: 'play-label' }, `${done}/${total}`));
  playBtn.title = `Downloading sounds: ${done} of ${total} (click to cancel)`; playBtn.setAttribute('aria-label', playBtn.title); playBtn.setAttribute('role', 'progressbar');
  playBtn.setAttribute('aria-valuenow', String(pct));
  statusEl.className = 'status loading'; statusEl.textContent = `downloading sounds ${done} of ${total}`;
}
// Download every sample file the piece will play (found by running its code offline, as the pictures do). Resolves to false when the person cancelled.
async function downloadPiece(code) {
  let events = [];
  try { events = await queryPatch(code, 64); } catch { return true; }   // a piece that cannot be read offline simply plays, as before
  const needs = engine.soundNeeds(events);
  if (!needs.length) return true;
  dl = { cancelled: false }; const mine = dl;
  playLoading(0, needs.length);
  const failed = await engine.download(needs, playLoading, () => mine.cancelled);
  dl = null; setPlayUI(false); playBtn.removeAttribute('role'); playBtn.removeAttribute('aria-valuenow');
  statusEl.className = 'status ready'; statusEl.textContent = 'stopped';
  if (mine.cancelled) return false;
  if (failed) toast(`${failed} of ${needs.length} sounds could not be downloaded, so those parts will be silent. The pack may be offline or the name may be wrong.`, [], 9000);
  return true;
}
setPlayUI(false);
const statusEl = h('span', { class: 'status', id: 'status' }, 'ready');
const scopeCv = h('canvas', { class: 'out-scope', id: 'out-scope', width: 280, height: 64, title: 'The sound coming out, live (before the limiter). A pure tone is a smooth wave; flat tops mean the sound is too loud and is clipping.' });
const overEl = h('span', { class: 'over', id: 'over', title: 'The sound went past full volume a moment ago: turn the Output volume or a loud part down', hidden: true }, 'over');
const busyEl = h('span', { class: 'over busy', id: 'busy', title: 'The computer could not keep up and the sound broke up a moment ago. Fewer voices will fix it: shorter release times, a smaller reverb room, fewer layers, or turn Animations off in Settings.', hidden: true }, 'overloaded');
// ---- live output waveform in the top bar ----
const scopeBuf = new Float32Array(1024);
let scopeRaf = null;
let scopeFrame = 0;
function drawOutScope() {
  scopeRaf = null;
  if (getPrefs().easeWhenBusy !== false && (strain.still || !strain.draws(scopeFrame++))) { if (engine.playing) scopeRaf = requestAnimationFrame(drawOutScope); return; }
  const ctx = scopeCv.getContext('2d'), W = scopeCv.width, H = scopeCv.height;
  ctx.clearRect(0, 0, W, H);
  ctx.strokeStyle = '#2a3440'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, H / 2); ctx.lineTo(W, H / 2); ctx.stroke();
  const live = engine.playing && engine.waveform(scopeBuf);
  if (live) {
    let s0 = 0; for (let i = 1; i < 512; i++) if (scopeBuf[i - 1] <= 0 && scopeBuf[i] > 0) { s0 = i; break; }   // start on a rising zero crossing so a steady tone holds still
    let pk = 0; for (let i = 0; i < scopeBuf.length; i++) pk = Math.max(pk, Math.abs(scopeBuf[i]));
    ctx.strokeStyle = pk > 1 ? '#ff6b6b' : '#f3c9a0'; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.beginPath();
    for (let x = 0; x < W; x++) { const v = Math.max(-1.2, Math.min(1.2, scopeBuf[s0 + Math.floor((x * 512) / W)])); const y = H / 2 - v * (H / 2 - 5); if (x) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
    ctx.stroke();
  }
  if (live || engine.playing) scopeRaf = requestAnimationFrame(drawOutScope);
}
{ const fit = () => { const r = scopeCv.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1); if (r.width > 0 && r.height > 0) { scopeCv.width = Math.round(r.width * dpr); scopeCv.height = Math.round(r.height * dpr); } }; if (window.ResizeObserver) new ResizeObserver(fit).observe(scopeCv); }   // the picture's own pixels follow its size
const syncOutScope = () => {
  const on = getPrefs().outScope !== false && getPrefs().animations !== false;
  scopeCv.style.display = getPrefs().outScope === false ? 'none' : '';
  if (on && !scopeRaf) scopeRaf = requestAnimationFrame(drawOutScope);
  if (!on) { cancelAnimationFrame(scopeRaf); scopeRaf = null; scopeCv.getContext('2d').clearRect(0, 0, scopeCv.width, scopeCv.height); }
};
let shownLight = false, shownLevel = 0, lastOver = 0, lastBusy = 0, seenUnder = null, seenLate = 0, lastLate = 0;
// page stalls: the page did nothing for a moment (a heavy task, a throttled tab). While notes are playing, a stall of a fifth of a second makes Strudel skip notes.
const stalls = [], pageOpenedAt = Date.now(); let lastBeat = performance.now(), hiddenSince = 0;
setInterval(() => {
  const now = performance.now(), drift = now - lastBeat - 100; lastBeat = now;
  if (document.hidden) hiddenSince = now;
  else if (drift > 150 && now - hiddenSince > 2000) { stalls.push({ at: Date.now(), ms: Math.round(drift), playing: engine.playing }); if (stalls.length > 60) stalls.shift(); if (engine.playing) strain.trouble(); }
  strain.tick();
}, 100);
let clk0 = null;   // the audio clock against the page clock: they should run at the same speed
setInterval(() => { if (clk0) return; const au = engine.audioInfo(); if (au && engine.playing) clk0 = { p: performance.now(), t: au.time }; }, 1000);
// what this browser has stored for the page (it survives new sessions), and which settings differ from the defaults
const storageLine = () => {
  try {
    const sizes = Object.keys(localStorage).filter((k) => k.startsWith('pb.')).map((k) => [k.slice(3), Math.round((localStorage.getItem(k) || '').length / 1024)]).sort((a, b) => b[1] - a[1]);
    const total = sizes.reduce((t, x) => t + x[1], 0), prefs = getPrefs(), off = Object.entries(prefs).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(DEFAULT_PREFS[k])).map(([k, v]) => `${k}=${JSON.stringify(v)}`);
    return `stored ${total} KB (${sizes.slice(0, 4).map(([k, n]) => `${k} ${n}`).join(', ')}) · settings changed: ${off.join(', ') || 'none'}`;
  } catch { return 'stored: cannot read'; }
};
const healthText = () => {
  const au = engine.audioInfo(), ln = engine.lateNotes(), mins = Math.round((Date.now() - pageOpenedAt) / 60000), ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'less than a minute ago' : m + ' min ago'; };
  const playingStalls = stalls.filter((x) => x.playing), heap = performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) + ' MB' : 'n/a';
  return [
    `page open ${mins >= 120 ? Math.round(mins / 60) + ' h' : mins + ' min'} · memory ${heap}`,
    au ? `audio ${au.state} · ${au.sampleRate} Hz · latency ${au.baseLatencyMs} ms (output ${au.outputLatencyMs} ms) · running ${au.seconds} s` : 'audio not started yet',
    (au && clk0 && performance.now() - clk0.p > 10000 ? `audio clock ${(((au.time - clk0.t) / ((performance.now() - clk0.p) / 1000))).toFixed(3)}× the page clock (1.000 is right)` : null),
    storageLine(),
    (() => { const u = engine.underruns(); return u === null ? null : `audio underruns ${u}`; })(),   // the speakers ran dry (Chrome-based browsers only)
    (light.on ? `lighter sound: on (at most ${LIGHT.VOICES} notes at once)` : null),
    `drawing eased: step ${strain.level} of 3${strain.easedTimes ? ', slowed ' + strain.easedTimes + ' time' + (strain.easedTimes > 1 ? 's' : '') : ''}${getPrefs().easeWhenBusy === false ? ' (turned off)' : ''}`,
    `notes skipped ${ln.count}${ln.count ? ' (last ' + ago(ln.at) + ')' : ''}`,
    `page stalls over 0.15 s: ${stalls.length}${stalls.length ? ', longest ' + Math.max(...stalls.map((x) => x.ms)) + ' ms, while playing ' + playingStalls.length + (playingStalls.length ? ' (last ' + ago(playingStalls[playingStalls.length - 1].at) + ')' : '') : ''}`,
  ].filter(Boolean).join('\n');
};
// Send feedback: opens a new GitHub issue in a new tab, prefilled with details the person can read and edit before anything is sent (nothing is sent by the app itself). The board's contents are not included, only its size.
const feedbackUrl = () => {
  const body = ['What happened, and what did you expect?', '', '(write here)', '', '---', 'Details (edit or delete anything you like):',
    'Build ' + BUILD_LABEL, 'Browser: ' + navigator.userAgent, 'Screen: ' + window.innerWidth + '×' + window.innerHeight + (navigator.maxTouchPoints ? ' (touch)' : ''),
    'Board: ' + store.graph.nodes.length + ' modules', healthText()].join('\n');
  return SOURCE_URL + '/issues/new?title=' + encodeURIComponent('Feedback: ') + '&body=' + encodeURIComponent(body);
};
const openFeedback = () => { window.open(feedbackUrl(), '_blank', 'noopener'); };
const drift = createDrift();
const lightTrouble = () => { if (getPrefs().lightWhenBusy !== false) light.trouble(strain.still); };   // the sound broke up (D145)
setInterval(() => {
  if (engine.playing && engine.peak() > 1.0) lastOver = Date.now();
  const show = Date.now() - lastOver < 2000;
  overEl.hidden = !show;
  if (show) overEl.textContent = engine.limiterOn() ? 'limiting' : 'clipping';
  const ln = engine.lateNotes(); if (ln.count > seenLate) { lastLate = Date.now(); strain.trouble(); } seenLate = ln.count;   // a note reached the player too late and was skipped
  const u = engine.playing ? engine.underruns() : null;
  if (u !== null && seenUnder !== null && u > seenUnder) { lastBusy = Date.now(); strain.trouble(); lightTrouble(); }
  seenUnder = u;
  { const a = engine.playing ? engine.audioInfo?.() : null; if (drift.sample(a ? a.time : NaN, performance.now(), engine.playing)) { lastBusy = Date.now(); strain.trouble(); lightTrouble(); } }   // the audio clock is slipping: ease before notes are lost (D144)
  if (strain.level > shownLevel && getPrefs().easeWhenBusy !== false) toast(strain.level === 1 ? 'The page was too busy, so the drawing is slowed down to keep the sound steady. It speeds up again when things are calm (Settings, Ease animations when busy).' : strain.level === 2 ? 'Still too busy: the cable dots and flashes are paused and the drawings are slower. The sound is not changed.' : 'Still too busy: the live drawing is switched off until things calm down. The sound is not changed.', [], 7000);
  shownLevel = strain.level;
  light.tick();
  if (light.on !== shownLight) {   // the sound itself is too heavy for this computer (D145): fewer notes at once until it is calm
    shownLight = light.on; engine.lighten(light.on ? LIGHT.VOICES : null);
    if (light.on) toast(`The sound keeps breaking up even with the drawing off, so at most ${LIGHT.VOICES} notes sound at once for now. Long tails may be cut short. It goes back to normal after a calm stretch (Settings, Lighten the sound when busy).`, [], 9000);
  }
  const skipped = Date.now() - lastLate < 6000, busy = Date.now() - lastBusy < 4000;
  busyEl.hidden = !(busy || skipped);
  busyEl.textContent = skipped ? 'notes skipped' : 'overloaded';
  busyEl.title = skipped ? 'A note reached the audio player after its moment had passed, so it was skipped. This happens when the page or the computer is too busy, or when the tab was in the background. Closing other tabs and turning Animations off in Settings usually helps.' : 'The computer could not keep up and the sound broke up a moment ago. Fewer voices will fix it: shorter release times, a smaller reverb room, fewer layers, or turn Animations off in Settings.';
}, 100);
const undoBtn = h('button', { class: 'btn', id: 'undo', title: 'Undo (Ctrl/⌘ Z)', onclick: () => doUndo() }, 'Undo');
const redoBtn = h('button', { class: 'btn', id: 'redo', title: 'Redo (Shift Ctrl/⌘ Z)', onclick: () => doRedo() }, 'Redo');
const newBtn = h('button', { class: 'btn', id: 'new-btn', title: 'Start an empty patch (undoable)', onclick: () => { store.replace({ v: 1, nodes: [], wires: [] }, 'new'); setBanner(null); board.fit(); toast('Empty patch', [undoAction], 5000); } }, 'New');
const learnBtn = h('button', { class: 'btn', id: 'learn-btn' }, 'Learn');
const savesBtn = h('button', { class: 'btn', id: 'saves-btn' }, 'Saves');
const exportBtn = h('button', { class: 'btn', id: 'export-btn' }, 'Export');
const fileInput = h('input', { type: 'file', accept: '.json,.strudel,.txt,.js,.mid,.midi', style: 'display:none', id: 'import-file' });
const loopInput = h('input', { type: 'file', accept: 'audio/*,.wav,.mp3,.ogg,.m4a,.flac', style: 'display:none', id: 'import-loop-file' });
const importBtn = h('button', { class: 'btn', id: 'import-btn', onclick: () => openImport() }, 'Import');
const aiBtn = h('button', { class: 'btn', id: 'ai-btn', title: 'AI helper: make a starter patch, or get a review of yours (bring your own key)', onclick: () => openAI() }, 'AI');
const popHost = h('div', { class: 'pop-host' });
const bpmInput = h('input', { type: 'number', id: 'bpm', min: 40, max: 220, step: 0.1, title: 'Tempo: beats per minute (the Output module\'s tempo knob). Decimals are fine: 62.5, 125.2.', class: 'bpm-input' });
bpmInput.addEventListener('keydown', (e) => e.stopPropagation());
bpmInput.addEventListener('change', () => {
  const out = store.graph.nodes.find((n) => n.type === 'output');
  const v = Math.min(220, Math.max(40, Math.round(Number(bpmInput.value) * 10) / 10));
  if (out && Number.isFinite(v)) hooks.setParam(out.id, 'bpm', v);
  syncBpm();
});
// Tap tempo: tap along to a song and the Output's tempo follows (three taps or more; a pause of 2.5 s starts again)
let taps = [], tapReset = null;
const tapBtn = h('button', { class: 'bpm-tap', id: 'tap', type: 'button', title: 'Tap here along to a song to set the tempo (three taps or more). Or type a number in the box.', 'aria-label': 'Tap tempo: tap along to a song to set the BPM' }, 'BPM');
const bpmBox = h('div', { class: 'bpm' }, bpmInput, tapBtn);
tapBtn.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  const out = store.graph.nodes.find((n) => n.type === 'output');
  if (!out) return toast('Add an Output module first: the tempo lives there.', [], 3000);
  taps.push(e.timeStamp || performance.now()); taps = taps.slice(-12);   // the event's own time, so a busy moment in the app never skews a tap
  clearTimeout(tapReset); tapReset = setTimeout(() => { taps = []; tapBtn.textContent = 'BPM'; }, 2500);
  const r = tapBpm(taps);
  if (!r) { tapBtn.textContent = 'tap ' + taps.length; return; }
  const v = Math.min(220, Math.max(40, r.bpm));
  tapBtn.textContent = 'tap';
  if (v !== out.params.bpm) hooks.setParam(out.id, 'bpm', v);
});
const beatsSel = h('select', { id: 'beats', class: 'beats-sel', title: 'Beats per cycle (the time signature)' }, [2, 3, 4, 5, 6, 8].map((v) => h('option', { value: v }, v)));
beatsSel.addEventListener('change', () => { const out = store.graph.nodes.find((n) => n.type === 'output'); if (out) hooks.setParam(out.id, 'beats', Number(beatsSel.value)); });
const beatsBox = h('label', { class: 'bpm' }, beatsSel, h('span', {}, 'B/C'));
const settingsBtn = h('button', { class: 'btn', id: 'settings-btn' });
const addBtn = h('button', { class: 'btn', id: 'add-btn', title: 'Add a module (Ctrl/⌘ K)' }, '+ Add');
const codeBtn = h('button', { class: 'btn', id: 'code-toggle', title: 'Show or hide the Strudel code (Ctrl/⌘ \\)', onclick: () => setCodeShown(!codeShown) }, '{ } Code');

const iconify = (btn, name, label) => { btn.replaceChildren(icon(name)); btn.title = btn.title || label; btn.title = label + (btn.title && btn.title !== label ? '' : ''); btn.setAttribute('aria-label', label); btn.classList.add('icon-btn'); };
iconify(newBtn, 'newfile', 'New empty patch'); iconify(undoBtn, 'undo', 'Undo (Ctrl/⌘ Z)'); iconify(redoBtn, 'redo', 'Redo (Shift Ctrl/⌘ Z)');
iconify(learnBtn, 'book', 'Learning path'); iconify(savesBtn, 'folder', 'Saves and history'); iconify(exportBtn, 'download', 'Export'); iconify(importBtn, 'upload', 'Import a patch'); iconify(aiBtn, 'sparkle', 'AI helper');
iconify(addBtn, 'plus', 'Add a module (Ctrl/⌘ K)'); iconify(codeBtn, 'code', 'Show or hide the Strudel code (Ctrl/⌘ \\)'); iconify(settingsBtn, 'sliders', 'Display settings');
// The main buttons carry a word. A phone's bar has room for five (Add, Undo, Learn, More, Code), so the others sit behind More there.
const moreBtn = h('button', { class: 'btn icon-btn phone-only', id: 'more-btn', type: 'button', title: 'More: new patch, redo, saves, export, import, AI, settings', 'aria-label': 'More', 'aria-haspopup': 'menu' });
moreBtn.append(icon('more'));
const word = (btn, text, cls) => btn.append(h('span', { class: 'tb-word' + (cls ? ' ' + cls : '') }, text));
word(addBtn, 'Add'); word(undoBtn, 'Undo', 'phone-word'); word(learnBtn, 'Learn'); word(savesBtn, 'Saves'); word(moreBtn, 'More'); word(codeBtn, 'Code');
const PHONE_MORE = [[newBtn, 'newfile', 'New empty patch'], [redoBtn, 'redo', 'Redo'], [savesBtn, 'folder', 'Saves and history'], [exportBtn, 'download', 'Export or share'], [importBtn, 'upload', 'Import'], [aiBtn, 'sparkle', 'AI helper'], [settingsBtn, 'sliders', 'Settings']];
for (const [btn] of PHONE_MORE) btn.classList.add('in-more');
moreBtn.addEventListener('click', () => {
  const items = PHONE_MORE.map(([btn, name, label]) => h('button', { class: 'menu-item more-item', type: 'button', disabled: btn.disabled ? 'true' : null, onclick: () => { closePop(); moreBtn.focus({ preventScroll: true }); btn.click(); } }, icon(name, 18), label));
  showPop(moreBtn, h('div', { class: 'menu' }, items));
  items.find((b) => !b.disabled)?.focus({ preventScroll: true });
});
const tbSep = () => h('span', { class: 'tb-sep', 'aria-hidden': 'true' });
const roomButtonSlot = h('span', { class: 'room-slot' });   // filled once the board exists (the Room button needs it)
const songBtn = h('button', { class: 'btn sm song-btn', id: 'song-loop', type: 'button', hidden: true, 'aria-pressed': 'false' }, 'Song');
const soloClear = h('button', { class: 'btn sm solo-clear', id: 'solo-clear', type: 'button', hidden: true, title: 'Hear everything again' }, 'Solo ', icon('close', 11));
const top = h('header', { class: 'topbar' },
  h('div', { class: 'brand' }, h('img', { src: '/wordmark.svg', alt: 'Patchboard', height: 24 })),
  h('div', { class: 'transport' }, playBtn, recBtn, songBtn, soloClear, ...([roomButtonSlot]), bpmBox, beatsBox, scopeCv, statusEl, overEl, busyEl),
  h('div', { class: 'toolbar' }, addBtn, tbSep(), newBtn, undoBtn, redoBtn, tbSep(), learnBtn, savesBtn, exportBtn, importBtn, tbSep(), aiBtn, settingsBtn, moreBtn, codeBtn), fileInput, loopInput);

const paletteEl = h('aside', { class: 'palette' }, h('div', { class: 'pal-head' },
  h('span', { class: 'pal-title' }, 'Modules'),
  h('button', { class: 'pal-collapse', id: 'modules-toggle', onclick: () => setPaletteShown(!paletteShown) })));   // one button: it closes the list, and stays in the narrow strip to open it again
function paintPaletteToggle(shown) {
  const b = paletteEl.querySelector('#modules-toggle'), label = shown ? 'Hide the module list' : 'Show the module list';
  b.replaceChildren(icon(shown ? 'hidepanel' : 'showpanel', 16));
  b.title = label; b.setAttribute('aria-label', label); b.setAttribute('aria-expanded', String(shown));
}
const boardEl = h('main', { class: 'board', id: 'board' });
const codeClose = h('button', { class: 'btn sm code-close', id: 'code-close', title: 'Close the code (Ctrl/⌘ \\)', 'aria-label': 'Close the code', onclick: () => setCodeShown(false) });
codeClose.append(icon('close', 14));
const codeHead = h('div', { class: 'code-head' },
  h('b', {}, 'Strudel code'),
  h('span', { class: 'sp' }),
  h('label', { class: 'toggle', title: 'Show a plain-English note after each line' },
    h('input', { type: 'checkbox', id: 'notes-toggle', checked: showNotes, onchange: (e) => { showNotes = e.target.checked; localStorage.setItem('pb.notes', showNotes ? '1' : '0'); panel.setShowNotes(showNotes); } }), ' explain'),
  h('button', { class: 'btn sm', id: 'copy', onclick: copyCode }, icon('copy', 14, 'lead'), 'Copy'),
  h('button', { class: 'btn sm', id: 'copy-short', hidden: true, onclick: copyShort }, icon('copy', 14, 'lead'), 'Copy short'),
  h('button', { class: 'btn sm', id: 'snapshot', title: 'Draw the rhythm of this patch over a few bars as a picture you can look at, download or share', onclick: () => openSnapshot() }, icon('camera', 14, 'lead'), 'Snapshot'),
  h('button', { class: 'btn sm', id: 'open-cc', onclick: openInStrudel }, 'Open in strudel.cc', icon('external', 14, 'tail')),
  codeClose);
const codeHost = h('div', { class: 'code-host', id: 'code-host' });
const issuesEl = h('div', { class: 'issues', id: 'issues' });
const syncEl = h('div', { class: 'sync-bar', id: 'sync-bar', hidden: true, role: 'status' });
const learnEl = h('div', { class: 'learn-banner', id: 'learn-banner', hidden: true });
const readOnlyNote = h('div', { class: 'ro-note', id: 'ro-note' });
const noteText = () => (getPrefs().codeEdit === 'numbers' ? 'The numbers are editable: click one, type, press Enter (↑ ↓ nudge it, Esc cancels). The rest follows the modules; to bring in whole code use Import.' : 'You can type anywhere in the code: the board follows what you write, and your comments and spacing are kept. A line the board cannot show stays in your text and does not play here.');
readOnlyNote.textContent = noteText();
const codeResizer = h('div', { class: 'code-resizer', role: 'separator', 'aria-orientation': 'vertical', 'aria-label': 'Resize the code panel', tabindex: 0, title: 'Drag to resize the code panel (double-click to reset)' });
const codeCol = h('aside', { class: 'codecol' }, codeResizer, codeHead, codeHost, syncEl, learnEl, issuesEl, readOnlyNote);
const toastEl = h('div', { class: 'toasts', id: 'toasts' });
const dockHost = h('div', { class: 'takedock-host', id: 'takedock-host' });
app.append(top, h('div', { class: 'main' }, paletteEl, boardEl, codeCol), dockHost, popHost, toastEl);

// ---------- phone layout ----------
// On a narrow screen the board fills the screen, the code is a sheet that is closed to begin with (and not remembered), and a lesson's text moves over the board.
const narrowQuery = window.matchMedia('(max-width: 900px)');
const isNarrow = () => narrowQuery.matches;

// ---------- resizable code panel (desktop) ----------
{
  const MIN = 300, maxW = () => Math.round(window.innerWidth * 0.7);
  const setW = (w, save = true) => {
    if (w === null) { app.style.removeProperty('--codew'); try { localStorage.removeItem('pb.codeW'); } catch { /* private mode */ } }
    else { w = Math.min(maxW(), Math.max(MIN, Math.round(w))); app.style.setProperty('--codew', w + 'px'); if (save) { try { localStorage.setItem('pb.codeW', String(w)); } catch { /* private mode */ } } }
    requestAnimationFrame(() => { panel?.view.requestMeasure(); board?.drawCables(); });
  };
  const saved = Number(localStorage.getItem('pb.codeW'));
  if (saved >= MIN) setW(saved, false);
  codeResizer.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    try { codeResizer.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
    codeResizer.classList.add('drag'); document.body.style.userSelect = 'none';
    const move = (ev) => setW(window.innerWidth - ev.clientX);
    const up = () => { codeResizer.classList.remove('drag'); document.body.style.userSelect = ''; codeResizer.removeEventListener('pointermove', move); codeResizer.removeEventListener('pointerup', up); codeResizer.removeEventListener('pointercancel', up); };
    codeResizer.addEventListener('pointermove', move); codeResizer.addEventListener('pointerup', up); codeResizer.addEventListener('pointercancel', up);
  });
  codeResizer.addEventListener('dblclick', () => setW(null));
  codeResizer.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault(); e.stopPropagation();
    setW(codeCol.getBoundingClientRect().width + (e.key === 'ArrowLeft' ? 1 : -1) * (e.shiftKey ? 96 : 24));
  });
  window.addEventListener('resize', () => { const cur = Number(localStorage.getItem('pb.codeW')); if (cur) setW(cur, false); });
}

// ---------- show / hide the code ----------
let codeShown = isNarrow() ? false : localStorage.getItem('pb.codeShown') !== '0';
function setCodeShown(v) {
  codeShown = v;
  if (!isNarrow()) { try { localStorage.setItem('pb.codeShown', v ? '1' : '0'); } catch { /* private mode */ } }
  app.classList.toggle('code-hidden', !v);
  codeBtn.classList.toggle('on', v);
  codeBtn.setAttribute('aria-pressed', String(v));
  requestAnimationFrame(() => { panel?.view.requestMeasure(); board?.drawCables(); });
}

let paletteShown = localStorage.getItem('pb.paletteShown') !== '0';
function setPaletteShown(v) {
  paletteShown = v;
  try { localStorage.setItem('pb.paletteShown', v ? '1' : '0'); } catch { /* private mode */ }
  app.classList.toggle('palette-hidden', !v);
  paintPaletteToggle(v);
  requestAnimationFrame(() => board?.drawCables());
}
function syncBpm() {
  const out = store.graph.nodes.find((n) => n.type === 'output');
  bpmInput.disabled = !out;
  if (out && document.activeElement !== bpmInput) bpmInput.value = out.params.bpm;
  if (!out) bpmInput.value = '';
  beatsSel.disabled = !out;
  if (out) beatsSel.value = String(out.params.beats ?? 4);
}

// ---------- toasts ----------
function toast(text, actions = [], ms = 6000) {
  const el = h('div', { class: 'toast' }, h('span', {}, text),
    actions.map((a) => h('button', { class: 'btn sm', onclick: () => { a.fn(); el.remove(); } }, a.label)));
  toastEl.append(el);
  if (ms) setTimeout(() => el.remove(), ms);
  return el;
}
const undoAction = { label: 'Undo', fn: () => doUndo() };

// ---------- code panel ----------
// a number edited (or nudged with the arrow keys) in the code panel goes to the knob it came from
function codeEdit({ seg, call, value, dir, big }) {
  const n = nodeById(store.graph, seg.node);
  if (!n) return;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v)), r4 = (v) => Number(v.toFixed(4)), nudge = dir ? { dir, big } : null;
  if (!nudge) { const t = numberTarget(store.graph, seg, call, value); if (t) hooks.setParam(t.id, t.key, t.value); return; }   // a typed number: same rules as a number typed anywhere in the code
  if (n.type === 'mixer' && seg.key === 'strips') {   // .postgain(x) and .pan(x) on a part are that strip's fader and pan
    const isPan = /^\.pan\(/.test(call), f = isPan ? 'pan' : 'vol';
    const strips = (n.params.strips || []).map((s) => ({ vol: 1, pan: 0.5, mute: false, solo: false, ...s }));
    if (!strips[seg.step]) return;
    const next = nudge ? strips[seg.step][f] + nudge.dir * (nudge.big ? 0.1 : 0.01) : value;
    strips[seg.step] = { ...strips[seg.step], [f]: r4(clamp(next, 0, isPan ? 1 : 1.5)) };
    hooks.setParam(n.id, 'strips', strips);
    return;
  }
  const spec = MODULES[n.type].params.find((p) => p.key === seg.key);
  if (!spec || spec.kind !== 'knob') return;
  let lo = spec.min, hi = spec.max;
  if (spec.dyn) { lo = Number(n.params.min); hi = Number(n.params.max); }
  if (n.type === 'macro') { lo = 0; hi = 1; }
  const step = spec.step || 0.01;
  let next = value;
  if (nudge) {
    const cur = Number(n.params[seg.key]);
    if (spec.thirds && !nudge.big) {   // the same stops as the dial: ordinary steps and every third between them
      const stops = thirdStops(spec, { min: lo, max: hi }), found = nudge.dir > 0 ? stops.find((s) => s > cur + 1e-6) : stops.reverse().find((s) => s < cur - 1e-6);
      if (found !== undefined) hooks.setParam(n.id, seg.key, found);
      return;
    }
    next = spec.log && lo > 0 ? cur * (1 + 0.015 * (nudge.big ? 5 : 1)) ** nudge.dir : cur + nudge.dir * step * (nudge.big ? 10 : 1);
    next = Math.round(next / step) * step;
    if (next === cur) next = cur + nudge.dir * step;
  }
  if (Number.isInteger(step) && step >= 1) next = Math.round(next);
  hooks.setParam(n.id, seg.key, r4(clamp(next, lo, hi)));
}
// The choices in the code: a sound name, a bank, a filter type ... Each one knows where it sits in the text and how to apply a new pick to its module.
function codeChoices(res) {
  const out = [], code = res.code;
  const asOptions = (spec) => spec.options.map((o) => (Array.isArray(o) ? { value: o[0], label: String(o[1]) } : { value: o, label: o === '' ? '(none)' : String(o) }));
  for (const s of res.segments) {
    if (!s.node) continue;
    const n = nodeById(store.graph, s.node);
    if (!n) continue;
    const text = code.slice(s.from, s.to), set = (key, v) => hooks.setParam(n.id, key, v);
    const quoted = () => { const a = text.indexOf('"'), z = text.lastIndexOf('"'); return a >= 0 && z > a ? [s.from + a + 1, s.from + z] : null; };
    // a Sample's pattern: every sound word in "bd*2 [hh sd]" is its own choice, and only that word is replaced
    if (s.role === 'mini' && n.type === 'sample' && !s.key && text.startsWith('"') && text === JSON.stringify(String(n.params.name || 'bd'))) {
      const re = /[A-Za-z_]\w*(?::\d+)?/g, inner = text.slice(1, -1);
      let w;
      while ((w = re.exec(inner))) {
        const at = w.index, len = w[0].length;
        out.push({ node: n.id, kind: 'sample', from: s.from + 1 + at, to: s.from + 1 + at + len, current: w[0].split(':')[0], apply: (id) => { const cur = String(nodeById(store.graph, n.id)?.params.name ?? ''); set('name', cur.slice(0, at) + id + cur.slice(at + len)); } });
      }
      continue;
    }
    if (s.role !== 'knob' || !s.key) continue;
    const spec = MODULES[n.type].params.find((p) => p.key === s.key);
    if (n.type === 'synth' && s.key === 'wave') { const q = quoted(); if (q) out.push({ node: n.id, kind: 'instrument', from: q[0], to: q[1], current: n.params.wave, apply: (id) => set('wave', id) }); continue; }
    if (spec?.kind === 'select' && spec.str) {   // a bank, a tremolo shape, a filter slope ...: a fixed list
      const q = quoted();
      if (q) out.push({ node: n.id, kind: 'menu', from: q[0], to: q[1], title: spec.label, options: asOptions(spec), current: n.params[s.key], apply: (v) => set(s.key, v) });
      continue;
    }
    let m;
    if (n.type === 'shuffle' && (m = /^\.(shuffle|scramble)\(/.exec(text))) {
      out.push({ node: n.id, kind: 'menu', from: s.from + 1, to: s.from + 1 + m[1].length, title: 'mode', current: n.params.mode, options: asOptions(MODULES.shuffle.params.find((p) => p.key === 'mode')), apply: (v) => set('mode', v) });
    } else if (n.type === 'sometimes' && (m = /^\.sometimesBy\([^,]+,\s*/.exec(text))) {
      out.push({ node: n.id, kind: 'menu', from: s.from + m[0].length, to: s.to - 1, title: 'what happens to the chosen events', current: n.params.fn, options: Object.entries(SOMETIMES_FNS).map(([value, f]) => ({ value, label: f.label })), apply: (v) => set('fn', v) });
    } else if (n.type === 'every' && (m = /^\.every\([^,]+,\s*/.exec(text))) {
      out.push({ node: n.id, kind: 'menu', from: s.from + m[0].length, to: s.to - 1, title: 'what happens on every nth cycle', current: n.params.fn, options: Object.entries(EVERY_FNS).map(([value, f]) => ({ value, label: f.label })), apply: (v) => set('fn', v) });
    } else if (n.type === 'filter' && (m = /^\.(lpf|hpf|bpf)\(/.exec(text))) {
      out.push({ node: n.id, kind: 'menu', from: s.from + 1, to: s.from + 1 + m[1].length, title: 'filter type', current: n.params.type, options: asOptions(MODULES.filter.params.find((p) => p.key === 'type')), apply: (v) => set('type', v) });
    }
  }
  return out;
}
let choiceAnchor = null;
function openChoice(c, rect) {
  choiceAnchor?.remove();
  const a = document.createElement('span');   // an invisible stand-in for the word, so the pickers open right under it
  a.style.cssText = `position:fixed;left:${rect.left}px;top:${rect.top}px;width:${Math.max(4, rect.right - rect.left)}px;height:${rect.bottom - rect.top}px;pointer-events:none`;
  document.body.append(a); choiceAnchor = a;
  if (c.kind === 'instrument') openSoundPicker({ anchor: a, items: INSTRUMENTS.map((i) => ({ ...i, pitched: true })), cats: INST_CATS, current: c.current, onPick: (id) => c.apply(id) });
  else if (c.kind === 'sample') openSoundPicker({ anchor: a, items: sampleItems(nodeById(store.graph, c.node)?.params.bank || ''), cats: SAMPLE_CATS, current: c.current, onPick: (id) => c.apply(id), onUrl: (spec) => hooks.sampleToSource(c.node, spec), checkUrl: (spec) => hooks.checkSource(spec) });
  else showPop(a, h('div', { class: 'menu' }, h('div', { class: 'menu-h' }, c.title || 'Choose'),
    c.options.map((o) => h('button', { class: 'menu-item' + (String(o.value) === String(c.current) ? ' on' : ''), onclick: () => { c.apply(o.value); closePop(); } }, o.label))));
}
const panel = createCodePanel(codeHost, { onHover: (hv) => board.setHover(hv), onEdit: (e) => codeEdit(e), onNudge: (e) => codeEdit(e), choicesOf: codeChoices, onChoice: openChoice, isFree: () => getPrefs().codeEdit !== 'numbers', onText: (t) => codeTyped(t) });

// step through: plain -> x2 -> x3 -> x4 -> [2] -> [3] -> [4] -> plain. Keeps what was written when entering or leaving brackets.
function cycleX(c, pitched, f) { applyX(c, pitched, f, X_STATES[(X_STATES.indexOf(c.x || '') + 1) % X_STATES.length]); }
function applyX(c, pitched, f, next) {
  const had = parseX(c), has = (leaf) => (pitched ? cellNotes(leaf, f === 'd').length > 0 : !!leaf.on);
  const copy = (from, to) => { if (pitched) { to.n = from.n ?? null; to.d = from.d ?? null; } else to.on = !!from.on; };
  c.x = next || undefined;
  if (!next) delete c.x;
  const now = parseX(c);
  if (now.type === 'sub') {
    c.sub = c.sub || [];
    for (let k = 0; k < now.n; k++) c.sub[k] = c.sub[k] || (pitched ? { n: null, d: null } : { on: false });
    if (had.type !== 'sub' && has(c) && !c.sub.slice(0, now.n).some(has)) copy(c, c.sub[0]);
  } else if (had.type === 'sub' && !has(c)) {
    const first = (c.sub || []).slice(0, had.n).find(has);
    if (first) copy(first, c);
  }
}

// ---------- board hooks ----------
// ---- Number Pattern and the range of the dial it drives ----
// the numbers in a pattern like "<0.5 1*2 ~ 0..4>": the number at the start of each word
const patNumbers = (text) => String(text || '').split(/[\s\[\]<>,|()]+/).map((t) => /^-?\d*\.?\d+/.exec(t)?.[0]).filter((x) => x !== undefined).map(Number);
const outsideRange = (text, spec) => patNumbers(text).filter((v) => v < spec.min || v > spec.max);
// a first pattern that fits the dial: its own setting, then a second value inside the range
function starterPattern(spec, cur) {
  const span = spec.max - spec.min, q = spec.step || 0.01;
  const other = spec.log && spec.min > 0 ? Math.min(spec.max, cur * 2) : cur <= spec.min + span / 2 ? spec.min + span * 0.75 : spec.min + span * 0.25;
  const r = (v) => Number((Math.round(v / q) * q).toFixed(4));
  return `<${fmt(r(cur))} ${fmt(r(other))}>`;
}
// stretch the pattern's own lowest and highest number onto the dial's lowest and highest, keeping everything in between in proportion
function fitPattern(text, spec) {
  const nums = patNumbers(text);
  if (!nums.length) return text;
  const lo = Math.min(...nums), hi = Math.max(...nums);
  const map = hi > lo ? (v) => spec.min + ((v - lo) / (hi - lo)) * (spec.max - spec.min) : (v) => Math.min(spec.max, Math.max(spec.min, v));
  return text.replace(/(^|[\s\[\]<>,|(])(-?\d*\.?\d+)/g, (_, pre, num) => pre + fmt(Number(map(Number(num)).toFixed(4))));
}

const hooks = {
  preview: (item) => engine.preview(item),
  loadSound: (item) => engine.load(item),
  warm: () => engine.warm(),
  soundsReady: () => engine.isReady(),
  hover: (hv) => { board.setHover(hv); panel.setHover(hv); },
  addNode(type, x, y) {
    if (MODULES[type].single && store.graph.nodes.some((n) => n.type === type)) return toast(`Only one ${MODULES[type].title} is allowed.`);
    if (x === undefined) {
      const c = board.viewCenter();
      x = Math.round((c.x - 90 + (store.graph.nodes.length % 5) * 24) / 24) * 24;
      y = Math.round((c.y - 60 + (store.graph.nodes.length % 5) * 24) / 24) * 24;
    }
    const node = makeNode(type, x, y);
    store.update((g) => g.nodes.push(node), { label: 'add ' + type });
    board.select(node.id);
    board.reveal(node.id);   // in the phone flow view the new module opens and scrolls into view
  },
  cableHover(cx, cy, subject) { return board.cableHover(cx, cy, subject); },
  // Drop a module (new, or one already on the board) into a cable: the cable's start plugs into it and it plugs into the cable's end. One undo step.
  insertOnWire(wireId, subject, cx, cy) {
    let done = null, refused = '';
    store.update((g) => {
      const w = g.wires.find((x) => x.id === wireId);
      if (!w) return;
      let node;
      if (subject.nodeId) node = nodeById(g, subject.nodeId);
      else { const p = cx === undefined ? { x: 0, y: 0 } : board.toWorld(cx, cy); node = makeNode(subject.type, Math.round((p.x - 90) / 24) * 24, Math.round((p.y - 20) / 24) * 24); }
      const plan = node && insertPlan(g, w, node);
      if (!plan) return;
      // "it fits this cable" is not "the board can still play" (handoff 0012 F2): try the splice on a copy and keep the board as it was if the safety check would refuse the result
      const trial = JSON.parse(JSON.stringify(g)), tw = trial.wires.find((x) => x.id === w.id);
      spliceInto(trial, tw, JSON.parse(JSON.stringify(node)), plan);
      const chk = checkBoard(trial);
      if (chk.error) { refused = chk.error; return; }
      spliceInto(g, w, node, plan);
      done = node;
    }, { label: 'drop into cable' });
    if (refused) toast(`${MODULES[subject.type || nodeById(store.graph, subject.nodeId)?.type]?.title || 'That module'} cannot go into this cable: ${refused.replace(/^The board in this link /, 'the board ')}`, [], 7000);
    if (done) { board.clearWireSel?.(); board.select(done.id); board.reveal(done.id); toast(`${MODULES[done.type].title} is now in the cable`, [undoAction], 3500); }
    return !!done;
  },
  // the plus on a selected cable: a short list of the modules that may go into it. A module is listed only when insertPlan says it fits (right kind of input and output, not a second Output, nothing already plugged in).
  openWireInsert(wireId, anchor) {
    const g = store.graph, w = g.wires.find((x) => x.id === wireId); if (!w) return;
    const r = anchor.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const q = h('input', { type: 'search', placeholder: 'Search modules', 'aria-label': 'Search the modules that fit here', style: 'width:100%;margin-bottom:6px' });
    const list = h('div', { class: 'wins-list' });
    const fits = Object.entries(MODULES).filter(([t]) => insertPlan(g, w, makeNode(t, 0, 0)));
    const draw = () => {
      const f = q.value.trim().toLowerCase(), rows = [];
      for (const [cat, title] of CATEGORIES) {
        const here = fits.filter(([t, d]) => d.cat === cat && (!f || (d.title + ' ' + t).toLowerCase().includes(f)));
        if (!here.length) continue;
        rows.push(h('div', { class: 'pal-sub' }, title), ...here.map(([t, d]) => h('button', { type: 'button', dataset: { type: t }, onclick: () => { closePop(); hooks.insertOnWire(wireId, { type: t }, cx, cy); } }, h('span', { class: 'wdot cat-' + d.cat, 'aria-hidden': 'true' }), d.title, d.blurb ? h('small', {}, d.blurb) : null)));
      }
      list.replaceChildren(...(rows.length ? rows : [h('div', { class: 'imp-hint' }, fits.length ? 'No module matches that.' : 'No module can go into this cable.')]));
      if (f) list.querySelector('button')?.classList.add('pal-first');   // Enter picks the highlighted first match
    };
    q.addEventListener('input', draw); draw();
    q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { const b = q.value.trim() && list.querySelector('button'); if (b) { e.preventDefault(); b.click(); } } });
    // descriptions are shown by default; the box hides them and the choice is remembered in this browser
    let showDesc = true; try { showDesc = localStorage.getItem('pb.insDesc') !== '0'; } catch { /* private mode */ }
    list.classList.toggle('nodesc', !showDesc);
    const descBox = h('input', { type: 'checkbox', id: 'wins-desc', checked: showDesc, onchange: () => { list.classList.toggle('nodesc', !descBox.checked); try { localStorage.setItem('pb.insDesc', descBox.checked ? '1' : '0'); } catch { /* private mode */ } } });
    showPop(anchor, h('div', {}, h('label', { class: 'wins-opts' }, descBox, 'Show descriptions'), fits.length > 8 ? q : null, list));
    if (!isNarrow()) (fits.length > 8 ? q : list.querySelector('button'))?.focus();   // a keyboard user lands in the list; on a phone the keyboard would cover it
  },
  dropFromPalette(type, cx, cy) {
    const target = cx === undefined ? null : board.insertHighlight;
    board.cableHover(null, null, {});
    if (target && hooks.insertOnWire(target, { type }, cx, cy)) return;
    if (cx === undefined) hooks.addNode(type);
    else board.placeFromPalette(type, cx, cy);
  },
  // ---------- My modules (src/mymodules.js): saved sets of modules, kept in this browser; a copy on the board is ordinary modules in a group ----------
  myModules: () => Object.values(myLibrary()).map((r) => ({ id: r.id, name: r.name, count: r.nodes.length })),
  saveAsModule(ids) {
    if (!MY.canSave(store.graph, ids)) return toast('Pick two or more modules to save (the Output cannot be part of one).', [], 4000);
    const nodes = ids.map((i) => nodeById(store.graph, i));
    const had = (store.graph.groups || []).find((gr) => ids.every((i) => gr.nodes.includes(i)) && gr.nodes.length === ids.length);
    const name = h('input', { class: 'txt', type: 'text', maxlength: 60, value: had && had.name !== 'Group' ? had.name : 'My module', 'aria-label': 'Module name' });
    const boxes = [];
    const parts = nodes.map((n, i) => {
      const def = MODULES[n.type], label = (k) => def.params.find((p) => p.key === k)?.label || (k === 'cells' || k === 'tracks' || k === 'text' ? 'notes' : k);
      return h('details', { class: 'mm-part' }, h('summary', {}, def.title), ...Object.keys(n.params).map((k) => { const box = h('input', { type: 'checkbox' }); boxes.push({ box, key: `s${i + 1}.${k}` }); return h('label', { class: 'mm-own' }, box, ' ', label(k)); }));
    });
    const save = () => {
      const own = boxes.filter((b) => b.box.checked).map((b) => b.key);
      const recipe = MY.recipeFrom(store.graph, ids, { name: name.value.trim() || 'My module', own });
      if (!putModule(recipe)) return toast('This browser would not save it (storage is full or blocked).', [], 6000);
      store.update((g) => { g.groups = (g.groups || []).map((gr) => ({ ...gr, nodes: gr.nodes.filter((i) => !ids.includes(i)) })); g.groups.push(MY.tag(ids, recipe)); }, { label: 'save module' });
      board.select(null); palette.sync(); closeModal(); toast(`Saved “${recipe.name}” to My modules`, [], 4000);
    };
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } });
    showModal('Save as module', h('div', { class: 'mm-dialog' }, h('label', {}, 'Name ', name),
      h('p', {}, 'Tick the settings each copy should keep to itself. Everything else follows the module when you update the copies.'), ...parts,
      h('div', { class: 'mm-actions' }, h('button', { class: 'btn primary', type: 'button', onclick: save }, 'Save module'), h('button', { class: 'btn', type: 'button', onclick: closeModal }, 'Cancel'))));
  },
  addModule(id, cx, cy) {
    const recipe = myLibrary()[id];
    if (!recipe) return;
    let at = cx === undefined ? board.viewCenter() : board.toWorld(cx, cy);
    if (cx === undefined) {   // a whole set of modules goes under what is already there (measured from the drawn modules), not on top of it
      const nodes = store.graph.nodes, low = Math.max(...nodes.map((n) => n.y + (document.querySelector(`.node[data-id="${CSS.escape(n.id)}"]`)?.offsetHeight || 420)));
      at = nodes.length ? { x: Math.min(...nodes.map((n) => n.x)), y: Math.ceil((low + 72) / 24) * 24 } : { x: Math.round(at.x - 150), y: Math.round(at.y - 80) };
    }
    let made, clean;
    try { made = MY.place(recipe, Math.round(at.x), Math.round(at.y)); clean = validateShape({ v: 1, nodes: made.nodes, wires: made.wires }); } catch { clean = null; }
    if (!clean || clean.nodes.length !== made.nodes.length) return toast('That saved module could not be read, so nothing was added.', [], 6000);
    if (clean.nodes.some((n) => MODULES[n.type].single) || store.graph.nodes.length + clean.nodes.length > LIMITS.nodes) return toast('That would put more on the board than a board may hold.', [], 6000);
    store.update((g) => { g.nodes.push(...clean.nodes); g.wires.push(...clean.wires); (g.groups ||= []).push(made.group); }, { label: 'add module' });
    board.select(made.group.nodes);
    board.reveal(made.group.nodes[0]);
  },
  removeModule(id) {
    const all = myLibrary(), old = all[id];
    if (!old) return;
    delete all[id]; saveLibrary(all); palette.sync();
    toast(`Removed “${old.name}” from My modules (copies on boards stay)`, [{ label: 'Undo', fn: () => { putModule(old); palette.sync(); } }], 8000);
  },
  groupModule(gid) {
    const gr = (store.graph.groups || []).find((x) => x.id === gid);
    if (!gr) return;
    if (!gr.macro) return hooks.saveAsModule(gr.nodes);
    let r = null;
    store.update((g) => { r = MY.updateCopies(g, gid); }, { label: 'update copies' });
    r ||= { copies: 0 };
    const recipe = r.recipe || MY.recipeFrom(store.graph, gr.nodes, { id: gr.macro, name: gr.name, own: gr.own, slots: gr.slots });
    if (!putModule(recipe)) return toast('The board was updated, but this browser would not save the module.', [undoAction], 6000);
    palette.sync();
    toast(r.copies ? `Updated ${r.copies} cop${r.copies === 1 ? 'y' : 'ies'}; ${r.settings} setting${r.settings === 1 ? '' : 's'} changed in ${r.copies === 1 ? 'it' : 'them'}` : `Saved “${recipe.name}” to My modules`, r.copies ? [undoAction] : [], 6000);
  },
  // a selection that holds part of one saved module plus loose modules can take them into it
  joinTarget(ids) {
    const groups = (store.graph.groups || []).filter((gr) => gr.nodes.some((i) => ids.includes(i)));
    if (groups.length !== 1 || !groups[0].macro) return null;
    const extra = ids.filter((i) => !groups[0].nodes.includes(i));
    return extra.length && extra.every((i) => { const n = nodeById(store.graph, i); return n && !MODULES[n.type].single; }) ? groups[0] : null;
  },
  addToModule(ids) {
    const gr = hooks.joinTarget(ids);
    if (!gr) return;
    store.update((g) => { const x = g.groups.find((y) => y.id === gr.id); x.nodes.push(...ids.filter((i) => !x.nodes.includes(i))); }, { label: 'add to module' });
    board.select(null); toast(`Added to “${gr.name}”. Use Update copies to give the other copies the same.`, [undoAction], 6000);
  },
  removeNode(id) {
    const n = nodeById(store.graph, id);
    let joined = 0;
    store.update((g) => { joined = removeNodesBridged(g, [id]); });
    toast(`Removed ${MODULES[n.type].title}${joined ? ' and joined the cable across the gap' : ''}`, [undoAction]);
  },
  removeWire(id, msg = 'Cable removed') {
    store.update((g) => { g.wires = g.wires.filter((w) => w.id !== id); });
    board.clearWireSel();
    toast(msg, [undoAction], 4000);
  },
  connect(from, to, replacedId) {
    let warnRange = null, warnNum = null;
    const removed = store.update((g) => {
      if (replacedId) g.wires = g.wires.filter((w) => w.id !== replacedId);
      const port = MODULES[nodeById(g, to.node).type];
      const isMulti = !!(Array.isArray(port.inputs) && port.inputs.find((i) => i.id === to.port)?.multi);
      if (!isMulti) g.wires = g.wires.filter((w) => !(w.to.node === to.node && w.to.port === to.port));
      const fresh = !g.wires.some((w) => w.from.node === from.node);   // this number source has no cable yet
      g.wires.push({ id: uid('w'), from, to });
      // A new slider (or wave) plugged into a knob starts from that knob's own setting and range, so the sound does not jump.
      const src = nodeById(g, from.node), dst = nodeById(g, to.node);
      const spec = to.port.startsWith('p:') ? MODULES[dst.type].params.find((s) => s.key === to.port.slice(2)) : null;
      if (fresh && spec && !spec.dyn && Number.isFinite(spec.min) && Number.isFinite(spec.max) && (src.type === 'slider' || src.type === 'wave' || src.type === 'random')) {
        [src.params.min, src.params.max] = spec.fresh || [spec.min, spec.max];   // notes start over two octaves, not the whole keyboard
        if (src.type === 'random' && spec.step >= 1 && spec.max - spec.min <= 100) src.params.whole = 'whole';   // a small dial that counts in whole steps (semitones, repeats) gets whole numbers; a wide one (Hz) stays smooth
        if (src.type === 'slider') src.params.step = spec.step || 0;
        if (src.type === 'slider') src.params.value = Math.min(spec.max, Math.max(spec.min, spec.key === 'text' ? 60 : Number(dst.params[spec.key] >= 0 || !spec.autoBelow0 ? dst.params[spec.key] ?? spec.def : spec.def)));   // a text box of notes has no number to start from: middle C
      }
      // A Number Pattern plugged into an Arrange's order starts as the Arrange's own order and lengths: 1@4 2@4 3@4
      if (src.type === 'numpat' && dst.type === 'arrange' && to.port === 'order' && src.params.text === MODULES.numpat.params[0].def) {
        src.params.text = Array.from({ length: dst.params.n }, (_, i) => `${i + 1}@${Math.max(1, Math.round(Number(dst.params.lens?.[i]) || 4))}`).join(' ');
      }
      // A Number Pattern still on its starting numbers (made for a cutoff) takes the dial's setting; any other pattern is checked against the dial's range.
      if (src.type === 'numpat' && spec && !spec.dyn && Number.isFinite(spec.min) && Number.isFinite(spec.max)) {
        if (fresh && src.params.text === MODULES.numpat.params[0].def) src.params.text = spec.fresh ? '48 51 55 58' : starterPattern(spec, Number(dst.params[spec.key] ?? spec.def));
        else if (outsideRange(src.params.text, spec).length) warnNum = { src: src.id, spec };
      }
      // An already-used slider or wave keeps its range, which can reach past this knob's: warn, and offer a slider of its own.
      if (!fresh && spec && !spec.dyn && Number.isFinite(spec.min) && Number.isFinite(spec.max) && (src.type === 'slider' || src.type === 'wave') && (Number(src.params.min) < spec.min || Number(src.params.max) > spec.max)) {
        warnRange = { to, src: src.id, dst: dst.id, spec, lo: Number(src.params.min), hi: Number(src.params.max) };
      }
    });
    if (warnNum) {
      const { src, spec } = warnNum, txt = nodeById(store.graph, src)?.params.text;
      toast(`This Number Pattern has ${[...new Set(outsideRange(txt, spec))].join(', ')}, but "${spec.label}" only goes from ${fmt(spec.min)} to ${fmt(spec.max)}. Values outside that can be far too loud or turn the sound to noise.`,
        [{ label: 'Fit to range', fn: () => store.update((g) => { const n0 = nodeById(g, src); if (n0) n0.params.text = fitPattern(n0.params.text, spec); }) }], 12000);
    }
    if (warnRange) {
      const { to: t0, src, dst, spec, lo, hi } = warnRange;
      toast(`This ${MODULES[nodeById(store.graph, src).type].title.toLowerCase()} goes from ${fmt(lo)} to ${fmt(hi)}, but "${spec.label}" only goes from ${fmt(spec.min)} to ${fmt(spec.max)}. Values outside that can turn the sound to noise.`, [{
        label: 'Give it its own',
        fn: () => store.update((g) => {
          const s0 = nodeById(g, src), d0 = nodeById(g, dst);
          if (!s0 || !d0) return;
          const n = makeNode(s0.type, Math.max(0, d0.x - 260), d0.y + 40, { ...s0.params, min: spec.min, max: spec.max, step: spec.step || 0, ...(s0.type === 'slider' ? { value: Math.min(spec.max, Math.max(spec.min, Number(d0.params[spec.key] ?? spec.def))) } : {}) });
          g.nodes.push(n);
          g.wires = g.wires.filter((w) => !(w.to.node === t0.node && w.to.port === t0.port));
          g.wires.push({ id: uid('w'), from: { node: n.id, port: 'out' }, to: t0 });
        }),
      }], 10000);
    }
    removed?.forEach((r) => toast(`A cable was removed: ${r.reason}`, [undoAction]));
  },
  explain(fixed, jack, g) {
    const from = fixed.dir === 'out' ? fixed.node : jack.dataset.node;
    const to = fixed.dir === 'out' ? jack.dataset.node : fixed.node;
    const port = fixed.dir === 'out' ? jack.dataset.port : fixed.port;
    const why = whyNot(g, from, to, port);
    if (why) toast(`Can't connect: ${why}.`, [], 3500);
  },
  setParam(id, key, value) {
    store.update((g) => {
      const n = nodeById(g, id);
      if (!n) return; // the module was removed while a control was still being dragged
      // a scale turns the cable's numbers into scale steps: a Wave still on its note range moves to two octaves of steps, and back
      if (n.type === 'notetext' && key === 'scale' && (n.params.scale === 'off') !== (value === 'off')) {
        const w = g.wires.find((x) => x.to.node === n.id && x.to.port === 'p:text'), src = w && nodeById(g, w.from.node);
        const [was, to] = value === 'off' ? [[0, 14], [48, 72]] : [[48, 72], [0, 14]];
        if (src && src.type === 'wave' && src.params.min === was[0] && src.params.max === was[1]) [src.params.min, src.params.max] = to;
      }
      // an Instrument whose envelope is untouched keeps being untouched when the sound changes: the dials show the new sound's own shape
      if (n.type === 'synth' && key === 'wave' && ENV_KEYS.every((k) => n.params[k] === soundEnv(n.params.wave)[k])) Object.assign(n.params, soundEnv(value));
      n.params[key] = value;
      if (n.type === 'numpat' && key === 'text') growArrangeFor(g, n);
      if (key === 'steps' && n.params.tracks) n.params.tracks = resizeTracks(n.params.tracks, value);
      if (key === 'steps' && n.params.cells) { n.params.cells = resizeCells(n.type, n.params.cells, value); delete n.w; }   // a dragged width no longer fits: the module follows its steps again
      if (key === 'steps' && ['melody', 'rhythm', 'drums', 'randnotes', 'randrhythm'].includes(n.type)) {   // more than 8 steps: keep the same pace and make the loop longer instead of squeezing it
        if (value > 8 && n.params.mode === 'steps') n.params.mode = 'pace';
        else if (value <= 8 && n.params.mode === 'pace') n.params.mode = 'steps';
      }
      if (n.type === 'slider' && key !== 'value') n.params.value = Math.min(Number(n.params.max), Math.max(Number(n.params.min), n.params.value));
    }, { coalesce: `p:${id}:${key}` });
  },
  setCell(id, i, op) {
    store.update((g) => {
      const n = nodeById(g, id);
      const c = n.params.cells[i];
      if (n.type === 'chords') {
        if (op.sym !== undefined) c.sym = op.sym;
        if (op.d !== undefined) c.d = op.d;
        if (op.rest) { c.sym = null; c.d = null; }
        if (op.cycleLen) c.len = ((c.len || 1) % Math.min(4, n.params.steps - i)) + 1;
        if (!(effectiveKey(g, n) ? c.d : c.sym)) c.len = 1;
        if (c.len > n.params.steps - i) c.len = n.params.steps - i;
        return;
      }
      const pitched = n.type === 'melody';
      const key = pitched ? effectiveKey(g, n) : null;
      const deg = !!key, f = deg ? 'd' : 'n';
      const leaf = op.sub !== undefined && op.sub >= 0 ? ((c.sub = c.sub || []), (c.sub[op.sub] = c.sub[op.sub] || {})) : c;
      if (op.row !== undefined) {
        const model = pitchModel(key, n.params.octave, n.nr);
        const v = model.pitchAt(op.row);
        const cur = cellNotes(leaf, deg);
        const next = cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v].sort((x, y) => model.rank(x) - model.rank(y));
        leaf[f] = next.length ? next : null;
      }
      if (op.toggle) leaf.on = !leaf.on;
      if (op.vel !== undefined) c.vel = op.vel;
      if (op.setX !== undefined) applyX(c, pitched, f, op.setX);
      if (op.cycleX) cycleX(c, pitched, f);
      if (op.setPartLen) { const [k, L] = op.setPartLen, px = parseX(c); if (px.type === 'sub' && c.sub?.[k]) c.sub[k].len = Math.max(1, Math.min(Math.round(L) || 1, px.n - k)); }
      if (op.cycleLen) {
        const max = Math.min(4, n.params.steps - i);
        c.len = ((c.len || 1) % max) + 1;
      }
      if (!stepHas(c, deg, pitched)) c.len = 1;
      if (c.len > n.params.steps - i) c.len = n.params.steps - i;
    }, { coalesce: `cell:${id}:${i}:${Object.keys(op)[0]}` });
  },
  setTrack(id, ti, op) {
    store.update((g) => {
      const n = nodeById(g, id);
      const ts = n.params.tracks;
      if (op.add) { if (ts.length < MAX_TRACKS) ts.push({ name: 'cp', mute: false, cells: Array.from({ length: n.params.steps }, () => ({ on: false })) }); return; }
      const t = ts[ti];
      if (!t) return;
      if (op.remove) ts.splice(ti, 1);
      if (op.name !== undefined) t.name = op.name;
      if (op.step !== undefined) {
        const c = t.cells[op.step];
        if (op.setX !== undefined) applyX(c, false, 'on', op.setX);
        else if (op.cycleX) cycleX(c, false, 'on');
        else { const leaf = op.sub !== undefined && op.sub >= 0 ? ((c.sub = c.sub || []), (c.sub[op.sub] = c.sub[op.sub] || {})) : c; leaf.on = !leaf.on; }
      }
      if (op.mute) t.mute = !t.mute;
    }, { coalesce: `track:${id}:${ti}:${Object.keys(op)[0]}` });
  },
  moveNodes(pos) {
    const ids = Object.keys(pos);
    store.update((g) => { for (const n of g.nodes) if (pos[n.id]) { n.x = pos[n.id].x; n.y = pos[n.id].y; } }, { coalesce: ids.length > 1 ? 'move:multi' : 'move:' + ids[0] });
  },
  setNodeWidth(id, w) {
    store.update((g) => { const n = nodeById(g, id); if (w) n.w = w; else delete n.w; }, { coalesce: 'resize:' + id });
  },
  // Sample Source: consent and downloads (the manager in src/samplesource.js decides; nothing downloads until the person adds or allows a file)
  sourceStatus(spec) { return sourceManager().status(spec); },
  sourcePicture(spec) { return soundPicture(spec); },
  allowSource(id) { const n = nodeById(store.graph, id), spec = String(n?.params.src || '').trim(); if (spec) sourceManager().request(spec, { origin: 'own' }); },
  // typing or pasting a file address and leaving the box: a web link (github.com/.../blob/main/x.wav, raw.githubusercontent.com/...) is changed into the github:OWNER/REPO@REF/PATH form first, so what is shown and what is allowed is the exact address the module will use
  confirmSource(id) {
    const n = nodeById(store.graph, id), text = String(n?.params.src || '').trim();
    if (!n || !text) return;
    const c = specFromUrl(text);
    if (!c.ok) { toast('Not a usable address: ' + c.why + '. Use github:OWNER/REPO@BRANCH/file.wav or a github.com link to a .wav file.', [], 6000); return; }
    if (c.spec !== text) { store.update((g) => { const m = nodeById(g, id); if (m && m.type === 'samplesource') m.params.src = c.spec; }, { label: 'Source address' }); toast('Address changed to ' + c.spec, [undoAction], 5000); }
    this.allowSource(id);
  },
  declineSource(id) { const n = nodeById(store.graph, id), spec = String(n?.params.src || '').trim(); if (spec) sourceManager().decline(spec); },
  // the "+ URL" page of the Sample's sound list asks for the file first: the person pressed Add, so it downloads and is checked now, and the Sample only changes once it is ready
  checkSource(spec) { return sourceManager().request(spec, { origin: 'own' }); },
  // the Sample's sound list has an "add a GitHub address" page: the Sample becomes a Sample Source in place (same spot, same cables, same settings), and the file downloads because the person just added it
  sampleToSource(id, spec) {
    const p = parseSampleSpec(spec);
    if (!p.ok) { toast('Not a usable address: ' + p.why + '.', [], 5000); return; }
    let changed = false;
    store.update((g) => { const n = nodeById(g, id); if (n && n.type === 'sample') { flipSource(n, 'file', p.canonical); changed = true; } }, { label: 'Source: Bank to GitHub file' });
    if (changed) { sourceManager().request(p.canonical, { origin: 'own' }); toast('This Source now plays a GitHub file. Downloading it from github.com/' + p.identity + '…', [undoAction], 5000); }
  },
  // the switch at the top of a Source: Bank (sounds by name) or GitHub file. The same module changes its kind in place (same spot, same cables, same shared settings); what the other side held is kept, so switching back loses nothing. A file that was there before is NOT downloaded again by the switch: the module asks first.
  switchSource(id, mode) {
    let done = false;
    store.update((g) => { const n = nodeById(g, id); if (n && (n.type === 'sample' || n.type === 'samplesource') && (mode === 'file') === (n.type === 'sample')) { flipSource(n, mode); done = true; } }, { label: mode === 'file' ? 'Source: GitHub file' : 'Source: Bank' });
    if (done) toast(mode === 'file' ? 'This Source now plays a GitHub file. Paste its address in the box; nothing downloads until you allow it.' : 'This Source plays sounds from the banks again.', [undoAction], 4000);
  },
  setNodeRows(id, nr) {
    store.update((g) => { const n = nodeById(g, id); if (nr) n.nr = nr; else delete n.nr; }, { coalesce: 'resize:' + id });
  },
  groupNodes(ids) {
    if (ids.length < 2) return;
    store.update((g) => { g.groups = (g.groups || []).map((gr) => ({ ...gr, nodes: gr.nodes.filter((i) => !ids.includes(i)) })); g.groups.push({ id: uid('g'), name: 'Group', nodes: [...ids], collapsed: false }); }, { label: 'group' });
    board.select(null);
    toast(`Grouped ${ids.length} modules`, [undoAction], 3500);
  },
  ungroup(gid) { store.update((g) => { g.groups = (g.groups || []).filter((x) => x.id !== gid); }, { label: 'ungroup' }); },
  toggleGroup(gid) { store.update((g) => { const gr = (g.groups || []).find((x) => x.id === gid); if (gr) gr.collapsed = !gr.collapsed; }, { label: 'collapse group' }); },
  renameGroup(gid, name) { store.update((g) => { const gr = (g.groups || []).find((x) => x.id === gid); if (gr) gr.name = name; }, { coalesce: 'rename:' + gid }); },
  removeNodes(ids) {
    const set = new Set(ids);
    let joined = 0;
    store.update((g) => { joined = removeNodesBridged(g, [...set]); });
    toast(`Removed ${ids.length} modules${joined ? ' and joined the cables across the gap' : ''}`, [undoAction]);
  },
  duplicateNodes(ids) {
    const g0 = store.graph, picked = g0.nodes.filter((n) => ids.includes(n.id) && !MODULES[n.type].single);
    if (!picked.length) return toast('Nothing to copy: that kind of module is only allowed once.');
    const map = new Map(), copies = [];
    for (const src of picked) { const c = JSON.parse(JSON.stringify(src)); c.id = uid('n'); c.x += 56; c.y += 56; map.set(src.id, c.id); copies.push(c); }
    const wires = g0.wires.filter((w) => map.has(w.from.node) && map.has(w.to.node)).map((w) => ({ id: uid('w'), from: { node: map.get(w.from.node), port: w.from.port }, to: { node: map.get(w.to.node), port: w.to.port } }));
    store.update((g) => { g.nodes.push(...copies); g.wires.push(...wires); }, { label: 'duplicate' });
    board.select(copies.map((c) => c.id));
    toast(`Duplicated ${copies.length} module${copies.length > 1 ? 's' : ''}`, [undoAction], 3500);
  },
  collapseNodes(ids, collapsed) {
    store.update((g) => { for (const n of g.nodes) if (ids.includes(n.id)) { if (collapsed) n.collapsed = true; else delete n.collapsed; } }, { label: collapsed ? 'minimize' : 'expand' });
  },
  muteNodes(ids, muted) {
    store.update((g) => { for (const n of g.nodes) if (ids.includes(n.id) && MUTE_KIND[n.type]) { if (muted) n.muted = true; else delete n.muted; } }, { label: muted ? 'mute' : 'unmute' });
  },
  muteGroup(gid) {   // silence (or bring back) every sound and effect in a group with one click
    const gr = (store.graph.groups || []).find((x) => x.id === gid); if (!gr) return;
    const m = gr.nodes.map((id) => nodeById(store.graph, id)).filter((n) => n && MUTE_KIND[n.type]);
    if (m.length) hooks.muteNodes(gr.nodes, !m.every((n) => n.muted));
  },
  alignNodes(ids, mode) {
    const sel = store.graph.nodes.filter((n) => ids.includes(n.id));
    if (sel.length < 2) return;
    const edge = mode === 'left' ? Math.min(...sel.map((n) => n.x)) : Math.min(...sel.map((n) => n.y));
    store.update((g) => { for (const n of g.nodes) if (ids.includes(n.id)) { if (mode === 'left') n.x = edge; else n.y = edge; } }, { label: 'align' });
  },
  applyFmPreset(id, presetId) {
    const preset = FM_PRESETS.find((x) => x.id === presetId), def = MODULES.fm;
    if (!preset) return;
    store.update((g) => {
      const n = nodeById(g, id);
      for (const spec of def.params) n.params[spec.key] = spec.def;
      Object.assign(n.params, preset.params);
    }, { label: 'FM preset ' + preset.label });
    toast(`FM preset: ${preset.label}`, [undoAction], 2500);
  },
  // A Sample whose pattern names several sounds becomes a Drum Machine: one row per sound, the steps worked out from the pattern. The module keeps its place, cables and group.
  convertToDrums(id) {
    const n = nodeById(store.graph, id);
    if (!n || n.type !== 'sample') return;
    if (wiresInto(store.graph, id, 'in').length) return toast('This Sample is timed by a rhythm cable, which a Drum Machine does not take. Unplug the cable first.', [], 6000);
    const r = patternToDrums(n.params.name);
    if (r.error) return toast(r.error, [], 7000);
    const sdef = MODULES.sample.params;
    const lost = ['n', 'cut', 'speed', 'attack', 'decay', 'sustain', 'release', 'lpf'].filter((k) => n.params[k] !== sdef.find((p) => p.key === k).def).concat(n.params.fit === 'on' ? ['fit'] : []);
    store.update((g) => {
      const s = nodeById(g, id);
      s.type = 'drums';
      s.params = { ...defaultParams('drums'), steps: r.steps, mode: 'steps', bank: n.params.bank, gain: n.params.gain, pan: n.params.pan, tracks: JSON.parse(JSON.stringify(r.tracks)) };
      g.wires = g.wires.filter((w) => !(w.to.node === id && w.to.port.startsWith('p:') && !['p:gain', 'p:pan'].includes(w.to.port)));   // cables into settings the Drum Machine does not have
    }, { label: 'convert to Drum Machine' });
    toast(`Now a Drum Machine: ${r.tracks.length} rows, ${r.steps} steps.${r.alternates ? ' The first cycle of the pattern was used.' : ''}${lost.length ? ` The Sample's ${lost.join(', ')} setting${lost.length > 1 ? 's' : ''} had no place on a Drum Machine.` : ''}`, [undoAction], 9000);
  },
  recordTake(id) { openRecord(id); },
  openTakeEditor(id) { takeDock.open(id); },
  // the notes of a Take after a click or drag on its roll (one undo step for a whole drag)
  editTake(id, events) {
    store.update((g) => {
      const n = nodeById(g, id); if (!n || n.type !== 'take') return;
      n.params.events = cleanParams('take', { ...n.params, events }).events;
    }, { coalesce: 'take:' + id, label: 'edit a take' });
  },
  // a new recording for a Take: the notes it had are kept as an earlier take (the last five), so nothing you played is lost
  setTake(id, take, grid) {
    store.update((g) => {
      const n = nodeById(g, id); if (!n || n.type !== 'take') return;
      const old = { at: Date.now(), bpm: n.params.bpm, beats: n.params.beats, len: n.params.len || 0, grid: n.params.grid, events: n.params.events || [] };
      const versions = old.events.length ? [old, ...(n.params.versions || [])] : (n.params.versions || []);
      Object.assign(n.params, cleanParams('take', { ...n.params, events: take.events, len: 0, bpm: take.bpm, beats: take.beatsPerBar, grid: grid || n.params.grid, versions: versions.slice(0, 5) }));
    }, { label: 're-record a take' });
    toast('Take replaced. The one before is under Earlier takes.', [undoAction], 5000);
  },
  restoreTake(id, i) {
    store.update((g) => {
      const n = nodeById(g, id), v = n?.params.versions?.[i]; if (!n || !v) return;
      const cur = { at: Date.now(), bpm: n.params.bpm, beats: n.params.beats, len: n.params.len || 0, grid: n.params.grid, events: n.params.events || [] }, rest = n.params.versions.filter((_, k) => k !== i);
      Object.assign(n.params, cleanParams('take', { ...n.params, events: v.events, len: v.len || 0, grid: v.grid || n.params.grid, bpm: v.bpm, beats: v.beats, versions: (cur.events.length ? [cur, ...rest] : rest).slice(0, 5) }));
    }, { label: 'go back to an earlier take' });
    toast('Earlier take restored. The one you had is kept too.', [undoAction], 4000);
  },
  convertSeq(id) {   // Melody Sequencer <-> Note Pattern, Rhythm Sequencer <-> Hit Pattern
    const n = nodeById(store.graph, id), cv = n && CONVERTERS[n.type];
    if (!cv) return;
    const r = cv.run(store.graph, n);
    if (r.error) return toast(r.error, [], 7000);
    store.update((g) => {
      const s = nodeById(g, id);
      s.type = r.type; s.params = r.params;
      g.wires = g.wires.filter((w) => w.to.node !== id);   // the new module has no inputs (a Key cable is no longer needed)
    }, { label: 'convert to ' + MODULES[r.type].title });
    toast(r.note, [undoAction], 7000);
  },
  applyFmAlgorithm(id, algoId) {
    const al = FM_ALGORITHMS.find((x) => x.id === algoId);
    if (!al) return;
    store.update((g) => {
      const n = nodeById(g, id), spec = (k) => MODULES.fm.params.find((s) => s.key === k);
      for (let i = 1; i <= 4; i++) for (let j = 0; j <= 4; j++) if (i !== j) { const k = fmLinkKey(i, j); if (spec(k)) n.params[k] = 0; }
      for (const [a, b, amt] of al.links) { const k = fmLinkKey(a, b); if (spec(k)) n.params[k] = amt; }
    }, { label: 'FM algorithm ' + al.label });
    toast(`FM algorithm: ${al.label}`, [undoAction], 2500);
  },
  applyMelodyTemplate(id, tplId) {
    const tpl = MELODY_TEMPLATES.find((x) => x.id === tplId);
    if (!tpl) return;
    store.update((g) => {
      const n = nodeById(g, id);
      n.params.steps = tpl.degrees.length;
      n.params.mode = tpl.degrees.length > 8 ? 'pace' : 'steps';
      if (tpl.octave) n.params.octave = tpl.octave;
      // a melody in "off: note names" mode has no scale to count steps in, so the tune is written out as notes of C major
      const noScale = !effectiveKey(g, n);
      const oct = n.params.octave || 3;
      const note = (d) => { const semi = SCALES.major[((d % 7) + 7) % 7] + 12 * Math.floor(d / 7); return NOTE_NAMES[semi % 12] + (oct + Math.floor(semi / 12)); };
      n.params.cells = tpl.degrees.map((d, i) => (noScale ? { n: d === null ? null : [note(d)], d: null, len: tpl.len[i] || 1, vel: 1 } : { n: null, d, len: tpl.len[i] || 1, vel: 1 }));
    }, { label: 'melody ' + tpl.label });
    toast(`Melody: ${tpl.label}`, [undoAction], 2500);
  },
  applyDrumPreset(id, presetId) {
    const preset = DRUM_PRESETS.find((x) => x.id === presetId);
    if (!preset) return;
    store.update((g) => { const n = nodeById(g, id); n.params.bank = preset.params.bank; n.params.steps = preset.params.steps; n.params.tracks = JSON.parse(JSON.stringify(preset.params.tracks)); }, { label: 'drum kit ' + preset.label });
    toast(`Drum kit: ${preset.label}`, [undoAction], 2500);
  },
  showHelp,
  moveNode(id, x, y) {
    store.update((g) => { const n = nodeById(g, id); n.x = x; n.y = y; }, { coalesce: 'move:' + id });
  },
  applyChordPreset(id, preset) {
    store.update((g) => { const n = nodeById(g, id); n.params.steps = preset.degrees.length; n.params.cells = presetCells(preset); }, { label: 'preset ' + preset.id });
  },
  layout(pos, merge = false) {
    const apply = (g) => { for (const n of g.nodes) if (pos[n.id]) { n.x = pos[n.id].x; n.y = pos[n.id].y; } };
    if (merge) store.amend(apply, { label: 'tidy' }); else store.update(apply, { label: 'tidy' });
    requestAnimationFrame(() => board.fit());
  },
  formmap() { openFormMap(); },
  grab(id) { openGrabFor(id); },
  bake(id) { openGrabFor(id, true); },
  xray(id, anchor) { xray.open(id, anchor); },   // pin a small panel showing what comes out of this module (src/xray.js)
  duplicate(id) {
    const src = nodeById(store.graph, id);
    if (!src || MODULES[src.type].single) return toast(`Only one ${MODULES[src.type].title} is allowed.`);
    const copy = JSON.parse(JSON.stringify(src));
    copy.id = uid('n'); copy.x += 48; copy.y += 48;
    store.update((g) => g.nodes.push(copy), { label: 'duplicate' });
    board.select(copy.id);
  },
  toggleMute(id) {
    store.update((g) => { const n = nodeById(g, id); n.muted = !n.muted; if (!n.muted) delete n.muted; }, { label: 'mute' });
  },
  // listening without changing the board (src/audition.js): solo some sound makers, or loop one section of an Arrange. Not saved, not sent to a room.
  isSolo: (id) => audition.solo.has(id),
  toggleSolo(id) { if (audition.solo.has(id)) audition.solo.delete(id); else audition.solo.add(id); auditionChanged(); },
  collapse(id) {
    store.update((g) => { const n = nodeById(g, id); n.collapsed = !n.collapsed; });
  },
};
let roomApi = null;   // set when the rehearsal rooms are on (?rooms): while in a room, undo and redo are per person (src/roomsync.js)
const board = createBoard(boardEl, store, hooks);
// the Take editor at the bottom of the screen (src/takedock.js): the notes go through the same store as everything else, so undo and rooms see them
const takeDock = createTakeDock({
  host: dockHost, store, h,
  edit(id, events, key) {
    store.update((g) => { const n = nodeById(g, id); if (!n || n.type !== 'take') return; n.params.events = cleanParams('take', { ...n.params, events }).events; }, { coalesce: key ? key + ':' + id : null, label: 'edit a take' });
  },
  setParams(id, patch) {
    store.update((g) => { const n = nodeById(g, id); if (!n || n.type !== 'take') return; Object.assign(n.params, cleanParams('take', { ...n.params, ...patch })); }, { label: 'change a take' });
  },
  // the length of the take in beats, with the notes after the new end already cut (one undo step)
  setLength(id, beats, events) {
    store.update((g) => { const n = nodeById(g, id); if (!n || n.type !== 'take') return; Object.assign(n.params, cleanParams('take', { ...n.params, len: beats, ...(events ? { events } : {}) })); }, { label: 'change the length of a take' });
  },
  rerecord: (id) => openRecord(id), restore: (id, i) => hooks.restoreTake(id, i),
  undo: () => doUndo(), redo: () => doRedo(),
  afterResize: () => { requestAnimationFrame(() => board?.drawCables?.()); },
});
board.onTakeHead((id, beat) => (id === null ? takeDock.clearHead() : takeDock.setHead(id, beat)));
if (import.meta.env.DEV) window.__app = { store, hooks, LESSONS, setPref, panel, engine, takeDock };   // developer-only, for tests
{ const room = createRoomUI({ board, store, showModal, closeModal, notify: (t) => toast(t, [], 5000), onUndoChange: () => refreshUndo(), onLeft: () => { const own = storage.personal(); if (own) toast('You left the room. The board you had before you joined is saved.', [{ label: 'Get my board back', fn: () => { store.replace(own, 'my own board'); storage.clearPersonal(); board.fit?.(); } }], 20000); } }); roomButtonSlot.replaceWith(room.button); roomApi = room; if (import.meta.env.DEV) window.__room = room; }   // rooms are open to everyone (D91); ?rooms=local is the one-browser rehearsal
const palette = buildPalette(paletteEl, hooks, () => store.graph);
const views = createViews({ board, store, engine, getEvaluated: () => evaluated });
views.start();
onCatalog(() => board.sync());
loadCatalog();

// ---------- compile -> panel -> engine ----------
let evalTimer = null;
// The person's own text. `textBase` is the board's code at the moment the text last agreed with the board.
let textBase = current.code, applying = false, syncState = { state: 'ok' };
const TEXT_KEY = 'pb.codeText';
const saveText = () => { try { if (panel.diverged) localStorage.setItem(TEXT_KEY, JSON.stringify({ text: panel.code, base: current.code })); else localStorage.removeItem(TEXT_KEY); } catch { /* private mode */ } };
const knownSounds = () => (name, bank) => soundsFor(bank || '').includes(name);   // a sound name is checked against the bank on its own Sample
function renderSync() {
  const s = syncState, kids = [];
  const btn = (label, fn) => h('button', { class: 'btn sm', onclick: fn }, label);
  const showBoard = () => { panel.setCompiled(current, showNotes); textBase = current.code; setSync({ state: 'ok' }); saveText(); };
  const makeBoardMatch = () => { codeTyped(panel.code, { full: true }); };
  if (s.state === 'error') kids.push(h('div', { class: 'sync-err' }, s.message, h('div', { class: 'sync-sub' }, 'The board keeps the last version that was valid. Fix the text and it will follow.')));
  else if (s.state === 'partial') {
    kids.push(h('div', { class: 'sync-warn' }, `${s.parts.length} part${s.parts.length === 1 ? ' of your code stays' : 's of your code stay'} in your text but ${s.parts.length === 1 ? 'does' : 'do'} not play here:`),
      ...s.parts.slice(0, 5).map((p) => h('div', { class: 'sync-item' }, (p.line ? 'line ' + p.line + ': ' : '') + String(p.text).slice(0, 60) + ' — ' + p.why)),
      ...(s.notes || []).map((n) => h('div', { class: 'sync-sub' }, n)),
      h('div', { class: 'sync-sub' }, '"Copy" and "Open in strudel.cc" use your full text, so they run in Strudel as written.'));
    if (s.differs) kids.push(h('div', { class: 'sync-warn' }, 'The text and the board also say different things elsewhere.'), h('div', { class: 'sync-row' }, btn('Make the text match the board', showBoard), btn('Make the board match the text', makeBoardMatch)));
  } else if (s.state === 'differs') {
    kids.push(h('div', { class: 'sync-warn' }, s.message || 'The text and the board say different things.'), h('div', { class: 'sync-row' }, btn('Make the text match the board', showBoard), btn('Make the board match the text', makeBoardMatch)));
  } else if (panel.diverged && panel.aligned) {
    kids.push(h('div', { class: 'sync-sub' }, 'The comments under the code are kept here. They do not play. ', btn('Remove them', showBoard)));
  } else if (panel.diverged) {
    kids.push(h('div', { class: 'sync-sub' }, 'Your own spacing and comments are kept. Highlights and notes are off while your text differs from the board\'s code. ', btn('Show the board\'s code', showBoard)));
  }
  if (s.state === 'ok' || s.state === 'differs') for (const n of s.notes || []) kids.push(h('div', { class: 'sync-sub' }, n));   // what the reader noticed or changed on the way in (a long spelling made shorter, a sound that will be silent)
  syncEl.replaceChildren(...kids);
  syncEl.hidden = !kids.length;
}
function setSync(s) { syncState = s; renderSync(); paintShort(); }
// the person typed: apply their text to the board as the smallest change, then read the board back to check the text still says what the board says
function codeTyped(text, { full = false } = {}) {
  if (getPrefs().codeEdit === 'numbers') return;
  // an empty patch shows the board's own hint as a comment; once real code is typed beside it, the hint goes away (it was never the person's text)
  if (text.includes(EMPTY_NOTE) && text.replace(EMPTY_NOTE, '').trim() && !store.graph.nodes.some((n) => n.type === 'output')) { text = text.replace(EMPTY_NOTE, '').replace(/[ \t]+$/gm, ''); panel.patch(text); }
  const sounds = knownSounds();
  const res = applyCodeEdit(store.graph, text, { sounds, baseCode: full ? null : textBase });
  if (res.error) { setSync({ state: 'error', message: res.error }); return; }
  const ch = res.changes;
  if (ch.updated.length || ch.added.length || ch.removed.length) {
    applying = true;
    try { store.update((g) => { g.nodes = res.graph.nodes; g.wires = res.graph.wires; if (res.graph.groups) g.groups = res.graph.groups; else delete g.groups; }, { label: 'edit code', coalesce: 'code' }); }
    finally { applying = false; }
    if (res.via === 'replace') requestAnimationFrame(() => board.tidy({ merge: true }));   // a rebuilt board: lay the new modules out like an import does
  }
  textBase = current.code;
  setSync(checkSync(store.graph, text, { sounds }));
  saveText();
}
const audition = { solo: new Set(), loop: false, section: 1 };
let evaluatedRun = '';   // the code the player last ran (what is heard, which an audition can change)
function loopSpec() {
  if (!audition.loop) return null;
  const a = arranges(store.graph)[0]; if (!a) return null;
  return { arrange: a.id, section: Math.min(Math.max(1, audition.section), a.params.n || 1) };
}
// what the player runs: the board, or the board with the audition applied
function heard() {
  const g = auditionGraph(store.graph, { solo: audition.solo, loop: loopSpec() });
  const r = g === store.graph ? current : compile(g);
  return r.run ?? r.code;
}
function auditionChanged(refresh = true) {
  audition.solo = new Set([...audition.solo].filter((id) => nodeById(store.graph, id)));
  const a = arranges(store.graph)[0], looping = !!loopSpec();
  songBtn.hidden = !a; songBtn.textContent = looping ? `Loop · section ${loopSpec().section}` : 'Song'; songBtn.classList.toggle('on', looping); songBtn.setAttribute('aria-pressed', String(looping));
  songBtn.title = looping ? 'Playing one section over and over. Click to play the whole song again.' : 'Playing the whole song. Click to loop one section (the one the selected module is in, or the first).';
  soloClear.hidden = !audition.solo.size; soloClear.replaceChildren(`Solo (${audition.solo.size}) `, icon('close', 11));
  if (refresh) board.sync?.();
  if (engine.playing) paintStatus();   // a solo or a section loop changes what can be heard
  if (engine.playing && heard() !== evaluatedRun) { clearTimeout(evalTimer); evalTimer = setTimeout(runEval, 60); }
}
songBtn.addEventListener('click', () => {
  const a = arranges(store.graph)[0]; if (!a) return;
  if (audition.loop) audition.loop = false;
  else { audition.loop = true; const sel = board.selected, k = sel ? sectionOf(store.graph, a.id, sel) : null; audition.section = k || audition.section || 1; }
  auditionChanged();
});
soloClear.addEventListener('click', () => { audition.solo.clear(); auditionChanged(); });
function afterChange(meta = {}) {
  // a module was dragged: nothing but a position changed, so the music, the code and every module's face are as they were
  if (typeof meta.coalesce === 'string' && meta.coalesce.startsWith('move:') && !meta.replaced && !meta.removed?.length && board.moved?.()) { refreshUndo(); return; }
  const prev = current.code;
  current = compile(store.graph);
  if (meta.label === 'undo' && importNote && prev === importNote.code && current.code !== prev && panel.code.endsWith(importNote.note)) {
    const body = panel.code.slice(0, -importNote.note.length);
    panel.patch(body.trim() === prev.trim() ? prev : body);
  }
  if (applying) panel.sync(current, showNotes);
  else if (!panel.diverged || (meta.replaced && meta.label !== 'undo' && meta.label !== 'redo')) { panel.setCompiled(current, showNotes); textBase = current.code; if (syncState.state !== 'ok') setSync({ state: 'ok' }); else renderSync(); saveText(); }   // a whole new patch starts from the board's code
  else {   // a change made on the board, while the text has the person's own layout: carry it into their text as one small edit
    const patched = patchText(panel.code, prev, current.code);
    if (patched === null) { panel.sync(current, showNotes); setSync({ state: 'differs', message: 'The board changed where your text was edited, so the text was not updated.' }); }
    else { panel.patch(patched); panel.sync(current, showNotes); textBase = current.code; setSync(checkSync(store.graph, patched, { sounds: knownSounds() })); }
    saveText();
  }
  paintShort();
  board.sync();
  syncBpm();
  views.dirty();
  palette.sync();
  refreshUndo();
  renderIssues();
  if (engine.playing) paintStatus();
  if (engine.playing && current.code !== evaluated.code) {
    clearTimeout(evalTimer);
    evalTimer = setTimeout(runEval, 140);
  }
  auditionChanged(false);
}
async function runEval() {
  evaluated = current; evaluatedRun = heard();
  await engine.evaluate(evaluatedRun);
}
function renderIssues() {
  issuesEl.replaceChildren(...current.issues.map((i) => h('div', { class: 'issue', onmouseenter: () => hooks.hover({ node: i.node }), onmouseleave: () => hooks.hover(null) }, '• ' + i.msg)), ...(current.issues.some((i) => isTooDense(i.msg)) && getAI().key ? [lightenButton(current.issues)] : []));
}
// A board the guard refuses as too dense (more than MAX_EXPANDED events per cycle in one chain): if an AI key is set, offer to have it lightened. The AI's answer comes in through Import like any other: nothing changes until the person accepts it.
function lightenButton(issues) { return h('button', { class: 'btn sm', id: 'ai-lighten', title: 'Asks the AI to rewrite the board so that nothing is over the limit. You see the result in Import before anything changes.', onclick: () => lightenWithAI(issues) }, `Ask the AI to lighten this (under ${MAX_EXPANDED.toLocaleString('en')} events per cycle)`); }
async function lightenWithAI(issues = [], say = (t) => toast(t, [], 3000)) {
  if (!getAI().key) return toast('Set an AI key first (AI button).', [], 4000);
  const dense = issues.filter((i) => isTooDense(i.msg)), left = dense.map((i) => nodeById(store.graph, i.node)).filter((n) => n && (n.type === 'codesource' || n.type === 'code') && n.params.code).map((n) => n.params.code);
  const request = `This patch is too dense: Patchboard refuses any chain that would make more than ${MAX_EXPANDED} events per cycle (a typical song uses a few hundred). Make it lighter so that every chain is under ${MAX_EXPANDED}, by lowering the counts (fast, ply, chop, segment, echo, repeats like *64) and thinning the busiest rhythms, while keeping the character of the music as much as you can.${dense.length ? `\nThe refusal said: ${dense.map((i) => i.msg).slice(0, 3).join(' | ')}` : ''}${left.length ? `\nCode that was left out because it was too dense:\n${left.slice(0, 3).join('\n---\n').slice(0, 3000)}` : ''}`;
  say('Asking the AI to lighten the board…');
  try { await aiRefine(request, say); } catch (e) { toast('The AI could not do this: ' + String((e && e.message) || e).slice(0, 140), [], 8000); }
}
store.subscribe((g, meta) => {
  afterChange(meta);
  if (meta.removed?.length) meta.removed.forEach((r) => toast(`A cable was removed: ${r.reason}`, [undoAction]));
});

// Sample Source files: whatever is on the board arrives as "new" (an earlier approval of the exact same commit in this browser loads it; nothing else does), and files the board no longer names are let go
function syncSources() {
  const mgr = sourceManager(), want = new Set();
  for (const n of store.graph.nodes) if (n.type === 'samplesource') { const p = parseSampleSpec(String(n.params.src || '').trim()); if (p.ok) { want.add(p.canonical); mgr.request(p.canonical); } }
  for (const spec of mgr.specs()) if (!want.has(spec)) mgr.release(spec);
  ensureSourceSounds(want);
}
// every address a module names has a sound entry (a silent placeholder until the real one is loaded), so a file that is not allowed yet never makes the player complain
function ensureSourceSounds(want) { ensurePlaceholders([...want].map(sampleNameSync).filter(Boolean)); }
store.subscribe(syncSources);
syncSources();
sourceManager().subscribe(() => { board.sync(); syncSourcesNames(); });
function syncSourcesNames() { const want = new Set(); for (const n of store.graph.nodes) if (n.type === 'samplesource') { const p = parseSampleSpec(String(n.params.src || '').trim()); if (p.ok) want.add(p.canonical); } ensureSourceSounds(want); }

// slider modules move the live value immediately; the re-evaluation that follows keeps the code identical
function liveSlider() {
  for (const n of store.graph.nodes) {
    if (n.type !== 'slider' && n.type !== 'macro') continue;
    const lo = n.type === 'macro' ? 0 : Number(n.params.min), hi = n.type === 'macro' ? 1 : Number(n.params.max);
    // a slider plugged into several knobs is written once per cable: move every copy
    for (const seg of current.segments) {
      if (seg.node !== n.id || seg.role !== 'knob' || seg.key !== 'value') continue;
      engine.setSlider('slider_' + (seg.from + 'slider('.length), Math.min(hi, Math.max(lo, n.params.value)));
    }
  }
}
store.subscribe(liveSlider);
const xray = createXray({ h, getGraph: () => store.graph, isPlaying: () => engine.playing, findInvoker: (id) => document.querySelector(`.node[data-id="${id}"] .n-btn[title="More"]`) });
store.subscribe(() => xray.update());
try { if (localStorage.getItem('pb.perf') === '1') window.__xrayStress = xray.stress; } catch { /* storage unavailable */ }   // the performance harness (scripts/perf-play.mjs) asks the x-ray to read over and over
// the browser can refuse to save (its storage is full, or blocked): say so, because a refresh would lose the work
let lastSaveWarn = 0;
store.onSave((ok) => { if (!ok && Date.now() - lastSaveWarn > 300000) { lastSaveWarn = Date.now(); toast('This board could not be saved: the browser\'s storage is full or blocked. Export it now to keep your work.', [{ label: 'Export', fn: () => exportBtn.click() }], 25000); } });

// ---------- visuals from real events ----------
function segmentsAt(loc) {
  const hit = [];
  for (const s of evaluated.segments) if (loc.start >= (s.rfrom ?? s.from) && loc.end <= (s.rto ?? s.to)) hit.push(s);   // event positions come from the code that ran, which differs from the text shown when a Source has a readable name
  return hit;
}
engine.onHap(({ locations, delayMs, durMs, value }) => {
  if (getPrefs().animations === false) return;
  if (getPrefs().easeWhenBusy !== false && strain.level >= 2) return;   // the page is struggling (D140): no flashes or cable dots until it recovers
  const nodes = new Set(), steps = [], ranges = [], textHits = [], mixTags = new Set(), trigTags = new Set();
  for (const loc of locations) {
    for (const s of segmentsAt(loc)) {
      nodes.add(s.node);
      s.mix?.forEach((t) => mixTags.add(t)); s.trig?.forEach((t) => trigTags.add(t));
      const rf = s.rfrom ?? s.from;
      if (s.role === 'mini' && s.key === undefined && store.graph.nodes.find((x) => x.id === s.node)?.type === 'sample') textHits.push([s.node, loc.start - rf - 1, loc.end - rf - 1]);
      if (s.step !== undefined) steps.push([s.node, s.step, s.track]);
      if (s.role === 'mini') ranges.push({ start: Math.min(s.to, s.from + (loc.start - rf)), end: Math.min(s.to, s.from + (loc.end - rf)) });   // back to the text shown
    }
  }
  if (!nodes.size) return;
  const g = store.graph;
  // BFS downstream from the modules that made the event: each hop is one cable pulse
  const depth = new Map([...nodes].map((n) => [n, 0]));
  const queue = [...nodes];
  const edges = [];
  while (queue.length) {
    const id = queue.shift();
    for (const w of wiresFrom(g, id)) {
      if (w.to.port.startsWith('p:')) continue;
      edges.push([w, depth.get(id)]);
      if (!depth.has(w.to.node)) { depth.set(w.to.node, depth.get(id) + 1); queue.push(w.to.node); }
    }
  }
  setTimeout(() => {
    nodes.forEach((n) => board.flashNode(n, Math.min(durMs, 260)));
    steps.forEach(([n, s, tr]) => board.flashStep(n, s, Math.min(Math.max(durMs, 120), 600), tr));
    if (ranges.length && !panel.diverged) panel.flash(ranges, Math.min(Math.max(durMs, 140), 700));
    textHits.forEach(([nid, a, b]) => board.flashText(nid, a, b, Math.min(Math.max(durMs, 120), 600)));
    const lvl = Math.min(1, (Number.isFinite(Number(value?.velocity)) ? Number(value.velocity) : 1) * (Number.isFinite(Number(value?.gain)) ? Number(value.gain) : 1));
    // strips and Duck dips come from the code that played this very event (each stretch of code knows which strip it feeds), not from every cable out of the source
    for (const t of mixTags) { const [mid, port] = t.split(':'); if (nodeById(g, mid)?.type === 'mixer') board.mixerHit(mid, port, lvl, durMs); }
    const num = (v, d) => (v !== undefined && v !== null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d);
    for (const id of trigTags) {
      const duck = nodeById(g, id); if (duck?.type !== 'duck') continue;
      duckStrips(g, duck).forEach(([m, port]) => board.mixerDuck(m, port, num(value?.duckdepth, num(duck.params.depth, 0)), num(value?.duckattack, num(duck.params.attack, 0.16))));   // the depth and attack the event really carried (a wired Slider changes them)
    }
    const landed = new Set();
    for (const [w, d] of edges) {
      board.pulse(w.id, d * 170, 200);
      const k = w.to.node + '@' + d; if (landed.has(k)) continue; landed.add(k);   // one light-up per module per hop, however many cables arrive
      setTimeout(() => board.flashNode(w.to.node, 160), d * 170 + 200);
    }
  }, delayMs);
});

// ---------- engine / transport ----------
let statusFull = null;
function closeStatusFull() { statusFull?.remove(); statusFull = null; }
function toggleStatusFull() {
  if (statusFull) { closeStatusFull(); return; }
  if (!/^(status )?(error|warn)/.test(statusEl.className)) return;
  const r = statusEl.getBoundingClientRect();
  statusFull = h('div', { class: 'status-full', role: 'alert', style: `left:${Math.max(8, Math.min(r.left, window.innerWidth - 448))}px;top:${r.bottom + 6}px` }, statusEl.title ? statusEl.title.replace('\n(click to read it in full)', '') : statusEl.textContent,
    h('button', { class: 'btn sm', type: 'button', onclick: () => { try { navigator.clipboard.writeText(statusEl.title.replace('\n(click to read it in full)', '') || statusEl.textContent); } catch { /* no clipboard */ } } }, 'Copy'));
  document.body.append(statusFull);
}
statusEl.addEventListener('click', toggleStatusFull);
statusEl.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); toggleStatusFull(); } });
document.addEventListener('pointerdown', (e) => { if (statusFull && !statusFull.contains(e.target) && e.target !== statusEl) closeStatusFull(); }, true);
let lastDenseOffer = '';
// Playing with nothing that can sound looks the same as playing music, so the status says why instead: [short words for the toolbar, the whole sentence]
function silentWhy() {
  const g = auditionGraph(store.graph, { solo: audition.solo, loop: loopSpec() });   // what the player is really given: solo and section loop included
  if ((g === store.graph ? current : compile(g)).played && !nothingToHear(g)) return null;
  const out = store.graph.nodes.find((n) => n.type === 'output');
  if (!out) return ['no Output', 'Nothing can be heard: add an Output module and wire a sound into it.'];
  if (!store.graph.wires.some((w) => w.to.node === out.id && w.to.port === 'in')) return ['not wired', 'Nothing can be heard: nothing is wired into Output.'];
  return ['silent', 'Nothing can be heard: what reaches Output is muted, empty or turned down to zero.'];
}
let engineStatus = { state: 'idle', message: '' };
function paintStatus() {
  const why = engineStatus.state === 'playing' && silentWhy();
  const s = why ? { state: 'warn', message: why[1] } : engineStatus;
  statusEl.textContent = { idle: 'ready', loading: s.message, ok: 'ok', ready: 'stopped', playing: 'playing', error: 'error: ' + s.message, warn: why ? why[0] : s.message }[s.state] || s.state;
  if (s.state === 'ok' || s.state === 'playing') lastDenseOffer = '';
  if (s.state === 'error' && isTooDense(s.message) && s.message !== lastDenseOffer) { lastDenseOffer = s.message; toast('This board is above Patchboard\'s density estimate (limit ' + MAX_EXPANDED.toLocaleString('en') + ' events per cycle in one chain).', getAI().key ? [{ label: 'Ask the AI to lighten it', fn: () => lightenWithAI([{ msg: s.message }]) }] : [], 12000); }   // said once per message; without an AI key the status line already says what to lower
  statusEl.className = 'status ' + s.state;
  const long = (s.state === 'error' || s.state === 'warn') && s.message;   // the toolbar cuts long messages short: hover shows all of it, a click opens it in a box
  statusEl.title = long ? s.message + '\n(click to read it in full)' : '';
  statusEl.tabIndex = long ? 0 : -1; statusEl.setAttribute('role', long ? 'button' : 'status');
  if (!long) closeStatusFull();
  else if (statusFull && statusFull.firstChild?.textContent !== s.message) { closeStatusFull(); toggleStatusFull(); }
  setPlayUI(engine.playing);
}
engine.onStatus((s) => {
  engineStatus = s;
  if (s.state !== 'playing') xray.playingChanged();   // paused updates can run again once the music stops
  paintStatus();
});
async function startPlayback() {
  evaluated = current; const code = heard(); evaluatedRun = code;   // what the app runs (a Source's hashed name), not the portable text shown in the panel
  try { await engine.start(code, { prepare: () => downloadPiece(code) }); } catch (e) { dl = null; toast('Could not start audio: ' + e.message, [], 8000); }
  setPlayUI(engine.playing);
}
playBtn.addEventListener('click', async () => {
  if (dl) { dl.cancelled = true; return; }   // clicking the progress bar cancels the download and the start
  if (engine.playing) { engine.stop(); panel.clearFlashes(); board.clearPulses(); setPlayUI(false); return; }
  await startPlayback();
});

// ---------- record the audio output ----------
// Press record to start the piece (if it is not playing) and write what comes out of the speakers to a WAV file; press it again to stop and save.
let recording = null, recTimer = 0, startedForRec = false;
const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
async function finishRecording() {
  const r = recording; if (!r) return;
  recording = null; clearInterval(recTimer);
  recBtn.classList.remove('on'); recText.textContent = 'rec'; recBtn.title = 'Record the sound to a WAV file. It starts the piece if it is not playing; press again to stop and save.';
  let out = null; try { out = await r.stop(); } catch { out = null; }
  if (startedForRec && engine.playing) { engine.stop(); panel.clearFlashes(); board.clearPulses(); setPlayUI(false); }
  startedForRec = false;
  const secs = out ? recordingSeconds(out.chunks, out.sampleRate) : 0;
  if (!out || secs < 0.2) return toast('Nothing was recorded.', [], 4000);
  download(recordingName(), wavBytes(out.chunks, out.sampleRate), 'audio/wav');
  toast(`Saved ${mmss(secs)} of sound as a WAV file (${Math.round(secs * out.sampleRate * 4 / 1e5) / 10} MB).`, [], 7000);
}
recBtn.addEventListener('click', async () => {
  if (recording) return finishRecording();
  if (dl) return;
  startedForRec = !engine.playing;
  if (startedForRec) await startPlayback();
  if (!engine.playing) { startedForRec = false; return; }
  try {
    recording = await engine.record(() => { toast('The recording reached its longest length (15 minutes) and was saved.', [], 6000); finishRecording(); });
  } catch (e) { recording = null; return toast('Could not record: ' + e.message, [], 8000); }
  recBtn.classList.add('on'); recBtn.title = 'Stop recording and save the WAV file';
  const t0 = performance.now(); recText.textContent = '0:00';
  recTimer = setInterval(() => { recText.textContent = mmss((performance.now() - t0) / 1000); }, 250);
});

// ---------- undo / redo ----------
function refreshUndo() { undoBtn.disabled = roomApi?.inRoom ? !roomApi.canUndo : !store.canUndo; redoBtn.disabled = roomApi?.inRoom ? !roomApi.canRedo : !store.canRedo; syncWatching(); }
// while only watching a room, the controls that change the board are disabled (the store would refuse them anyway)
function syncWatching() {
  const w = document.documentElement.classList.contains('room-watch');
  for (const b of [addBtn, newBtn, importBtn, aiBtn]) { if (b.dataset.title === undefined) b.dataset.title = b.title; b.disabled = w; b.title = w ? 'You are watching: ask for an edit link to change the board.' : b.dataset.title; }
  if (w) { undoBtn.disabled = true; redoBtn.disabled = true; }
  paletteEl.classList.toggle('locked', w); paletteEl.querySelector('.pal-search')?.toggleAttribute('disabled', w);
}
function doUndo() { if (roomApi?.inRoom) { if (roomApi.undo()) toast('Undone', [{ label: 'Redo', fn: doRedo }], 2500); return; } if (store.undo()) toast('Undone', [{ label: 'Redo', fn: doRedo }], 2500); }
function doRedo() { if (roomApi?.inRoom) { roomApi.redo(); return; } store.redo(); }

// ---------- copy / strudel.cc ----------
// Rhythm snapshot: the patch's rhythm over a few bars as a picture (lanes per sound, beat and bar lines at the current tempo, time in seconds)
async function openSnapshot() {
  if (!store.graph.nodes.some((n) => n.type === 'output')) return toast('Add an Output module first, so there is a rhythm to draw.', [], 3500);
  let cycles = 2, last = null;
  const canvas = h('canvas', { class: 'snap-canvas', id: 'snap-canvas', role: 'img', 'aria-label': 'Rhythm snapshot' });
  const msg = h('div', { class: 'menu-empty snap-msg', id: 'snap-msg' }, 'Drawing…');
  const bars = h('select', { id: 'snap-bars', title: 'How many bars to draw', onchange: () => { cycles = Number(bars.value); draw(); } }, [1, 2, 4, 8].map((n) => h('option', { value: n, selected: n === cycles }, n + (n === 1 ? ' bar' : ' bars'))));
  const draw = async () => {
    const out = store.graph.nodes.find((n) => n.type === 'output');
    if (!out) { msg.textContent = 'There is no Output module.'; return; }
    msg.textContent = 'Drawing…';
    try {
      const lay = layoutSnapshot(await queryPatch(current.run ?? current.code, cycles), { bpm: Number(out.params.bpm) || 120, beats: Number(out.params.beats) || 4, cycles });
      last = lay;
      if (!lay.hits) { canvas.width = 1; canvas.height = 1; msg.textContent = 'Nothing plays in these bars yet.'; return; }
      drawSnapshot(canvas, lay);
      msg.textContent = `${lay.hits} hits over ${lay.total.toFixed(2)} s at ${+lay.bpm.toFixed(2)} BPM. Teal lines are beats; the taller ones start each bar.`;
    } catch (e) { msg.textContent = 'Could not draw this: ' + e.message; }
  };
  const blob = () => new Promise((res) => canvas.toBlob(res, 'image/png'));
  const download = async () => {
    const b = await blob(); if (!b || !last) return;
    const a = h('a', { href: URL.createObjectURL(b), download: `rhythm-snapshot-${+last.bpm.toFixed(1)}bpm.png` }); document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };
  const copy = async () => {
    try { const b = await blob(); await navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]); toast('Snapshot copied. Paste it where you want it.', [], 2500); }
    catch { toast('Copy was blocked by the browser. Use Download instead.', [], 4000); }
  };
  showModal('Rhythm snapshot', h('div', {},
    h('div', { class: 'modal-btns snap-row' }, bars, h('button', { class: 'btn', id: 'snap-download', onclick: download }, icon('download', 16, 'lead'), 'Download PNG'), h('button', { class: 'btn ghost', id: 'snap-copy', onclick: copy }, icon('copy', 16, 'lead'), 'Copy image'), h('button', { class: 'btn ghost', onclick: closeModal }, 'Close')),
    h('div', { class: 'snap-wrap' }, canvas), msg));
  modalEl.firstChild.style.width = 'min(1100px, 100%)';
  draw();
}
async function copyCode() {
  try { await navigator.clipboard.writeText(panel.code); toast('Code copied', [], 1800); }
  catch { toast('Copy blocked by the browser — select the code and copy it by hand.', [], 4000); }
}
// Copies of one saved module written once, as a function (roadmap K, step M3). Offered only while the panel shows the board's own code: it is written from the board.
function shortForm() { return panel.diverged ? null : shortCode(current, store.graph); }
function paintShort() {
  const b = document.getElementById('copy-short'); if (!b) return;
  const s = shortForm();
  b.hidden = !s;
  if (s) b.title = 'Copy the code with ' + s.made.map((m) => `"${m.name}" written once as ${m.fn}()`).join(', ') + '. It runs in strudel.cc, and pasting it back here gives the modules again.';
}
async function copyShort() {
  const s = shortForm(); if (!s) return;
  try { await navigator.clipboard.writeText(s.code); toast('Copied: ' + s.made.map((m) => `"${m.name}" is ${m.fn}()`).join(', '), [], 3000); }
  catch { toast('Copy blocked by the browser.', [], 4000); }
}
function openInStrudel() { window.open('https://strudel.cc/#' + encodeURIComponent(b64(panel.code)), '_blank', 'noopener'); }

// ---------- popovers ----------
let openPop = null;
function showPop(anchor, content) {
  closePop();
  if (!anchor.getClientRects().length && moreBtn.getClientRects().length) anchor = moreBtn;   // on a phone the command's own button is behind More
  const r = anchor.getBoundingClientRect();
  const pop = h('div', { class: 'pop', style: `top:${r.bottom + 6}px;left:${r.left}px` }, content);
  popHost.append(pop);
  pop.style.left = Math.max(8, Math.min(r.left, window.innerWidth - pop.offsetWidth - 8)) + 'px';
  // keep it on screen: if it runs off the bottom, open it above the anchor (or slide it up), and scroll inside it if it is still too tall
  const pr = pop.getBoundingClientRect(), room = window.innerHeight - 16;
  if (pr.height > room) { pop.style.top = '8px'; pop.style.maxHeight = room + 'px'; pop.style.overflowY = 'auto'; }
  else if (pr.bottom > window.innerHeight - 8) { const above = r.top - pr.height - 6; pop.style.top = Math.max(8, above >= 8 ? above : window.innerHeight - pr.height - 8) + 'px'; }
  openPop = { pop, anchor };
}
function closePop() { openPop?.pop.remove(); openPop = null; }
// Escape inside a popover closes it, even from a text box that keeps its keys to itself (hence the capture phase), and focus goes back to what opened it
popHost.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !openPop) return;
  e.preventDefault(); e.stopPropagation();
  const back = openPop.anchor;
  closePop(); back.focus?.({ preventScroll: true });
}, true);
document.addEventListener('pointerdown', (e) => { if (openPop && !openPop.pop.contains(e.target) && !openPop.anchor.contains(e.target)) closePop(); });

// the address names the lesson that is open (#lesson=<id>), so it can be copied from the address bar; a board of the person's own, a file or an import clears it. It never replaces another kind of link (a room or a share).
function lessonAddress(id) {
  try {
    if (id) localStorage.setItem('pb.lesson', id); else localStorage.removeItem('pb.lesson');
    if (location.hash && !location.hash.startsWith('#lesson=')) return;
    history.replaceState(null, '', location.pathname + location.search + (id ? '#lesson=' + id : ''));
  } catch { /* private mode or a sandbox: the address stays as it is */ }
}
function setBanner(lesson) {
  store.setTag(lesson?.id);
  if (!lesson) { learnEl.hidden = true; lessonAddress(null); return; }
  lessonAddress(lesson.id);
  learnEl.hidden = false;
  learnEl.replaceChildren(...[h('b', {}, lesson.title), h('div', { class: 'goal' }, lesson.goal), h('div', {}, h('span', { class: 'learned' }, 'What you just learned: '), lesson.learned),
    lesson.try ? h('div', { class: 'trythis' }, h('span', { class: 'learned' }, 'Try this: '), lesson.try + ' ', h('button', { class: 'btn sm', id: 'lesson-show', title: 'Makes the change on the board for you (Undo takes it back)', onclick: () => showMe(lesson) }, 'Show me')) : null,
    lesson.module ? h('div', { class: 'credit' }, 'Adapted from module ' + lesson.module + ' of ', h('a', { href: 'https://github.com/vakofmaya/BreathOfStrudle', target: '_blank', rel: 'noopener noreferrer' }, 'Breath of Strudel'), ' by vakofmaya, ', h('a', { href: 'https://creativecommons.org/licenses/by/4.0/', target: '_blank', rel: 'noopener noreferrer' }, 'CC BY 4.0'), '.') : null,
    h('div', { class: 'rebuild' },
      h('button', { class: 'btn ghost sm', id: 'lesson-link', title: 'Copies a link that opens this lesson for anyone', onclick: async () => {
        try { await navigator.clipboard.writeText(location.origin + location.pathname + lessonHash(lesson)); toast('Link to this lesson copied.', [], 4000); }
        catch { toast('Could not copy to the clipboard.', [], 5000); }
      } }, 'Copy link to this lesson'))].filter(Boolean));   // replaceChildren would print a missing part as the word "null"
}
// "Show me": make the lesson's suggested change. It is tried on a copy first, so a board that no longer has the module is left alone.
function showMe(lesson) {
  if (!lesson.show(clone(store.graph))) return toast('That needs the lesson\'s own board. Open the lesson again from Learn.', [], 5000);
  const after = clone(store.graph); lesson.show(after);
  const changes = changesBetween(store.graph, after), apply = () => {
    const before = clone(store.graph);
    store.update((g) => { lesson.show(g); }, { label: 'show me' });
    return changesBetween(before, store.graph);
  };
  if (!changes.length) return toast('The board already has that change. Undo, or open the lesson again from Learn.', [], 5000);
  if (isNarrow()) setCodeShown(false);   // the code sheet would cover the board
  const loaded = lessonsLoaded;
  playShowMe({ board, panel, changes, apply, animate: getPrefs().animations !== false && !matchMedia('(prefers-reduced-motion: reduce)').matches, still: () => loaded === lessonsLoaded });
}
let lessonsLoaded = 0;
function loadLesson(l) {
  lessonsLoaded++; stopShowing();
  store.replace(l.graph(), 'lesson ' + l.id);
  if (isNarrow()) { closePop(); toast(l.title, [{ label: 'Read the notes', fn: () => setCodeShown(true) }], 7000); }   // on a phone the lesson text is in the code sheet
  setBanner(l);
  closePop();
  requestAnimationFrame(() => board.tidy({ merge: true }));
}
const BUILD = typeof __BUILD__ !== 'undefined' ? __BUILD__ : { number: 'dev', commit: 'local', dirty: false, date: '', release: '', pending: 0 };
const RELEASE_LABEL = BUILD.release ? BUILD.release + (BUILD.pending ? '+' : '') : '';   // "r3" is a cut release; "r3+" has changes that are not in a release yet
const BUILD_LABEL = `${RELEASE_LABEL ? RELEASE_LABEL + ' · ' : ''}${BUILD.number} · ${BUILD.commit}${BUILD.dirty ? '+' : ''}${BUILD.date ? ' · ' + BUILD.date : ''}`;
// What's new: the notes from docs/RELEASES.md, newest first. Unreleased is shown only on a build that has pending notes (the owner's own, before a release is cut).
function openWhatsNew() {
  const { releases } = parseReleases(RELEASES_TEXT);
  const shown = releases.filter((r) => r.items.length && (r.id !== 'Unreleased' || BUILD.pending || BUILD.number === 'dev'));
  closePop();
  showModal("What's new", h('div', { class: 'whatsnew' },
    ...shown.flatMap((r) => [
      h('h4', {}, r.id === 'Unreleased' ? 'Not released yet' : `${r.id} · ${r.date}`),
      r.intro ? h('p', { class: 'imp-hint' }, r.intro) : null,
      h('ul', {}, r.items.map((i) => h('li', {}, h('b', { class: 'wn-' + i.kind.toLowerCase() }, i.kind + ': '), i.text))),
    ]),
    h('div', { class: 'modal-btns' },
      h('button', { class: 'btn ghost', id: 'whatsnew-copy', title: 'Copies a link that opens these notes', onclick: async () => { try { await navigator.clipboard.writeText(location.origin + location.pathname + '#whatsnew'); toast('Link copied', [], 1800); } catch { toast('Could not copy to the clipboard.', [], 4000); } } }, 'Copy link'),
      h('button', { class: 'btn', onclick: closeModal }, 'Close'))));
}
function openSettings() {
  const seg = (key, label, options) => h('div', { class: 'set-row' }, h('span', { class: 'set-l' }, label),
    h('div', { class: 'seg' }, options.map(([v, t]) => h('button', { class: 'seg-btn' + (getPrefs()[key] === v ? ' on' : ''), onclick: (e) => { setPref(key, v); e.target.parentNode.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('on', b === e.target)); } }, t))));
  showPop(settingsBtn, h('div', { class: 'menu wide' }, h('div', { class: 'menu-h' }, 'Display'),
    seg('colourful', 'Module colours', [[false, 'calm'], [true, 'colourful']]),
    seg('cables', 'Cable style', [['curved', 'curved'], ['step', 'stepped']]),
    seg('labels', 'Cable labels', [['hover', 'on hover'], ['always', 'always']]),
    seg('minimap', 'Board minimap', [[true, 'show'], [false, 'hide']]),
    seg('descriptions', 'Module descriptions', [['folded', 'fold away'], ['shown', 'always show']]),
    seg('jackHelp', 'Socket help (?)', [[true, 'show'], [false, 'hide']]),
    seg('outScope', 'Output waveform', [[true, 'show'], [false, 'hide']]),
    seg('animations', 'Animations', [[true, 'on'], [false, 'off']]),
    seg('easeWhenBusy', 'Ease animations when busy', [[true, 'on'], [false, 'off']]),
    seg('lightWhenBusy', 'Lighten the sound when busy', [[true, 'on'], [false, 'off']]),
    seg('codeEdit', 'Code panel', [['free', 'type anywhere'], ['numbers', 'numbers only']]),
    h('div', { class: 'menu-empty' }, 'Off stops the flashing steps, cable pulses, playheads and the live drawing in Piano Roll and Scope, which saves memory and processor time on a big patch. Ease when busy slows the drawing by itself, one step at a time, when notes arrive late or the page stalls, and speeds it up again after a calm minute and a half. The sound is not affected.'),
    h('div', { class: 'menu-h' }, 'Sound'),
    seg('safeOutput', 'Safe output', [[true, 'on'], [false, 'off']]),
    h('div', { class: 'menu-empty' }, 'Safe output softly rounds off peaks above about 0.8 so a loud patch does not crackle. It is part of this app, not of the code, so it is not in the code panel and is not there on strudel.cc: on, the board sounds a little different from the same code elsewhere only when a patch is very loud.'),
    h('div', { class: 'menu-empty' }, 'These only change how the board looks. The patch and the code are untouched.'),
    h('div', { class: 'menu-empty build', title: 'Quote this when reporting a problem. r3 is a release; r3+ means changes that are not in a release yet.' }, 'Build ' + BUILD_LABEL),
    h('button', { class: 'btn sm', id: 'whats-new', onclick: openWhatsNew }, "What's new"),
    h('div', { class: 'menu-h' }, 'Audio health'),
    h('pre', { class: 'menu-empty health', id: 'health-text', title: 'Notes can be skipped when the page stalls. If notes go missing, copy this and send it with the problem.' }, healthText()),
    h('button', { class: 'btn sm', id: 'health-copy', onclick: async () => { const t = 'Build ' + BUILD_LABEL + '\n' + healthText(); try { await navigator.clipboard.writeText(t); toast('Audio health copied', [], 1800); } catch { toast('Could not copy', [], 2500); } } }, 'Copy'),
    h('button', { class: 'btn sm', id: 'send-feedback', title: 'Opens a GitHub issue in a new tab with the details above filled in. You read and edit it before you send.', onclick: openFeedback }, 'Send feedback'),
    h('div', { class: 'menu-empty about' }, 'An unofficial visual editor for ', h('a', { href: 'https://strudel.cc', target: '_blank', rel: 'noopener' }, 'Strudel'), ', not made or endorsed by the Strudel team. Built on Strudel (AGPL-3.0).', ' Icons by ', h('a', { href: '/licenses.txt', target: '_blank', rel: 'noopener' }, 'Lucide and others'), '.', SOURCE_URL ? [' ', h('a', { href: SOURCE_URL, target: '_blank', rel: 'noopener' }, 'Source code')] : null)));
}
settingsBtn.addEventListener('click', openSettings);
const applyPrefs = () => { wakeAnims(); syncOutScope(); app.classList.toggle('colourful', !!getPrefs().colourful); app.classList.toggle('desc-shown', getPrefs().descriptions === 'shown'); app.classList.toggle('no-anim', getPrefs().animations === false); app.classList.toggle('jack-help', getPrefs().jackHelp !== false); board.clearPulses?.(); views?.dirty?.(); setTimeout(() => board.drawCables(), 0); };
onPrefs(applyPrefs);
applyPrefs();

function openAddMenu({ focus = false } = {}) {   // focus: asked for with the keyboard (Cmd+K), so the cursor goes into the box at any window width
  const search = h('input', { class: 'txt add-search', type: 'search', placeholder: 'add a module: filter, chords, drums…', spellcheck: 'false', autocomplete: 'off' });
  const list = h('div', { class: 'add-list' });
  const catName = { ...Object.fromEntries(CATEGORIES), my: 'My modules' };
  const mine = () => hooks.myModules().map((r) => ['my:' + r.id, { title: r.name, cat: 'my', blurb: `${r.count} modules you saved` }]);
  let hi = 0, shown = [];
  const render = () => {
    const q = search.value.trim().toLowerCase();
    // nothing typed: My modules, then the ones most boards start with, and the two that need code last
    const place = (t, d) => (d.cat === 'my' ? 0 : STARTERS.includes(t) ? 1 + STARTERS.indexOf(t) / 100 : CODE_TYPES.includes(t) ? 3 : 2);
    shown = [...mine(), ...Object.entries(MODULES)].filter(([t, d]) => !(d.single && store.graph.nodes.some((n) => n.type === t)) && !d.hidden && moduleRank(t, d, q) !== null)
      .sort(([s, a], [t, b]) => (q ? moduleRank(s, a, q) - moduleRank(t, b, q) : place(s, a) - place(t, b)));
    hi = Math.min(hi, Math.max(shown.length - 1, 0));
    list.replaceChildren(...(shown.length ? shown.map(([t, d], i) => h('div', { class: 'add-item' + (i === hi ? ' cur' : ''), onpointerdown: (e) => { if (e.pointerType === 'mouse') { e.preventDefault(); pick(t); } }, onclick: () => pick(t) },
      h('span', { class: 'add-t' }, d.title), h('span', { class: 'add-c' }, catName[d.cat] || ''), h('span', { class: 'add-b' }, (d.aka ? d.aka + ' · ' : '') + d.blurb.split('. ')[0].slice(0, 90)),
      t.startsWith('my:') ? h('button', { type: 'button', class: 'pal-my-del', title: 'Remove from My modules (copies on boards stay)', 'aria-label': `Remove ${d.title} from My modules`, onpointerdown: (e) => e.stopPropagation(), onclick: (e) => { e.stopPropagation(); hooks.removeModule(t.slice(3)); render(); } }, icon('close', 12)) : null)) : [h('div', { class: 'menu-empty' }, 'No module matches.')]));
    list.querySelector('.cur')?.scrollIntoView({ block: 'nearest' });
  };
  const pick = (t) => { closePop(); if (t.startsWith('my:')) hooks.addModule(t.slice(3)); else hooks.addNode(t); };
  search.addEventListener('input', () => { hi = 0; render(); });
  search.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') closePop();
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); hi = (hi + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % Math.max(shown.length, 1); render(); }
    else if (e.key === 'Enter' && shown[hi]) pick(shown[hi][0]);
  });
  showPop(addBtn, h('div', { class: 'menu add-menu' }, search, list));
  render();
  // a touch screen keeps the box unfocused (the on-screen keyboard would cover the list: tap the box to type); a keyboard, or a narrow window on a computer, focuses it
  if (focus || (!isNarrow() && !matchMedia('(pointer: coarse)').matches)) search.focus();
}
addBtn.addEventListener('click', (e) => openAddMenu({ focus: e.pointerType === 'mouse' || e.detail === 0 }));   // a mouse or the keyboard puts the cursor in the box at any width; a finger does not (the keyboard would cover the list)

learnBtn.addEventListener('click', () => {
  showPop(learnBtn, h('div', { class: 'menu' }, h('div', { class: 'menu-h' }, 'Learning path'),
    h('button', { class: 'menu-item', onclick: () => { closePop(); showIntro(); } }, icon('info', 16), 'About this site'),
    h('button', { class: 'menu-item', id: 'open-library', onclick: () => { closePop(); openLibrary(); } }, icon('library', 16, 'lead'), 'Library of boards…'),
    LESSONS.flatMap((l, i) => [
      ...(l.section && l.section !== LESSONS[i - 1]?.section ? [h('div', { class: 'menu-h' }, l.section)] : []),
      h('button', { class: 'menu-item', dataset: { lesson: l.id }, onclick: () => loadLesson(l) }, l.title),
    ])));
});

// saves
function fmtTime(t) { return new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); }
// A Hydra module in a saved or imported patch is not run here: tell the person, and keep its code reachable
function noteDropped(g) {
  if (g && g.removedFx && g.removedFx.length) toast(`This patch used ${g.removedFx.map((t) => ({ chorus: 'Chorus', ring: 'Ring mod', leslie: 'Leslie' }[t] || t)).join(', ')}, which Patchboard no longer has because the browser player cannot play it. It was taken out and the cables joined up.`, [], 9000);
  const d = g && g.dropped;
  if (!d || !d.length) return;
  const code = d.map((x) => x.code).filter(Boolean).join('\n\n');
  toast('This patch had a Hydra visuals module. Hydra does not run in Patchboard, so the module was left off the board. Your Hydra code is not lost.',
    code ? [{ label: 'Copy the Hydra code', fn: async () => { try { await navigator.clipboard.writeText(code); toast('Hydra code copied. Paste it into strudel.cc to run it.', [], 5000); } catch { toast('Could not copy the code.', [], 4000); } } }] : [], 16000);
}
function loadGraph(graph, label) {
  noteDropped(graph);
  try { store.replace(graph, label); setBanner(null); closePop(); requestAnimationFrame(() => board.fit()); toast(`Loaded ${label}`, [undoAction], 4000); }
  catch (e) { toast('Could not load: ' + e.message); }
}
savesBtn.addEventListener('click', () => {
  const name = h('input', { class: 'txt', id: 'save-name', placeholder: 'name this patch', spellcheck: 'false' });
  name.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') save.click(); });
  const list = h('div', { class: 'menu-list' });
  const save = h('button', { class: 'btn sm', id: 'save-go', onclick: () => {
    const n = name.value.trim();
    if (!n) return name.focus();
    storage.putSave(n, clone(store.graph));
    toast(`Saved “${n}”`, [], 2500); render(); name.value = '';
  } }, icon('save', 14, 'lead'), 'Save');
  const render = () => {
    list.replaceChildren();
    const saves = storage.saves();
    const names = Object.keys(saves).sort((a, b) => saves[b].t - saves[a].t);
    list.append(h('div', { class: 'menu-h' }, 'Saved patches'));
    if (!names.length) list.append(h('div', { class: 'menu-empty' }, 'Nothing saved yet.'));
    for (const n of names) list.append(h('div', { class: 'menu-row' },
      h('span', { class: 'grow' }, n, h('small', {}, ' ' + fmtTime(saves[n].t))),
      h('button', { class: 'btn sm', onclick: () => loadGraph(saves[n].graph, n) }, icon('open', 14, 'lead'), 'Load'),
      h('button', { class: 'btn sm', title: 'Delete', onclick: () => {
        const old = storage.deleteSave(n); render();
        toast(`Deleted “${n}”`, [{ label: 'Undo', fn: () => { storage.restoreSave(n, old); } }]);
      } }, icon('trash', 14))));
    const prev = storage.previous();
    if (prev) list.append(h('div', { class: 'menu-h' }, 'Previous session'), h('div', { class: 'menu-row' }, h('span', { class: 'grow' }, 'Where you left off last time'), h('button', { class: 'btn sm', id: 'restore-prev', onclick: () => loadGraph(prev, 'previous session') }, 'Restore')));
    const hist = storage.history();
    list.append(h('div', { class: 'menu-h' }, 'Snapshots (autosaved history)'));
    if (!hist.length) list.append(h('div', { class: 'menu-empty' }, 'Snapshots appear as you edit.'));
    hist.slice(0, 8).forEach((s) => list.append(h('div', { class: 'menu-row' }, h('span', { class: 'grow' }, fmtTime(s.t), h('small', {}, ` ${s.graph.nodes.length} modules`)), h('button', { class: 'btn sm', onclick: () => loadGraph(s.graph, 'snapshot ' + fmtTime(s.t)) }, 'Restore'))));
  };
  render();
  showPop(savesBtn, h('div', { class: 'menu wide' }, h('div', { class: 'menu-row' }, name, save), list));
  name.focus();
});

// ---------- export / import ----------
function download(filename, text, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h('a', { href: url, download: filename });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
exportBtn.addEventListener('click', () => {
  showPop(exportBtn, h('div', { class: 'menu' },
    h('button', { class: 'menu-item', id: 'export-json', onclick: () => { download('patch.patchboard.json', JSON.stringify(store.graph, null, 2), 'application/json'); closePop(); } }, icon('filejson', 16), 'Patch file (.json) — exact graph'),
    h('button', { class: 'menu-item', id: 'export-strudel', onclick: () => { download('patch.strudel', strudelFile(store.graph)); closePop(); } }, icon('filecode', 16), 'Strudel code (.strudel) — with the patch embedded'),
    h('button', { class: 'menu-item', id: 'export-link', title: 'Copies a link that holds this board. Whoever opens it is shown what it is and chooses whether to open it as a copy. Nothing is uploaded: the board is inside the link.', onclick: async () => {
      closePop();
      const r = await makeShareFragment(store.graph);
      if (r.error) return toast(r.error, [], 9000);
      const url = location.origin + location.pathname + r.fragment;
      try { await navigator.clipboard.writeText(url); toast('Link copied. The board is inside the link, nothing is uploaded; sample packs and audio files are not included, and a Sample Source asks for permission again.', [], 6000); }
      catch { toast('Could not copy to the clipboard.', [], 5000); }
    } }, icon('link', 16), 'Copy a share link — the board is inside the link'),
    h('button', { class: 'menu-item', id: 'export-short', title: 'Makes a short link, like strudel-patchboard.pages.dev/s/aB3dE9xZ. Unlike the long link, this UPLOADS the board to this site\'s server, so it asks first.', onclick: () => { closePop(); shortLinkDialog(); } }, icon('link', 16), 'Make a short link — uploads the board'),
    h('button', { class: 'menu-item', id: 'export-ai', title: 'Copies a short account of how Patchboard works, the list of modules, and this board as Strudel code, ready to paste into an AI chat', onclick: async () => {
      closePop();
      try { await navigator.clipboard.writeText(chatPack(compile(store.graph).code)); toast('Copied. Paste it into an AI chat and ask your question.', [], 5000); }
      catch { toast('Could not copy to the clipboard.', [], 5000); }
    } }, icon('chat', 16), 'Copy for an AI chat — how Patchboard works + this board')));
});
// ---------- import: paste code or choose a file ----------
// what an import left out goes under the code as comments; undoing that import takes them away again
let importNote = null;
function loadImported(graph, label, skipped) {
  loadGraph(graph, label);
  const note = skippedAsComments(skipped);
  importNote = null;
  if (note) {
    const text = current.code.replace(/\n*$/, '\n\n') + note;
    panel.patch(text); panel.sync(current, showNotes); textBase = current.code; importNote = { code: current.code, note };
    setSync({ state: 'ok' }); saveText();
  }
  requestAnimationFrame(() => board.tidy({ merge: true }));
}
function reportDialog(r, label, back) {
  const rep = r.report;
  const total = rep.done.length + new Set(rep.skipped.map((s) => s.line)).size;
  const list = rep.skipped.length
    ? h('div', { class: 'imp-list' }, rep.skipped.slice(0, 40).map((s) => h('div', { class: 'imp-row' }, h('span', { class: 'imp-line' }, s.line ? 'line ' + s.line : ''), h('code', {}, s.text), h('span', { class: 'imp-why' }, s.reason))))
    : null;
  const notes = rep.notes.length ? h('div', { class: 'imp-notes' }, rep.notes.map((n) => h('div', {}, '• ' + n))) : null;
  // a sample pack the code asks for (samples('github:user/repo')) downloads only when this box is ticked; the answer is remembered for that pack in this browser
  const packs = rep.packs || [];
  const packBox = packs.length ? h('input', { type: 'checkbox', id: 'import-packs', checked: true }) : null;
  const packRow = packs.length ? h('label', { class: 'field rec-field imp-packs' }, packBox, h('span', {}, `Download the sounds this code uses from ${packs.join(', ')} (sample packs on GitHub, fetched by your browser). Without them those sounds are silent. The play button turns into a progress bar until they are here.`)) : null;
  const go = h('button', { class: 'btn', id: 'import-go', onclick: async () => {
    const want = packBox?.checked;
    closeModal(); loadImported(r.graph, label, rep.skipped);
    if (!want) return;
    approvePacks(packs); engine.warm();
    try { await engine.addPacks(packs); await downloadPiece(compile(store.graph).run); }
    catch (e) { dl = null; setPlayUI(engine.playing); toast('Could not load the sound pack: ' + (e && e.message ? e.message : e) + '. Is the name right, and are you online?', [], 9000); }
  } }, rep.skipped.length ? 'Import what I can' : 'Import');
  const copySkipped = rep.skipped.length ? h('button', { class: 'btn ghost', id: 'import-copy-skipped', title: 'Copy the code that was left out, so nothing is lost', onclick: async () => { try { await navigator.clipboard.writeText([...new Set(rep.skipped.map((s) => s.full || s.text))].join('\n\n')); toast('Skipped code copied', [], 2500); } catch { toast('Could not copy the code.', [], 4000); } } }, 'Copy the skipped code') : null;
  const note = aiNote; aiNote = null;
  const still = (note?.left || []).filter((x) => !/cannot read this/.test(x));
  const aiBox = note && (note.plan || note.limits || still.length) ? h('div', { class: 'ai-note' },
    note.plan ? h('div', {}, h('b', {}, 'The AI\'s plan: '), note.plan) : null,
    note.limits ? h('div', {}, h('b', {}, 'What it could not do: '), note.limits) : null,
    still.length ? h('div', { class: 'ai-left' }, h('b', {}, 'Still not right after a rewrite: '), still.join(' ')) : null) : null;
  const body = h('div', {},
    aiBox,
    h('p', { class: 'imp-sum' }, r.empty ? 'Nothing in this code could be turned into modules.' : `Built ${r.graph.nodes.filter((n) => n.type !== 'output').length} modules (plus the Output, ${r.graph.nodes.length} on the board) from ${rep.done.length} pattern${rep.done.length === 1 ? '' : 's'}.`, rep.skipped.length ? ` ${rep.skipped.length} part${rep.skipped.length === 1 ? '' : 's'} could not be shown as modules:` : ' Everything was converted.'),
    list, notes, packRow,
    h('p', { class: 'imp-hint' }, 'Skipped parts are not guessed: they do not play, and are kept under the code as comments. Importing replaces the board (Undo brings it back).'),
    h('div', { class: 'modal-btns' }, r.empty ? null : go, copySkipped, h('button', { class: 'btn ghost', onclick: back }, 'Back')));
  void total;
  showModal('What the import found', body);
}
let modalEl = null;
// the long description of a module (its "more" sections) in a panel on the right, over the code column, so the module itself stays short
let helpEl = null;
function closeHelp() { helpEl?.remove(); helpEl = null; }
function showHelp(type) {
  const def = MODULES[type];
  if (!def?.more) return;
  closeHelp();
  helpEl = h('aside', { class: 'help-drawer', role: 'dialog', 'aria-label': def.title + ' in depth' },
    h('div', { class: 'help-head' }, h('b', {}, def.title + ' in depth'), h('button', { class: 'btn sm', type: 'button', onclick: closeHelp }, 'Close')),
    h('div', { class: 'help-body' }, ...def.more.map(([hd, tx]) => h('section', {}, h('h4', {}, hd), h('p', {}, tx)))));
  document.body.append(helpEl);
  helpEl.querySelector('.help-body').focus?.();
}
const modalCloseHooks = [];   // things a window cleans up when it closes (a recording window stops listening to the keyboard)
let modalReturn = null;   // the control that had focus when a window opened: focus goes back there when it closes
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
function closeModal() { dropModal(false); }
function dropModal(keepReturn) {
  const had = !!modalEl; modalEl?.remove(); modalEl = null; while (modalCloseHooks.length) { try { modalCloseHooks.pop()(); } catch { /* ignore */ } }
  if (had && !keepReturn) { const r = modalReturn; modalReturn = null; if (r && r.isConnected) { try { r.focus({ preventScroll: true }); } catch { /* ignore */ } } }
}
function showModal(title, body) {
  const opener = modalEl ? modalReturn : document.activeElement;   // a window that replaces another keeps the first one's way back
  dropModal(true); modalReturn = opener && opener !== document.body ? opener : null;
  const heading = h('h3', { id: 'modal-title' }, title);
  const dlg = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'modal-title', tabindex: '-1' }, heading, body);
  modalEl = h('div', { class: 'modal-back', onpointerdown: (e) => { if (e.target === modalEl) closeModal(); } }, dlg);
  modalEl.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeModal(); } }, true);   // from a field too: the fields keep other keys to themselves
  modalEl.addEventListener('keydown', (e) => {   // Tab stays inside the window while it is open
    if (e.key !== 'Tab') return;
    const f = [...dlg.querySelectorAll(FOCUSABLE)].filter((x) => x.offsetParent !== null || x === document.activeElement);
    if (!f.length) { e.preventDefault(); dlg.focus(); return; }
    const first = f[0], last = f[f.length - 1], a = document.activeElement;
    if (e.shiftKey && (a === first || a === dlg)) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
  });
  document.body.append(modalEl);
  const first = dlg.querySelector('input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled])') || dlg.querySelector('button:not([disabled])');
  (first || dlg).focus({ preventScroll: true });   // a screen reader reads the window's name and the first control; a keyboard starts inside it
}
function importText(text, label, back) {
  const t = text.trim();
  if (!t) return toast('Paste some Strudel code first.', [], 3000);
  try {
    if (t.startsWith('{')) { loadGraph(parseImport(t).graph, label); return closeModal(); }
    const m = parseImport(t);
    if (m.graph && !m.error) { closeModal(); return loadGraph(m.graph, label); }
    // exported by this app but edited, or code from anywhere else: read the code itself
    const code = t.replace(/\/\*\s*patchboard-patch v1[\s\S]*?\*\/\s*$/, '').replace(/^\/\/ (?:Strudel )?Patchboard export.*\n/, '');
    const r = importStrudel(code, { sounds: (name, bank) => soundsFor(bank || '').includes(name) });
    if (r.error) return toast(r.error, [], 9000);
    reportDialog(r, label, back);
  } catch (e) { toast('Could not read that: ' + e.message, [], 8000); }
}
// Read the code this board writes and build the board again from it. Pasting code into the code panel only applies what changed, so a board made by an
// older import keeps its old shape; this makes the board the way an import would make it now (shared synths, Note Patterns, and so on).
function rebuildFromCode() {
  const before = store.graph.nodes.length;
  if (!before) return toast('The board is empty, so there is nothing to rebuild.', [], 3000);
  const r = importStrudel(compile(store.graph).code, { sounds: (name, bank) => soundsFor(bank || '').includes(name) });
  if (r.error) return toast('Could not rebuild: ' + r.error, [], 8000);
  const after = r.graph.nodes.length, lost = r.report.skipped.length;
  const body = h('div', {},
    h('p', { class: 'imp-hint' }, `The board is read back from its own code and built again: ${before} modules become ${after}. It plays the same, but module positions, colours, collapsed and muted states, and settings the code does not carry are reset.`),
    lost ? h('p', { class: 'imp-hint' }, `${lost} part${lost === 1 ? '' : 's'} of the code could not be turned into modules and would be left out.`) : h('p', { class: 'imp-hint' }, 'Everything in the code can be turned into modules.'),
    h('div', { class: 'modal-btns' },
      h('button', { class: 'btn', id: 'rebuild-go', onclick: () => { closeModal(); loadGraph(r.graph, `rebuilt board (${before} → ${after} modules)`); } }, 'Rebuild'),
      h('button', { class: 'btn ghost', onclick: closeModal }, 'Cancel')));
  showModal('Rebuild this board from its code?', body);
}
// Record from a MIDI keyboard (or the computer keyboard). A new recording becomes a Take module (plugged into an Instrument); with replaceId it replaces that Take's notes,
// and the one it replaces is kept under Earlier takes.
function openRecord(replaceId = null) {
  const out = store.graph.nodes.find((n) => n.type === 'output'), target = replaceId ? nodeById(store.graph, replaceId) : null;
  openRecorder({
    h, showModal, closeModal, onClose: (fn) => modalCloseHooks.push(fn),
    addLabel: target ? 'Use this take' : 'Add to the board',
    getTempo: () => ({ bpm: Number(out?.params.bpm) || 120, beatsPerBar: Number(out?.params.beats) || 4 }),
    onAdd(take, grid) {
      if (target) return hooks.setTake(replaceId, take, grid);
      const names = new Set(store.graph.nodes.filter((n) => n.type === 'take').map((n) => n.params.name));
      let k = 1; while (names.has('Take ' + k)) k++;
      const t = makeNode('take', 0, 0, cleanParams('take', { name: 'Take ' + k, grid, bpm: take.bpm, beats: take.beatsPerBar, events: take.events, versions: [] }));
      const sy = makeNode('synth', 0, 0, { wave: 'triangle' }), o = makeNode('output', 0, 0);
      const g = { v: 1, nodes: [t, sy, o], wires: [{ id: uid('w'), from: { node: t.id, port: 'out' }, to: { node: sy.id, port: 'in' } }, { id: uid('w'), from: { node: sy.id, port: 'out' }, to: { node: o.id, port: 'in' } }] };
      let added = [];
      store.update((cur) => { added = mergeGraph(cur, g); }, { label: 'add a recorded take' });
      requestAnimationFrame(() => added[0] && board.reveal?.(added[0]));
      toast(`Added "Take ${k}": ${take.events.length} note${take.events.length === 1 ? '' : 's'}. Press Re-record on it to play it again.`, [undoAction], 7000);
    },
  });
}
// Grab: copy a stretch of what a module plays into a module of its own (src/grab.js, src/grabui.js).
function openGrabFor(id, bake = false) {
  openGrab({
    h, showModal, closeModal, onClose: (fn) => modalCloseHooks.push(fn), getGraph: () => store.graph, nodeId: id, bake,
    isPlaying: () => engine.playing, nowCycle: () => engine.nowCycle?.() ?? 0, sliders: () => ({ ...sliderValues }),
    onAddTake(take, grid, from, opts = {}) {
      if (opts.bake) return bakeInto(id, take, grid);
      const names = new Set(store.graph.nodes.filter((n) => n.type === 'take').map((n) => n.params.name));
      let k = 1; while (names.has('Grab ' + k)) k++;
      const t = makeNode('take', 0, 0, cleanParams('take', { name: 'Grab ' + k, grid, bpm: take.bpm, beats: take.beatsPerBar, events: take.events, len: take.length, versions: [] }));
      const sy = makeNode('synth', 0, 0, { wave: 'triangle' }), o = makeNode('output', 0, 0);
      const g = { v: 1, nodes: [t, sy, o], wires: [{ id: uid('w'), from: { node: t.id, port: 'out' }, to: { node: sy.id, port: 'in' } }, { id: uid('w'), from: { node: sy.id, port: 'out' }, to: { node: o.id, port: 'in' } }] };
      let added = []; store.update((cur) => { added = mergeGraph(cur, g); }, { label: 'grab a take' });
      requestAnimationFrame(() => added[0] && board.reveal?.(added[0]));
      toast(`Added "Grab ${k}": ${take.events.length} note${take.events.length === 1 ? '' : 's'} ${from}. It is a normal Take: edit it, or plug it elsewhere.`, [undoAction], 7000);
    },
    onAddHits(code, from) {
      const c = makeNode('codesource', 0, 0, cleanParams('codesource', { code })), o = makeNode('output', 0, 0);
      const g = { v: 1, nodes: [c, o], wires: [{ id: uid('w'), from: { node: c.id, port: 'out' }, to: { node: o.id, port: 'in' } }] };
      let added = []; store.update((cur) => { added = mergeGraph(cur, g); }, { label: 'grab a hit pattern' });
      requestAnimationFrame(() => added[0] && board.reveal?.(added[0]));
      toast(`Added a Strudel Code (pattern) module ${from}: the hits, as code you can edit.`, [undoAction], 7000);
    },
  });
}
// Bake: the module `id` is frozen into a Take of what it plays over the chosen cycles; whatever it fed is plugged into the Take instead. The module stays, unconnected.
function bakeInto(id, take, grid) {
  const src = nodeById(store.graph, id); if (!src) return;
  const names = new Set(store.graph.nodes.filter((n) => n.type === 'take').map((n) => n.params.name));
  let k = 1; while (names.has('Baked ' + k)) k++;
  const t = makeNode('take', src.x + 40, src.y + 170, cleanParams('take', { name: 'Baked ' + k, grid, bpm: take.bpm, beats: take.beatsPerBar, events: take.events, len: take.length, versions: [] }));
  let moved = 0;
  store.update((g) => { g.nodes.push(t); for (const w of g.wires) if (w.from.node === id) { w.from.node = t.id; moved++; } }, { label: 'bake into a take' });
  requestAnimationFrame(() => board.reveal?.(t.id));
  toast(`Baked into "Baked ${k}": ${take.events.length} note${take.events.length === 1 ? '' : 's'}. ${moved ? `${moved} cable${moved === 1 ? '' : 's'} now come${moved === 1 ? 's' : ''} from the Take.` : 'Nothing was plugged into the original, so the Take stands alone.'} The original is still on the board, unconnected.`, [undoAction], 9000);
}
// The form map: the shape of the song, voice by voice, cycle by cycle (src/formmap.js).
function openFormMap() {
  const len = h('select', { 'aria-label': 'How many cycles' }, ...MAP_LENGTHS.map((n) => h('option', { value: n, selected: n === 32 }, `${n} cycles`)));
  const canvas = h('canvas', { role: 'img', 'aria-label': 'Song form map' }), status = h('div', { class: 'imp-hint', 'aria-live': 'polite' }, 'Reading…'), words = h('p', { class: 'imp-hint' });
  const go = h('button', { class: 'btn', type: 'button' }, 'Read again'), close = h('button', { class: 'btn ghost', type: 'button', onclick: () => closeModal() }, 'Close');
  let run = 0, alive = true, map = null;
  const wrap = h('div', { class: 'fm-wrap' });
  const width = () => Math.max(240, wrap.clientWidth || Math.min(900, window.innerWidth - 80));
  const keep = h('input', { type: 'checkbox', id: 'fm-keep' }), undo = h('button', { class: 'btn ghost', type: 'button', disabled: true }, 'Undo');
  let changed = 0, timer = 0;
  const bar = createSongBar({ h, getGraph: () => store.graph, keepTotal: () => keep.checked, commit: (change) => { changed++; undo.disabled = false; store.update(change, { label: 'change a part of the song' }); } });
  const parts = () => bar.draw(map ? map.cycles : Number(len.value), width());
  const edits = h('div', { class: 'fm-edits' }, h('p', { class: 'imp-hint' }, 'Drag the edge where a part ends to make it longer or shorter; the parts after it move along.'), h('label', { class: 'fm-keep' }, keep, h('span', {}, 'Keep the song the same length (take the cycles from the next part)')));
  const read = async (auto = false) => {   // auto: started by opening the window or changing the length, not by the button
    const mine = ++run; go.disabled = true; status.textContent = 'Reading…';
    try {
      const m = await buildFormMap(store.graph, { from: 0, cycles: Number(len.value), cancelled: () => !alive || mine !== run, admit: () => alive && mine === run && (!auto || !engine.playing), onProgress: (d, t) => { if (alive && mine === run) status.textContent = `Reading… ${Math.round((d / t) * 100)}%`; } });
      if (!alive || mine !== run) return;
      if (m.declined) { go.disabled = false; go.textContent = 'Read the map'; status.textContent = (map ? `Showing the last read (${map.cycles} cycles). ` : '') + 'Not read: the music started while this waited. Press Read the map when you are ready.'; return; }
      map = m; drawFormMap(canvas, m, width()); parts();
      words.textContent = describeMap(m); canvas.setAttribute('aria-label', 'Song form map. ' + describeMap(m));
      status.textContent = m.voices.length ? `${m.voices.length} voice${m.voices.length === 1 ? '' : 's'} over ${m.cycles} cycles. Brighter means more notes start in that cycle; an orange outline means the read was cut and the count is too low.${m.omitted ? ` ${m.omitted} more voice${m.omitted === 1 ? ' is' : 's are'} not shown.` : ''}` : 'Nothing is plugged into the Output yet, so there is no form to show.';
    } catch (e) { if (alive && mine === run) status.textContent = 'Could not read this: ' + String((e && e.message) || e).slice(0, 140); }
    go.disabled = false;
  };
  go.addEventListener('click', () => read());
  len.addEventListener('change', () => {   // one handler for both states, decided when the length changes: a read in flight is dropped, and a picture that no longer matches the selector says what it shows
    run++; go.disabled = false; bar.draw(Number(len.value), width());
    if (engine.playing) { go.textContent = 'Read the map'; status.textContent = map ? `Showing the last read (${map.cycles} cycles). Press Read the map to read ${len.value}.` : 'Press Read the map to read this length.'; } else read(true);
  });
  showModal('Song form map', h('div', {},
    h('p', { class: 'imp-hint' }, 'Each lane is a voice (a module plugged into the Output); each cell is a cycle. Intros, breaks and drops show as where the lanes light up. It reads what each voice\'s module outputs, so master volume and effects further along are not applied.'),
    h('label', { style: 'display:flex;gap:8px;align-items:center;margin:4px 0' }, h('span', {}, 'Length'), len), status, wrap, words,
    engine.playing ? h('p', { class: 'imp-hint' }, 'The music is playing: reading a long map takes a moment on the player\'s thread, so a note may come late. It reads in small pieces to keep that short.') : null,
    h('div', { class: 'modal-btns' }, go, undo, close)));
  wrap.append(edits, bar.el, canvas);
  parts(); edits.hidden = !bar.el.querySelector('.fm-bar');
  // any change to the board (a drag here, Undo, somebody in the room) redraws the parts at once and reads the map again a moment later, unless the music is playing
  const off = store.subscribe(() => {
    parts(); edits.hidden = !bar.el.querySelector('.fm-bar');
    clearTimeout(timer); timer = setTimeout(() => { if (!alive) return; if (engine.playing) { go.textContent = 'Read again'; status.textContent = 'The board changed. Press Read again to see it in the map.'; } else read(true); }, 250);
  });
  undo.addEventListener('click', () => { if (!changed) return; changed--; undo.disabled = !changed; doUndo(); });   // only what was changed in this window
  modalCloseHooks.push(() => { alive = false; off(); clearTimeout(timer); });   // after showModal, which runs the hooks of the window it replaces
  if (engine.playing) { status.textContent = 'The music is playing. Press Read again when you are ready: reading works on the player\'s thread and a note may come late.'; go.textContent = 'Read the map'; } else read(true);   // while music plays nothing is read until it is asked for
}
function openImport() {
  const area = h('textarea', { class: 'imp-area', id: 'import-text', spellcheck: 'false', placeholder: 'Paste Strudel code here, e.g.\n\nsetcpm(120/4)\n\$: s("bd*2 ~ sd").bank("RolandTR909")' });
  area.addEventListener('keydown', (e) => e.stopPropagation());
  const body = h('div', {},
    h('p', { class: 'imp-hint' }, 'Any Strudel code works: from strudel.cc, a .strudel file, or a patch exported from here. A MIDI file (.mid) works too: each part becomes a Take. Parts that modules cannot express are listed, never guessed.'),
    area,
    h('div', { class: 'modal-btns' },
      h('button', { class: 'btn', id: 'import-paste-go', onclick: () => importText(area.value, 'pasted code', openImport) }, icon('upload', 16, 'lead'), 'Import this code'),
      h('button', { class: 'btn ghost', id: 'import-choose', onclick: () => fileInput.click() }, icon('open', 16, 'lead'), 'Choose a file…'),
      h('button', { class: 'btn ghost', id: 'import-library', title: 'Boards that come with the app, each with a button that runs the read-back check', onclick: () => { closeModal(); openLibrary(); } }, icon('library', 16, 'lead'), 'Library of boards…'),
      h('button', { class: 'btn ghost', id: 'import-loop', title: 'Listen to a short drum loop from your computer and write down its kick, snare and hats (approximate; stays in your browser)', onclick: () => loopInput.click() }, icon('loop', 16, 'lead'), 'Audio loop…'),
      h('button', { class: 'btn ghost', id: 'import-record', title: 'Play a MIDI keyboard (or the computer keyboard) and add what you play to the board', onclick: () => { closeModal(); openRecord(); } }, icon('record', 11, 'lead'), 'Record notes…'),
      h('button', { class: 'btn ghost', id: 'import-rebuild', title: 'Read the code this board writes and build the board again from it, the way an import would make it now. Useful for a board made by an older import.', onclick: () => { closeModal(); rebuildFromCode(); } }, icon('rebuild', 16, 'lead'), 'Rebuild this board'),
      h('button', { class: 'btn ghost', onclick: closeModal }, 'Cancel')));
  showModal('Import', body);
  setTimeout(() => area.focus(), 0);
}
// A MIDI file: each track (and channel) becomes a Take plugged into its own Instrument, so the notes play as written and can be edited on the Take's roll.
function openMidiImport(name, r) {
  if (r.error) return toast(`${name}: ${r.error}`, [], 8000);
  const out = store.graph.nodes.find((n) => n.type === 'output'), rows = r.tracks.map((t) => ({ t, on: !t.drums && t.events.length > 0 }));
  const boxes = rows.map((x, i) => h('input', { type: 'checkbox', id: 'midi-track-' + i, checked: x.on, onchange: (e) => { x.on = e.target.checked; sync(); } }));
  const tempo = h('input', { type: 'checkbox', id: 'midi-tempo', checked: !!out });
  const go = h('button', { class: 'btn', id: 'midi-add' }, 'Add to the board');
  const nm = (n) => noteName(n);
  const list = rows.map((x, i) => h('label', { class: 'field rec-field' }, boxes[i], h('span', {}, `${x.t.name}: ${x.t.total} notes, ${nm(x.t.low)} to ${nm(x.t.high)}, ${Math.max(1, Math.ceil(x.t.beats / r.beatsPerBar))} bar${Math.ceil(x.t.beats / r.beatsPerBar) > 1 ? 's' : ''}${x.t.drums ? ' (drums: they play as notes of a synth here)' : ''}${x.t.trimmed ? `, only the first ${x.t.events.length} kept` : ''}`)));
  const sync = () => { const k = rows.filter((x) => x.on).length; go.disabled = !k; go.textContent = k > 1 ? `Add ${k} takes to the board` : 'Add to the board'; };
  go.addEventListener('click', () => {
    const picked = rows.filter((x) => x.on).map((x) => x.t); if (!picked.length) return;
    const names = new Set(store.graph.nodes.filter((n) => n.type === 'take').map((n) => n.params.name));
    const g = { v: 1, nodes: [], wires: [] }, o = makeNode('output', 0, 0); g.nodes.push(o);
    picked.forEach((t, i) => {
      let nmx = t.name, k = 2; while (names.has(nmx)) nmx = `${t.name} ${k++}`; names.add(nmx);
      const tk = makeNode('take', 0, i * 200, cleanParams('take', { name: nmx, grid: pickGrid(t.events), bpm: r.bpm, beats: r.beatsPerBar, events: t.events, versions: [] })), sy = makeNode('synth', 300, i * 200, { wave: 'triangle' });
      g.nodes.push(tk, sy);
      g.wires.push({ id: uid('w'), from: { node: tk.id, port: 'out' }, to: { node: sy.id, port: 'in' } }, { id: uid('w'), from: { node: sy.id, port: 'out' }, to: { node: o.id, port: 'in' } });
    });
    let added = [];
    store.update((cur) => {
      added = mergeGraph(cur, g);
      const co = cur.nodes.find((n) => n.type === 'output');
      if (tempo.checked && co) { co.params.bpm = r.bpm; co.params.beats = r.beatsPerBar; }
    }, { label: 'import a MIDI file' });
    closeModal();
    requestAnimationFrame(() => added[0] && board.reveal?.(added[0]));
    toast(`Added ${picked.length} take${picked.length === 1 ? '' : 's'} from ${name}.${tempo.checked ? '' : ` The file is at ${r.bpm} BPM; the board keeps its own tempo.`}`, [undoAction], 7000);
  });
  const body = h('div', { class: 'rec' },
    h('p', { class: 'imp-hint' }, `${name}: ${r.tracks.length} part${r.tracks.length === 1 ? '' : 's'}, ${r.bpm} BPM, ${r.beatsPerBar} beats a bar. Pick the parts to add; each becomes a Take on its own Instrument.`),
    ...list,
    out ? h('label', { class: 'field rec-field' }, tempo, h('span', {}, `set the board's tempo to ${r.bpm} BPM, ${r.beatsPerBar} beats a bar`)) : '',
    ...r.warnings.map((w) => h('p', { class: 'imp-hint' }, w)),
    h('div', { class: 'modal-btns' }, go, h('button', { class: 'btn ghost', onclick: closeModal }, 'Cancel')));
  sync();
  showModal('Import a MIDI file', body);
}
// An audio loop (roadmap D, spike): decode here, find kick/snare/hat hits and the tempo (src/onsets.js), show them over the waveform, let the person fix the tempo, and add a Drum Machine.
// Nothing is uploaded. Approximate, and tuned on synthetic loops only: the dialog says so.
function openLoopImport(name, x, sr) {
  const view = (bpm) => loopToPattern(x, sr, { bpm });
  let res = view(0), bar = 0;
  const canvas = h('canvas', { class: 'loop-wave', width: 560, height: 110, id: 'loop-wave', role: 'img', 'aria-label': 'The loop with the hits found marked' });
  const bpmBox = h('input', { class: 'txt', id: 'loop-bpm', type: 'number', min: 50, max: 220, step: 0.5, value: res.bpm || '', 'aria-label': 'Tempo in beats per minute' });
  bpmBox.addEventListener('keydown', (e) => e.stopPropagation());
  const barSel = h('select', { class: 'txt', id: 'loop-bar', 'aria-label': 'Which bar to use' });
  const grid = h('div', { class: 'loop-grid', id: 'loop-grid' }), note = h('p', { class: 'imp-hint', id: 'loop-note' });
  const tempo = h('input', { type: 'checkbox', id: 'loop-tempo', checked: !!store.graph.nodes.find((n) => n.type === 'output') });
  const go = h('button', { class: 'btn', id: 'loop-add' }, 'Add a Drum Machine');
  const COLORS = { bd: '#e0584f', sd: '#e0a64f', hh: '#4fa3e0' };
  const draw = () => {
    const c = canvas.getContext('2d'), W = canvas.width, H = canvas.height, per = Math.max(1, Math.floor(x.length / W));
    c.clearRect(0, 0, W, H); c.fillStyle = 'rgba(128,128,128,.55)';
    for (let px = 0; px < W; px++) { let m = 0; for (let i = px * per; i < Math.min(x.length, (px + 1) * per); i++) m = Math.max(m, Math.abs(x[i])); c.fillRect(px, H / 2 - m * H / 2, 1, Math.max(1, m * H)); }
    for (const o of res.onsets) { c.fillStyle = COLORS[o.kind]; const px = Math.round((o.t * sr / x.length) * W); c.fillRect(px, 0, 2, H * (0.35 + 0.65 * o.strength)); }
  };
  const paint = () => {
    draw();
    const t = resultToTracks(res, bar);
    barSel.replaceChildren(...Array.from({ length: t.bars }, (_, i) => h('option', { value: i, selected: i === bar }, `bar ${i + 1}`)));
    barSel.disabled = t.bars < 2;
    grid.replaceChildren(...['bd', 'sd', 'hh'].map((k) => { const tr = t.tracks.find((q) => q.name === k); return h('div', { class: 'loop-row' }, h('span', { class: 'loop-k' }, k), ...Array.from({ length: 16 }, (_, i) => h('span', { class: 'loop-c' + (tr?.cells[i].on ? ' on' : '') + (i % 4 === 0 ? ' beat' : ''), style: tr?.cells[i].on ? `background:${COLORS[k]}` : '' }))); }));
    go.disabled = !t.tracks.length;
    note.textContent = res.hits ? `${res.onsets.length} hits found, ${res.bpm} BPM, laid on 16ths (off the grid by ${res.errMs} ms on average). ${res.candidates?.length > 1 ? 'If the tempo is half or double, type it in.' : ''}` : 'No drum hits were found in this file.';
  };
  const retempo = () => { const v = Number(bpmBox.value); if (v >= 50 && v <= 220) { res = view(v); bar = 0; paint(); } };
  bpmBox.addEventListener('change', retempo);
  barSel.addEventListener('change', () => { bar = Number(barSel.value) || 0; paint(); });
  go.addEventListener('click', () => {
    const t = resultToTracks(res, bar); if (!t.tracks.length) return;
    const o = makeNode('output', 0, 0), d = makeNode('drums', 0, 0, cleanParams('drums', { steps: 16, mode: 'steps', tracks: t.tracks })), g = { v: 1, nodes: [o, d], wires: [{ id: uid('w'), from: { node: d.id, port: 'out' }, to: { node: o.id, port: 'in' } }] };
    let added = [];
    store.update((cur) => {
      added = mergeGraph(cur, g);
      const co = cur.nodes.find((n) => n.type === 'output');
      if (tempo.checked && co && res.bpm) co.params.bpm = res.bpm;
    }, { label: 'add a drum loop from audio' });
    closeModal();
    requestAnimationFrame(() => added[0] && board.reveal?.(added[0]));
    toast(`Added a Drum Machine from ${name}: ${t.tracks.length} row${t.tracks.length === 1 ? '' : 's'}, one bar.`, [undoAction], 7000);
  });
  showModal('Audio loop', h('div', { class: 'rec' },
    h('p', { class: 'imp-hint' }, `${name}, ${(x.length / sr).toFixed(1)} s. Kick (red), snare (amber) and hats (blue) are found by ear-like rules and are approximate: made for short, clean drum loops. Nothing leaves your browser. Check the marks, fix the tempo if it is off, then add.`),
    canvas,
    h('div', { class: 'loop-ctl' }, h('label', { class: 'field rec-field' }, h('span', {}, 'tempo (BPM)'), bpmBox), h('label', { class: 'field rec-field' }, h('span', {}, 'bar'), barSel)),
    grid, note,
    store.graph.nodes.find((n) => n.type === 'output') ? h('label', { class: 'field rec-field' }, tempo, h('span', {}, "set the board's tempo to match")) : '',
    h('div', { class: 'modal-btns' }, go, h('button', { class: 'btn ghost', onclick: closeModal }, 'Cancel'))));
  paint();
}
loopInput.addEventListener('change', async () => {
  const f = loopInput.files[0]; loopInput.value = '';
  if (!f) return;
  if (f.size > 12_000_000) return toast(`That file is too large (${Math.round(f.size / 1e6)} MB; the limit is 12 MB).`, [], 7000);
  try {
    const ctx = new OfflineAudioContext(1, 1, 44100), buf = await ctx.decodeAudioData(await f.arrayBuffer());
    const n = Math.min(buf.length, 30 * buf.sampleRate), x = new Float32Array(n);
    for (let ch = 0; ch < buf.numberOfChannels; ch++) { const d = buf.getChannelData(ch); for (let i = 0; i < n; i++) x[i] += d[i] / buf.numberOfChannels; }
    openLoopImport(f.name, x, buf.sampleRate);
    if (buf.length > n) toast('Only the first 30 seconds were listened to.', [], 5000);
  } catch (e) { toast('Could not read that audio file: ' + (e.message || e), [], 8000); }
});
fileInput.addEventListener('change', async () => {
  const f = fileInput.files[0];
  fileInput.value = '';
  if (!f) return;
  if (f.size > 2_000_000) return toast(`That file is too large (${Math.round(f.size / 1000)} KB; the limit is 2000 KB).`, [], 7000);
  try {
    const bytes = new Uint8Array(await f.arrayBuffer());
    if (isMidiFile(f.name, bytes)) return openMidiImport(f.name, parseMidi(bytes));
    importText(new TextDecoder().decode(bytes), f.name, openImport);
  }
  catch (e) { toast('Could not read that file: ' + e.message, [], 8000); }
});

// A Number Pattern on an Arrange's "order" can name a section the Arrange does not have yet: give it that many sections (never fewer)
function growArrangeFor(g, np) {
  for (const w of g.wires) {
    if (w.from.node !== np.id || w.to.port !== 'order') continue;
    const ar = nodeById(g, w.to.node);
    if (!ar || ar.type !== 'arrange') continue;
    const top = Math.max(0, ...String(np.params.text || '').split(/\s+/).map((t) => Number(/^(\d+)/.exec(t)?.[1] || 0)));
    if (top > ar.params.n) ar.params.n = Math.min(6, top);
  }
}

// ---------- AI helper (bring your own key) ----------
const noKeys = (el) => { el.addEventListener('keydown', (e) => e.stopPropagation()); return el; };
function openAI(view) {
  const ai = getAI();
  if (!ai.key || view === 'key') return aiKeyDialog();
  const desc = noKeys(h('textarea', { class: 'imp-area ai-desc', id: 'ai-desc', rows: 3, spellcheck: 'false', placeholder: 'Describe a song, e.g. "a slow lo-fi hip hop loop with soft piano chords and a dusty beat"' }));
  const status = h('div', { class: 'ai-status', id: 'ai-status', 'aria-live': 'polite' });
  const buttons = [];
  const busy = (on, text = '') => { buttons.forEach((b) => { b.disabled = on; }); status.textContent = text; };
  const refineBox = noKeys(h('textarea', { class: 'imp-area ai-desc', id: 'ai-refine-text', rows: 2, spellcheck: 'false', placeholder: 'Change what is on the board, e.g. "make the hats more syncopated", "bigger, slower swell", "darker bass"' }));
  const refine = h('button', { class: 'btn', id: 'ai-refine', onclick: async () => {
    const q = refineBox.value.trim();
    if (!q) return toast('Say what to change first.', [], 3000);
    if (!store.graph.nodes.length) return toast('The board is empty: make a starter first.', [], 4000);
    busy(true, 'Changing your patch…');
    try { await aiRefine(q, (t) => busy(true, t)); } catch (e) { busy(false, e.message); }
  } }, 'Change my patch');
  const make = h('button', { class: 'btn', id: 'ai-make', onclick: async () => {
    const q = desc.value.trim();
    if (!q) return toast('Describe the song first.', [], 3000);
    busy(true, 'Writing a patch…');
    try { await aiStarter(q, (t) => busy(true, t)); } catch (e) { busy(false, e.message); }
  } }, 'Make a starter patch');
  const review = h('button', { class: 'btn', id: 'ai-review', onclick: async () => {
    if (!store.graph.nodes.length) return toast('The board is empty: add something or make a starter first.', [], 4000);
    busy(true, 'Listening to your patch…');
    try { await aiReview(); } catch (e) { busy(false, e.message); }
  } }, 'Review my patch');
  buttons.push(make, review, refine);
  showModal('AI helper', h('div', { class: 'ai-box' },
    h('p', { class: 'imp-hint' }, 'Make a starter from a description, or get plain-language feedback on the patch on the board. The AI writes Strudel code and it comes in through Import, so you see what was understood before anything changes (Undo brings your board back).'),
    desc, h('div', { class: 'modal-btns' }, make),
    h('hr', { class: 'ai-hr' }),
    h('p', { class: 'imp-hint' }, 'Already have something on the board? Ask for a change and the AI rewrites the patch with it.'),
    refineBox, h('div', { class: 'modal-btns' }, refine),
    h('hr', { class: 'ai-hr' }),
    h('p', { class: 'imp-hint' }, 'Review sends the code of your patch, any warnings, and whether it clipped or overloaded.'),
    h('div', { class: 'modal-btns' }, review, h('button', { class: 'btn ghost', onclick: () => openAI('key') }, 'Key and model'), h('button', { class: 'btn ghost', onclick: closeModal }, 'Close')),
    status));
  setTimeout(() => desc.focus(), 0);
}
function aiKeyDialog() {
  const ai = getAI();
  const key = noKeys(h('input', { class: 'txt', id: 'ai-key', type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: 'sk-ant-…', value: ai.key }));
  const model = h('select', { class: 'sel', id: 'ai-model' }, AI_MODELS.map(([v, t]) => h('option', { value: v, selected: v === ai.model }, t)));
  const remember = h('input', { type: 'checkbox', id: 'ai-remember', checked: ai.remembered });
  showModal('AI helper: your key', h('div', { class: 'ai-box' },
    h('p', { class: 'imp-hint' }, 'This uses your own Anthropic API key (create one at console.anthropic.com). Usage is billed to your account, so set a spending limit there.'),
    h('ul', { class: 'ai-notes' },
      h('li', {}, 'By default the key is kept only in this tab\'s memory: it is forgotten when you close or reload the page. It is never sent to this site or anywhere except api.anthropic.com.'),
      h('li', {}, 'Ticking "Remember on this device" stores it in this browser so you do not have to paste it again. Anything that can run script on this page, and anyone who can use this browser profile, could then read it. Leave it off on a shared computer.'),
      h('li', {}, 'What you type, and for a review the code of your patch, is sent to Anthropic. Nothing else is.'),
      h('li', {}, 'Use a key you can delete or limit, not your main one.')),
    h('label', { class: 'set-l' }, 'API key'), key,
    h('label', { class: 'set-l' }, 'Model'), model,
    h('label', { class: 'ai-remember' }, remember, ' Remember on this device (stored in this browser)'),
    h('div', { class: 'modal-btns' },
      h('button', { class: 'btn', id: 'ai-save', onclick: () => { const k = key.value.trim(); if (!k) return toast('Paste your API key first.', [], 3000); setAI({ key: k, model: model.value, remember: remember.checked }); toast(remember.checked ? 'Key saved in this browser.' : 'Key kept for this tab only.', [], 2500); openAI(); } }, 'Save'),
      ai.key ? h('button', { class: 'btn ghost', onclick: () => { clearAI(); toast('Key removed.', [], 3000); closeModal(); } }, 'Remove key') : null,
      h('button', { class: 'btn ghost', onclick: closeModal }, 'Cancel'))));
  setTimeout(() => key.focus(), 0);
}
// One attempt = the AI's reply, read by the importer, plus everything that is wrong with it (what could not be read, the editor's own warnings, and the checks in ai.js)
function judgeAttempt(reply, desc) {
  const p = parseReply(reply);
  if (!p.code) return { ...p, problems: ['The reply had no code block.'], r: null };
  const r = importStrudel(p.code, { sounds: (name, bank) => soundsFor(bank || '').includes(name) });
  const problems = lintStarter(p.code, desc);
  if (r.error) problems.push(r.error);
  else {
    r.report.skipped.forEach((s) => problems.push(`line ${s.line}: ${s.reason || s.text} (the editor cannot read this)`));
    try { compile(r.graph).issues.forEach((i) => problems.push(i.msg)); } catch { /* the import dialog will say */ }
  }
  return { ...p, problems, r };
}
let aiNote = null;   // the AI's plan and limits, shown at the top of the import dialog
async function aiGenerate({ system, user, desc, say }) {
  let a = judgeAttempt(await askAI({ system, user, maxTokens: 4000 }), desc);
  if (a.problems.length) {   // one rewrite, with every problem spelled out
    say('Improving it (' + a.problems.length + (a.problems.length === 1 ? ' problem' : ' problems') + ' found)…');
    try {
      const b = judgeAttempt(await askAI({ system, user: `${user}\n\nYour earlier attempt:\n\`\`\`js\n${a.code}\n\`\`\`\n\nProblems with it:\n- ${a.problems.join('\n- ')}\n\nFix every one of them and return the whole patch in the same reply shape.`, maxTokens: 4000 }), desc);
      if (b.code && b.problems.length <= a.problems.length) a = b;
    } catch { /* keep the first attempt: the import dialog lists what was left out */ }
  }
  if (!a.code) throw new Error('The answer had no code in it. Try again, or describe it differently.');
  aiNote = { plan: a.plan, limits: a.limits, left: a.problems };
  importText(a.code, 'AI patch', () => openAI());
}
const aiStarter = (desc, say) => aiGenerate({ system: STARTER_SYSTEM, user: desc, desc, say });
const aiRefine = (request, say) => aiGenerate({ system: REFINE_SYSTEM, user: `Current patch:\n\`\`\`js\n${current.code}\n\`\`\`\n\nChange requested: ${request}`, desc: request, say });
async function aiReview() {
  const measured = [];
  if (Date.now() - lastOver < 8000) measured.push(engine.limiterOn() ? 'the sound reached full volume and the limiter had to work' : 'the sound clipped');
  if (Date.now() - lastBusy < 20000) measured.push('the computer could not keep up and the audio broke up (too many voices, long releases or big reverbs)');
  if (!engine.playing) measured.push('the patch was not playing while this was measured');
  const text = await askAI({ system: REVIEW_SYSTEM, user: reviewPrompt({ code: current.code, issues: current.issues.map((i) => i.msg), measured }) });
  const code = extractCode(text), say = stripCode(text);
  showModal('AI review', h('div', { class: 'ai-box' },
    h('div', { class: 'ai-answer', id: 'ai-answer' }, say || 'No comments.'),
    h('p', { class: 'imp-hint' }, 'This is an AI\'s opinion and it can be wrong. It has not heard the sound either; it read the code and what the editor measured.'),
    h('div', { class: 'modal-btns' },
      code ? h('button', { class: 'btn', id: 'ai-try', onclick: () => importText(code, 'AI suggestion', () => openAI()) }, 'Try the suggested version') : null,
      h('button', { class: 'btn ghost', onclick: () => openAI() }, 'Back'),
      h('button', { class: 'btn ghost', onclick: closeModal }, 'Close'))));
}

// ---------- keyboard ----------
let spaceTimer = null;
let focusByMouse = false;   // set below
const spaceIsTransport = (e) => e.key === ' ' && !(e.target.closest?.('button, a[href], [role=button], [role=switch], [role=menuitem], summary') && !(focusByMouse && !e.target.closest?.('[role=dialog], [role=menu], .pop, .menu')));   // Space plays and stops here (a button reached by keyboard, or in a window or menu, keeps it)
window.addEventListener('keyup', (e) => {
  if (e.key === ' ' && focusByMouse && e.target.closest?.('button') && spaceIsTransport(e)) e.preventDefault();   // a button clicked with the mouse must not also press itself when Space is let go
  if (e.key !== ' ' || board.tool !== 'select') return;
  if (spaceTimer) { clearTimeout(spaceTimer); spaceTimer = null; if (!e.target.closest?.('input, textarea, select, [contenteditable]')) playBtn.click(); }   // a quick tap: play or stop
  else board.holdHand(false);                                                                                                                                  // it was held: back to the Select tool
});
window.addEventListener('blur', () => { clearTimeout(spaceTimer); spaceTimer = null; board.holdHand(false); });
// Space and a focused button: a button you reached with the keyboard keeps Space (it presses it, as everywhere on the web). A button you only clicked with the mouse does not:
// the click leaves it focused, and Space would press it again instead of playing and stopping, which is not what anyone clicking around a board expects. Inside a window or a menu Space keeps its normal meaning.
window.addEventListener('pointerdown', (e) => { focusByMouse = e.pointerType === 'mouse'; }, true);
window.addEventListener('keydown', (e) => { if (e.key !== ' ' && !e.metaKey && !e.ctrlKey && !e.altKey && e.key !== 'Shift') focusByMouse = false; }, true);   // Tab, arrows, Enter: the keyboard is in charge again
window.addEventListener('keydown', (e) => {
  const typing = e.target.closest?.('input, textarea, select, [contenteditable]');
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === 'k') {   // the module search: with the list on screen the cursor goes straight into its box (and its text is selected, so typing replaces it); otherwise the add menu opens, with its own search focused
    e.preventDefault();
    const ps = document.querySelector('.pal-search');
    if (paletteShown && ps && !isNarrow() && ps.offsetParent !== null) { closePop(); ps.focus(); ps.select(); } else openAddMenu({ focus: true });
    return;
  }
  if (mod && e.key === '\\') { e.preventDefault(); setCodeShown(!codeShown); return; }
  if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); return; }
  if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); doRedo(); return; }
  if (typing) return;
  if ((e.key === 'Delete' || e.key === 'Backspace')) {
    if (board.selectedWire) { e.preventDefault(); hooks.removeWire(board.selectedWire); }
    else if (board.selection.length > 1) { e.preventDefault(); hooks.removeNodes(board.selection); }
    else if (board.selected) { e.preventDefault(); hooks.removeNode(board.selected); }
  }
  if (mod && e.key.toLowerCase() === 'd' && board.selection.length > 1) { e.preventDefault(); hooks.duplicateNodes(board.selection); return; }
  if (mod && e.key.toLowerCase() === 'g') { e.preventDefault(); if (board.selection.length > 1) hooks.groupNodes(board.selection); return; }
  if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); board.selectAll(); return; }
  if (!mod && !e.altKey && (e.key === 'v' || e.key === 'V' || e.key === 'h' || e.key === 'H')) {   // V: select tool (drag empty canvas to box-select); H: hand tool (drag to move the canvas)
    const sel = e.key.toLowerCase() === 'v';
    if (board.tool !== (sel ? 'select' : 'hand')) { board.setTool(sel ? 'select' : 'hand'); toast(sel ? 'Select tool: drag on empty canvas to box-select. H for the hand, or hold Space.' : 'Hand tool: drag the canvas to move it. V to select.', [], 2600); }
    return;
  }
  if (e.key === ' ' && e.target.closest?.('button, a[href], [role=button], [role=switch], [role=menuitem], summary') && !(focusByMouse && !e.target.closest?.('[role=dialog], [role=menu], .pop, .menu'))) return;   // Space presses a button reached by keyboard; it does not start the music (after a mouse click it does)
  if (e.key === ' ') {
    e.preventDefault();
    if (board.tool === 'select') { if (!e.repeat && !spaceTimer) spaceTimer = setTimeout(() => { spaceTimer = null; board.holdHand(true); }, 220); return; }   // in the Select tool a quick tap still plays; holding Space is the hand
    if (!e.repeat) playBtn.click();
  }
  if (e.key === 'Escape') { closePop(); closeModal(); closeHelp(); closeIntro(); board.select(null); }
});
window.addEventListener('beforeunload', () => store.flush());

// ---------- boot ----------
setCodeShown(codeShown);
setPaletteShown(paletteShown);
paintShort();   // a board opened with copies already on it offers the short form straight away
// the person's own text survives a reload when the board is still exactly what it was written against
let savedText = null;
try { savedText = JSON.parse(localStorage.getItem(TEXT_KEY) || 'null'); } catch { /* none */ }
afterChange();
if (savedText && typeof savedText.text === 'string' && savedText.text.length < 300000 && savedText.base === current.code && savedText.text !== current.code && getPrefs().codeEdit !== 'numbers') {
  panel.patch(savedText.text); panel.sync(current, showNotes); textBase = savedText.base;
  setSync(checkSync(store.graph, savedText.text, { sounds: knownSounds() })); saveText();
}
onPrefs((p, k) => {
  if (k !== 'codeEdit') return;
  panel.setFree(p.codeEdit !== 'numbers');
  readOnlyNote.textContent = noteText();
  if (p.codeEdit === 'numbers' && panel.diverged) { panel.setCompiled(current, showNotes); textBase = current.code; setSync({ state: 'ok' }); saveText(); toast('The code panel shows the board\'s code again; your own text was replaced.', [], 5000); }
  else renderSync();
});

try { store.setTag(localStorage.getItem('pb.lesson')); } catch { /* ignore */ }   // the board brought back from last time may be a lesson
if (firstLesson) setBanner(firstLesson);
// undo and redo can step from one lesson's board to another's, or back to the person's own: the banner and the address follow
store.subscribe((g, meta) => { if (meta.label === 'undo' || meta.label === 'redo') setBanner(LESSONS.find((l) => l.id === store.tag) || null); });
requestAnimationFrame(() => (firstLesson ? board.tidy({ merge: true }) : board.fit()));
// ---------- intro page ----------
// Shown on a first visit and from the brand name or the Learn menu: what this is, and which button opens the learning path.
const TOOL_TOUR = [['plus', 'Add', false], ['newfile', 'New', false], ['undo', 'Undo', false], ['redo', 'Redo', false], ['book', 'Learn', true], ['folder', 'Saves', false], ['download', 'Export', false], ['upload', 'Import', false], ['sliders', 'Settings', false], ['code', 'Code', false]];
// where the toolbar really is right now: along the bottom of the screen on a narrow window (a phone, or a small desktop window), top right otherwise
const toolbarWhere = () => {
  const r = document.querySelector('.toolbar')?.getBoundingClientRect();
  return r && r.top > window.innerHeight / 2 ? 'The toolbar, along the bottom of the screen' : 'The toolbar, top right';
};
const PHONE_TOUR = [['plus', 'Add', false], ['undo', 'Undo', false], ['book', 'Learn', true], ['more', 'More', false], ['code', 'Code', false]];
const refreshIntroWhere = () => { const el = document.getElementById('intro-where'); if (el) el.textContent = toolbarWhere(); };
window.addEventListener('resize', refreshIntroWhere);
const LEAD = () => ['Learn ', h('a', { href: 'https://strudel.cc', target: '_blank', rel: 'noopener' }, 'Strudel'), ', the live-coding music language, by seeing what the code means. Every module you build shows the code it writes.'];
const STEPS = [['1', 'Build it with modules', 'Add a melody, drums or an instrument and drag cables between them.'],
  ['2', 'Read the code it writes', 'Each line of code is lined up with the module that made it, with a plain-English note.'],
  ['3', 'Change it and hear it', 'Edit a number or pick a sound in the code, and the module and the sound change straight away. You can paste in Strudel code too.']];
const FOOT = () => ['An unofficial tool, not made or endorsed by the Strudel team. Free and open source (AGPL-3.0). Sound plays in your browser and boards stay on this device. (If you turn on the optional AI helper, the board text and your key go to the AI provider you choose.) Found a problem or have an idea? ', h('a', { href: SOURCE_URL + '/issues/new', onclick: (e) => { e.preventDefault(); openFeedback(); } }, 'Send feedback'), '.'];
let introEl = null, introKey = null, introReturn = null;
function closeIntro() { const had = !!introEl; introEl?.remove(); introEl = null; if (had && introReturn?.isConnected && introReturn !== document.body) introReturn.focus({ preventScroll: true }); introReturn = null; if (introKey) { document.removeEventListener('keydown', introKey, true); introKey = null; } try { localStorage.setItem('pb.introSeen', '1'); } catch { /* private mode */ } }
const INTRO_PAGES = 4;
const ART_BOARD = `<svg viewBox="0 0 520 124" role="img" aria-label="A Melody module cabled to an Instrument and an Output, next to the code they write" xmlns="http://www.w3.org/2000/svg">
<g font-family="system-ui,sans-serif" font-size="10">
<g transform="translate(6,22)"><rect width="92" height="62" rx="8" fill="#1a2027" stroke="#2c3641"/><circle cx="12" cy="13" r="4" fill="var(--notes)"/><text x="22" y="16.5" fill="#dde3ea" font-weight="600">Melody</text>
<g fill="#2c3641"><rect x="10" y="30" width="10" height="8" rx="2"/><rect x="23" y="30" width="10" height="8" rx="2" fill="var(--notes)"/><rect x="36" y="30" width="10" height="8" rx="2"/><rect x="49" y="30" width="10" height="8" rx="2" fill="var(--notes)"/><rect x="62" y="30" width="10" height="8" rx="2"/><rect x="75" y="30" width="10" height="8" rx="2" fill="var(--notes)"/></g>
<g fill="#2c3641"><rect x="10" y="44" width="10" height="8" rx="2" fill="var(--notes)"/><rect x="23" y="44" width="10" height="8" rx="2"/><rect x="36" y="44" width="10" height="8" rx="2" fill="var(--notes)"/><rect x="49" y="44" width="10" height="8" rx="2"/><rect x="62" y="44" width="10" height="8" rx="2" fill="var(--notes)"/><rect x="75" y="44" width="10" height="8" rx="2"/></g></g>
<g transform="translate(138,30)"><rect width="84" height="46" rx="8" fill="#1a2027" stroke="#2c3641"/><circle cx="12" cy="13" r="4" fill="var(--sound)"/><text x="22" y="16.5" fill="#dde3ea" font-weight="600">Instrument</text><path d="M10 36c6-14 10 12 16-2s10 12 16-2 10 12 16-2 8 8 14 0" fill="none" stroke="var(--sound)" stroke-width="1.6" stroke-linecap="round"/></g>
<g transform="translate(262,36)"><rect width="64" height="34" rx="8" fill="#1a2027" stroke="#2c3641"/><circle cx="12" cy="13" r="4" fill="#7fb4ff"/><text x="22" y="16.5" fill="#dde3ea" font-weight="600">Output</text><path d="M12 25h40" stroke="#2c3641" stroke-width="3" stroke-linecap="round"/><path d="M12 25h26" stroke="#7fb4ff" stroke-width="3" stroke-linecap="round"/></g>
<path d="M98 57C118 57 118 53 138 53" fill="none" stroke="var(--notes)" stroke-width="2.2"/><circle cx="98" cy="57" r="3.4" fill="var(--notes)"/><circle cx="138" cy="53" r="3.4" fill="var(--notes)"/>
<path d="M222 53C242 53 242 53 262 53" fill="none" stroke="var(--sound)" stroke-width="2.2"/><circle cx="222" cy="53" r="3.4" fill="var(--sound)"/><circle cx="262" cy="53" r="3.4" fill="var(--sound)"/>
<g transform="translate(346,8)" font-family="ui-monospace,Menlo,monospace" font-size="11"><rect width="168" height="108" rx="8" fill="#12161b" stroke="#2c3641"/>
<circle cx="14" cy="24" r="3.4" fill="var(--notes)"/><text x="24" y="28" fill="#e6ebf0">note("c3 e3 g3 e3")</text>
<circle cx="14" cy="50" r="3.4" fill="var(--sound)"/><text x="24" y="54" fill="#e6ebf0">.sound("piano")</text>
<circle cx="14" cy="76" r="3.4" fill="#7fb4ff"/><text x="24" y="80" fill="#e6ebf0">.gain(0.8)</text>
<text x="14" y="100" fill="#7d8996" font-family="system-ui,sans-serif" font-size="9">the code each module writes</text></g>
</g></svg>`, ART_LESSONS = `<svg viewBox="0 0 520 118" role="img" aria-label="Lessons climb from one drum sound through layers, harmony, and FM and effects to a Feature test board" xmlns="http://www.w3.org/2000/svg"><g font-family="system-ui,sans-serif" font-size="11"><rect x="6" y="86" width="102" height="28" fill="#1a2027" stroke="#2c3641"/><rect x="108" y="66" width="102" height="48" fill="#1b222a" stroke="#2c3641"/><rect x="210" y="46" width="102" height="68" fill="#1c2530" stroke="#2c3641"/><rect x="312" y="26" width="102" height="88" fill="#1d2a3a" stroke="#2c3641"/><rect x="414" y="6" width="102" height="108" fill="#1f2f48" stroke="#2c3641"/><path d="M6 86H108" stroke="var(--notes)" stroke-width="2.4"/><path d="M108 66H210" stroke="var(--notes)" stroke-width="2.4"/><path d="M210 46H312" stroke="var(--notes)" stroke-width="2.4"/><path d="M312 26H414" stroke="var(--notes)" stroke-width="2.4"/><path d="M414 6H516" stroke="var(--notes)" stroke-width="2.4"/><circle cx="6" cy="86" r="3.6" fill="var(--notes)"/><text x="14" y="79" fill="var(--notes)" font-size="10">start here</text><text x="57" y="104" fill="#dde3ea" text-anchor="middle">One drum sound</text><text x="159" y="104" fill="#dde3ea" text-anchor="middle">Layers</text><text x="261" y="104" fill="#dde3ea" text-anchor="middle">Harmony</text><text x="363" y="104" fill="#dde3ea" text-anchor="middle">FM and effects</text><text x="465" y="104" fill="#dbe9ff" text-anchor="middle" font-weight="600">Feature test</text><path d="M465 40l5 11 12 1.200-9 8 2.800 11.800L465 65l-10.800 7 2.800-11.800-9-8 12-1.200z" fill="#ffd36e"/></g></svg>`, ART_DEVICES = `<svg viewBox="0 0 64 28" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><rect x="1" y="3" width="30" height="20" rx="2.500"/><path d="M9 26h14M16 23v3"/><rect x="43" y="2" width="11" height="22" rx="2.500"/><path d="M47.500 21h2"/></g></svg>`;
const ART_ROOMS = `<svg viewBox="0 0 520 110" role="img" aria-label="Two people with pointers working on the same board of modules" xmlns="http://www.w3.org/2000/svg"><g font-family="system-ui,sans-serif" font-size="10"><rect x="6" y="6" width="508" height="98" rx="10" fill="#12161b" stroke="rgba(76,208,125,.45)" stroke-width="3"/><g transform="translate(40,30)"><rect width="96" height="50" rx="8" fill="#1a2027" stroke="#2c3641"/><circle cx="12" cy="13" r="4" fill="var(--notes)"/><text x="22" y="16.5" fill="#dde3ea" font-weight="600">Melody</text><rect x="10" y="28" width="10" height="8" rx="2" fill="var(--notes)"/><rect x="23" y="28" width="10" height="8" rx="2" fill="#2c3641"/><rect x="36" y="28" width="10" height="8" rx="2" fill="var(--notes)"/></g><g transform="translate(220,40)"><rect width="96" height="40" rx="8" fill="#1a2027" stroke="#2c3641"/><circle cx="12" cy="13" r="4" fill="var(--sound)"/><text x="22" y="16.5" fill="#dde3ea" font-weight="600">Instrument</text></g><path d="M136 55C170 55 190 62 220 62" fill="none" stroke="var(--notes)" stroke-width="2.2"/><g transform="translate(356,26)"><path d="M0 0l0 16 4.500-4 3 7 3-1.500-3-7 6 0z" fill="#ffb454"/><rect x="12" y="14" width="36" height="14" rx="7" fill="#ffb454"/><text x="30" y="24" fill="#1a1405" text-anchor="middle" font-size="9" font-weight="600">Sam</text></g><g transform="translate(120,60)"><path d="M0 0l0 16 4.500-4 3 7 3-1.500-3-7 6 0z" fill="#7fb4ff"/><rect x="12" y="14" width="30" height="14" rx="7" fill="#7fb4ff"/><text x="27" y="24" fill="#0e1722" text-anchor="middle" font-size="9" font-weight="600">You</text></g><text x="500" y="94" fill="#7d8996" text-anchor="end">one board, everyone sees the same changes</text></g></svg>`;
const art = (svg, cls = '') => { const d = h('div', { class: 'intro-art ' + cls, 'aria-hidden': 'false' }); d.innerHTML = svg; return d; };   // fixed pictures drawn here, never user text
function showIntro(page = 0) {
  closeIntro();
  introReturn = document.activeElement;
  const step = (n, title, text) => h('li', {}, h('b', {}, n + '  ' + title), h('span', {}, text));
  const lessons = LESSONS.filter((l) => l.id !== 'feature-test').length;
  const go = (n) => { const body = introEl?.querySelector('.intro'); if (!body) return; page = Math.max(0, Math.min(INTRO_PAGES - 1, n)); paint(); };
  const pages = [
    () => [h('p', { class: 'intro-lead' }, ...LEAD()),
      art(ART_BOARD),
      h('ol', { class: 'intro-steps' }, STEPS.map(([n, t, x]) => step(n, t, x))),
      h('p', { class: 'intro-device' }, art(ART_DEVICES, 'intro-dev'), h('span', {}, h('b', {}, 'Works on phones and tablets, best on a desktop or laptop.')))],
    () => [h('p', { class: 'intro-lead' }, 'Everything you need is in one row of buttons.'),
      h('div', { class: 'intro-tools', role: 'group', 'aria-label': 'The toolbar' },
        h('div', { class: 'intro-tools-h', id: 'intro-where' }, toolbarWhere()),
        h('div', { class: 'intro-icons' }, (isNarrow() ? PHONE_TOUR : TOOL_TOUR).map(([name, label]) => h('div', { class: 'intro-ic' }, h('span', { class: 'intro-ic-box' }, icon(name, 20)), h('small', {}, label))))),
      isNarrow() ? h('ul', { class: 'intro-list' },
        h('li', {}, h('b', {}, 'Add and Undo'), ' put in a module and step back.'),
        h('li', {}, h('b', {}, 'Learn'), ' opens the learning path.'),
        h('li', {}, h('b', {}, 'More'), ' holds New, Redo, Saves, Export, Import, the AI helper and Settings.'),
        h('li', {}, h('b', {}, 'Code'), ' shows the Strudel code your board writes.'))
      : h('ul', { class: 'intro-list' },
        h('li', {}, h('b', {}, 'Add, New, Undo, Redo'), ' put in a module, start a fresh board, and step back or forward.'),
        h('li', {}, h('b', {}, 'Learn and Saves'), ' open the learning path, and your saved boards and history.'),
        h('li', {}, h('b', {}, 'Export and Import'), ' share a board or bring one in, including Strudel code you already have.'),
        h('li', {}, h('b', {}, 'Settings and Code'), ' hold your options and the Strudel code your board writes.'))],
    () => [h('p', { class: 'intro-lead' }, h('b', {}, 'Learning path: '), `${lessons} short lessons teach Strudel one idea at a time, from a single drum sound to layering, harmony, FM synthesis and effects. Each lesson is a patch you can open, change and rebuild by hand. Lesson ${lessons + 1}, the Feature test, is one board that uses most of the modules together to try.`),
      art(ART_LESSONS),
      h('div', { class: 'intro-find' }, h('div', { class: 'intro-ic on' }, h('span', { class: 'intro-ic-box' }, icon('book', 26)), h('small', {}, 'Learn')), h('span', {}, 'The book button in the toolbar opens the learning path again any time, so you can pick a lesson up where you left off.'))],
    () => [h('p', { class: 'intro-lead' }, h('b', {}, 'Rooms: '), 'build a board together, live. Everyone in a room sees the same board and each other\'s pointers.'),
      art(ART_ROOMS),
      h('ol', { class: 'intro-steps' },
        step('1', 'Start a room', 'Press Room next to Record. You get two links: one to edit, one to only watch.'),
        step('2', 'Send the link', 'Anyone who opens it joins. A green border on the board shows you are in a room.'),
        step('3', 'Leave when you like', 'The room closes when everyone has left a while. Your own board is kept and comes back when you leave.')),
      h('p', { class: 'intro-device' }, h('span', {}, 'Rooms are optional. Boards only leave your device when you start one. Details on the privacy page.')),
      h('div', { class: 'intro-btns' },
        h('button', { class: 'btn primary', id: 'intro-start', type: 'button', onclick: () => { closeIntro(); loadLesson(LESSONS[0]); requestAnimationFrame(() => board.tidy({ merge: true })); } }, 'Start the first lesson'),
        h('button', { class: 'btn', type: 'button', onclick: closeIntro }, 'Look around')),
      h('p', { class: 'intro-foot' }, ...FOOT())],
  ];
  const paint = () => {
    const body = introEl.querySelector('.intro-body'), nav = introEl.querySelector('.intro-nav');
    body.replaceChildren(...pages[page]());
    nav.replaceChildren(
      h('button', { class: 'btn', type: 'button', disabled: page === 0 ? 'true' : null, 'aria-label': 'Previous page', onclick: () => go(page - 1) }, 'Back'),
      h('span', { class: 'intro-dots', role: 'tablist', 'aria-label': 'Pages' }, pages.map((_, i) => h('button', { class: 'intro-dot' + (i === page ? ' on' : ''), type: 'button', role: 'tab', 'aria-selected': String(i === page), 'aria-label': 'Page ' + (i + 1) + ' of ' + INTRO_PAGES, onclick: () => go(i) }))),
      h('button', { class: 'btn' + (page < INTRO_PAGES - 1 ? ' primary' : ''), type: 'button', disabled: page === INTRO_PAGES - 1 ? 'true' : null, 'aria-label': 'Next page', onclick: () => go(page + 1) }, 'Next'));
    introEl.querySelector('.intro-count').textContent = (page + 1) + ' of ' + INTRO_PAGES;
    (page === INTRO_PAGES - 1 ? introEl.querySelector('#intro-start') : nav.querySelector('.btn.primary'))?.focus();
  };
  introEl = h('div', { class: 'intro-back', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'About Patchboard', onpointerdown: (e) => { if (e.target === introEl) closeIntro(); } },
    h('div', { class: 'intro' },
      h('div', { class: 'intro-top' },
        h('h2', {}, h('b', {}, 'Patchboard')),
        h('span', { class: 'intro-count' }),
        h('button', { class: 'intro-x', type: 'button', 'aria-label': 'Close', title: 'Close', onclick: closeIntro }, '\u00d7')),
      h('div', { class: 'intro-body' }),
      h('div', { class: 'intro-nav' })));
  introKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeIntro(); } else if (e.key === 'Tab') {
    const f = [...introEl.querySelectorAll(FOCUSABLE)].filter((x) => x.getClientRects().length), at = f.indexOf(document.activeElement);
    if (f.length && (at < 0 || (e.shiftKey ? at === 0 : at === f.length - 1))) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0].focus(); }
  } else if (e.key === 'ArrowRight' && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) go(page + 1); else if (e.key === 'ArrowLeft' && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) go(page - 1); };
  document.addEventListener('keydown', introKey, true);
  document.body.append(introEl);
  paint();
}
document.querySelector('.brand')?.addEventListener('click', () => showIntro());
document.querySelector('.brand')?.setAttribute('title', 'About this site');
let introSeen = false;
try { introSeen = localStorage.getItem('pb.introSeen') === '1'; } catch { /* private mode */ }
if (!introSeen && !startHash.startsWith('#lesson=') && startHash !== '#whatsnew') showIntro();   // a link to a lesson goes straight to it

// ---------- the library: boards that ship inside the app (nothing is fetched); each is checked like a shared link and opens as a copy ----------
let library = null;
function openLibrary() {
  library = library || loadLibrary(import.meta.glob('../library/*.json', { eager: true }));
  const rows = library.entries.map((e) => {
    const out = h('div', { 'aria-live': 'polite' }), kinds = Object.entries(e.facts.types).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([t, n]) => `${n} ${MODULES[t]?.title || t}`).join(', ');
    return h('div', { class: 'lib-entry', style: 'border-top:1px solid #2a323b;padding:8px 0' },
      h('strong', {}, e.title), e.by ? h('span', { class: 'imp-hint' }, ' · ' + e.by) : null,
      h('p', { class: 'imp-hint' }, `${e.about} ${e.facts.modules} modules (${kinds}).`),
      e.issues.length ? h('p', { class: 'imp-hint', style: 'color:#ffb347' }, 'Parts that were left out: ' + e.issues.slice(0, 4).join('; ') + '.') : null, out,
      h('div', { class: 'modal-btns' },
        h('button', { class: 'btn ghost', dataset: { check: e.id }, title: 'Reads the board back into modules and plays 8 cycles of both offline to compare them', onclick: async (ev) => {
          const b = ev.currentTarget; b.disabled = true; out.textContent = engine.playing ? 'Checking (the music is playing: this can make a note late)…' : 'Checking…';
          try { const r = await evidenceFor(e.graph, { sounds: (name, bank) => soundsFor(bank || '').includes(name) }); out.replaceChildren(...r.labels.map((l) => h('div', { class: 'imp-hint' }, l.ok === true || l.ok === false ? icon(l.ok ? 'check' : 'close', 12) : '· ', ' ' + l.text))); }
          catch (err) { out.textContent = 'The check failed: ' + String((err && err.message) || err).slice(0, 120); }
          b.disabled = false;
        } }, 'Run the checks'),
        h('button', { class: 'btn', dataset: { open: e.id }, onclick: () => { closeModal(); loadGraph(e.graph, e.title); } }, 'Open a copy')));
  });
  showModal('Library of boards', h('div', {},
    h('p', { class: 'imp-hint' }, 'Boards that come with the app. Nothing is downloaded. Opening one replaces what is on the board now (you can undo). The checks say the code passes the safety check and reads back the same over 8 cycles; they say nothing about how it sounds, and sample packs a board names are only fetched if you approve them when you play.'),
    rows.length ? rows : h('p', { class: 'imp-hint' }, 'The library is empty.'),
    library.errors.length ? h('p', { class: 'imp-hint' }, 'Left out: ' + library.errors.slice(0, 3).join('; ') + '.') : null,
    h('div', { class: 'modal-btns' }, h('button', { class: 'btn ghost', onclick: closeModal }, 'Close'))));
}

// ---------- a shared link: show what it is, and open it only if the person says so ----------
async function openSharedLink(fromShort = null) {
  const frag = fromShort || location.hash; if (!frag.startsWith(SHARE_PREFIX)) return;
  const clear = () => { try { history.replaceState(null, '', fromShort || shortIdOf(location.pathname) ? '/' : location.pathname + location.search); } catch { /* ignore */ } };
  const r = await readShareFragment(frag);
  if (r.error) { clear(); return toast(r.error, [], 9000); }
  // nothing of the person's would be lost (the board is empty, or already is this board): open it without asking. The checks above already ran.
  let same = false; try { same = JSON.stringify(store.graph) === JSON.stringify(r.graph); } catch { /* ignore */ }
  if (!store.graph.nodes.length || same) { clear(); loadGraph(r.graph, 'a shared board'); return toast(same ? 'That board is already open.' : 'Opened a shared board.', [], 4000); }
  const d = describeBoard(r.graph, r.code), kinds = Object.entries(d.types).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([t, n]) => `${n} ${MODULES[t]?.title || t}`).join(', ');
  const evid = h('div', { 'aria-live': 'polite' });
  const body = h('div', {},
    h('p', { class: 'imp-hint' }, `Someone shared a board with you: ${d.modules} modules and ${d.cables} cables (${kinds}). It has not been opened. Opening it replaces what is on the board now (you can undo).`),
    h('p', { class: 'imp-hint' }, 'Checked: the file is a valid board, and the code it makes passes the same safety check as everything else here. That says nothing about how it sounds.'),
    r.issues.length ? h('p', { class: 'imp-hint' }, 'Parts that were left out: ' + r.issues.slice(0, 4).join('; ') + '.') : null,
    d.packs.length ? h('p', { class: 'imp-hint' }, 'It names sample packs (' + d.packs.join(', ') + '). Nothing is downloaded unless you approve it when you play.') : null,
    evid,
    h('div', { class: 'modal-btns' },
      h('button', { class: 'btn ghost', id: 'share-check', title: 'Reads the board back into modules and plays 8 cycles of both offline to compare them', onclick: async (e) => {
        const b = e.currentTarget; b.disabled = true; evid.textContent = engine.playing ? 'Checking (the music is playing: this can make a note late)…' : 'Checking…';
        try { const ev = await evidenceFor(r.graph, { sounds: (name, bank) => soundsFor(bank || '').includes(name) }); evid.replaceChildren(...ev.labels.map((l) => h('div', { class: 'imp-hint' }, l.ok === true || l.ok === false ? icon(l.ok ? 'check' : 'close', 12) : '· ', ' ' + l.text))); }
        catch (err) { evid.textContent = 'The check failed: ' + String((err && err.message) || err).slice(0, 120); }
        b.disabled = false;
      } }, 'Run the checks'),
      h('button', { class: 'btn', id: 'share-open', onclick: () => { clear(); closeModal(); loadGraph(r.graph, 'a shared board'); } }, 'Open it'),
      h('button', { class: 'btn ghost', id: 'share-cancel', onclick: () => { clear(); closeModal(); } }, 'Not now')));
  showModal('Open a shared board?', body);
}
// ---------- a short link (/s/<id>, D135): the board text comes from the site's server, then it is opened by the same checks and the same question as a long link ----------
async function openShortLink() {
  const id = shortIdOf(location.pathname); if (!id) return;
  const r = await loadShort(id);
  if (r.error) { try { history.replaceState(null, '', '/'); } catch { /* ignore */ } return toast(r.error, [], 9000); }
  openSharedLink(r.fragment);
}
// the dialog that makes one: it says plainly that this one is uploaded (the long link is not), and only then sends
async function shortLinkDialog() {
  const made = await makeShareFragment(store.graph);
  if (made.error) return toast(made.error, [], 9000);
  const msg = h('p', { class: 'imp-hint', role: 'alert' }), out = h('div', { 'aria-live': 'polite' });
  const go = h('button', { class: 'btn', id: 'short-go', type: 'button' }, 'Upload and make the link');
  const box = turnstileOn() ? h('div', { class: 'room-turnstile' }) : null;
  const check = box ? mountTurnstile(box, (t) => { go.disabled = !t; if (!t) msg.textContent = 'Checking that you are a person…'; else if (msg.textContent.startsWith('Checking')) msg.textContent = ''; }) : null;
  if (check) { go.disabled = true; msg.textContent = 'Checking that you are a person…'; check.failed().then((bad) => { if (bad) msg.textContent = 'The check that you are a person could not load. Check the connection and reload the page.'; }); }
  let busy = false;
  go.addEventListener('click', async () => {
    if (busy || (check && !check.token())) return;
    busy = true; go.disabled = true; msg.textContent = 'Making the link…';
    const r = await makeShort(made.fragment, { origin: location.origin, token: check ? check.token() : '' });
    if (check) check.reset();
    busy = false;
    if (r.error) { msg.textContent = r.error; go.disabled = !!check; return; }
    if (check) check.remove();
    msg.textContent = '';
    let copied = false; try { await navigator.clipboard.writeText(r.url); copied = true; } catch { /* the link is shown below to copy by hand */ }
    const field = h('input', { class: 'txt', type: 'text', readonly: 'readonly', value: r.url, 'aria-label': 'The short link', onfocus: (e) => e.target.select() });
    out.replaceChildren(h('p', { class: 'imp-hint' }, copied ? 'Link copied:' : 'Select and copy this link:'), field);
    go.hidden = true; field.select();
  });
  showModal('Make a short link', h('div', {},
    h('p', { class: 'imp-hint' }, 'This uploads your board to this site\'s server, so a short address can open it. The long share link does not upload anything.'),
    h('p', { class: 'imp-hint' }, 'Anyone who has the short link can open the board as a copy. It holds only the board: not your settings, saved boards, keys or sample files. Do not use it for anything private.'),
    h('p', { class: 'imp-hint' }, 'The same board always gets the same link. The site\'s owner can remove a link. Links are kept until then.'),
    ...(box ? [box] : []), msg, out,
    h('div', { class: 'modal-btns' }, go, h('button', { class: 'btn ghost', type: 'button', onclick: () => { if (check) check.remove(); closeModal(); } }, 'Close'))));
}
openSharedLink();
openShortLink();
window.addEventListener('hashchange', () => openSharedLink());   // a share link pasted into a tab that is already open (it does nothing for other addresses)
// ---------- a link to a lesson (#lesson=<id>): open it, asking first when there is a board of the person's own on the screen ----------
function openLessonLink(atStart) {
  const hash = atStart ? startHash : location.hash;
  if (!hash.startsWith('#lesson=')) return;
  const l = lessonFromHash(hash);
  let mine = false; try { mine = !!l && localStorage.getItem('pb.lesson') === l.id; } catch { /* ignore */ }
  try { history.replaceState(null, '', location.pathname + location.search); } catch { /* ignore */ }
  if (!l) return toast('That lesson link does not match a lesson here. Open Learn to see the lessons.', [], 8000);
  if (mine && store.graph.nodes.length) return lessonAddress(l.id);   // a reload or the same link again: this lesson is already open (the person's changes to it are kept)
  if (atStart && firstLesson) return loadLesson(l);   // nothing of the person's own is open yet
  if (!store.graph.nodes.length) return loadLesson(l);
  showModal('Open this lesson?', h('div', {},
    h('p', { class: 'imp-hint' }, `${l.title}. Opening it replaces what is on the board now (you can undo).`),
    h('div', { class: 'modal-btns' },
      h('button', { class: 'btn', id: 'lesson-open', onclick: () => { closeModal(); loadLesson(l); } }, 'Open it'),
      h('button', { class: 'btn ghost', id: 'lesson-cancel', onclick: closeModal }, 'Not now'))));
}
openLessonLink(true);
window.addEventListener('hashchange', () => openLessonLink(false));   // a link pasted into a tab that is already open
// a link to the release notes (#whatsnew): opens the What's new window, so the notes can be sent to someone
function openWhatsNewLink(atStart) {
  if ((atStart ? startHash : location.hash) !== '#whatsnew') return;
  try { history.replaceState(null, '', location.pathname + location.search); } catch { /* ignore */ }
  openWhatsNew();
}
openWhatsNewLink(true);
window.addEventListener('hashchange', () => openWhatsNewLink(false));
window.addEventListener('resize', () => board.drawCables());
// the lesson text sits in the code column: under the code on a wide screen, at the top of the code sheet on a phone (so it is gone when the sheet is closed)
function placeLearn() {
  if (isNarrow()) codeCol.insertBefore(learnEl, codeHost);
  else codeCol.insertBefore(learnEl, issuesEl);
}
narrowQuery.addEventListener('change', () => {
  placeLearn();
  setCodeShown(isNarrow() ? false : localStorage.getItem('pb.codeShown') !== '0');   // a phone starts with the code closed; a wide screen goes back to what was chosen
  requestAnimationFrame(() => board.fit());
});
placeLearn();
