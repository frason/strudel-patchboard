// Evidence labels for a board: facts that were checked, each saying exactly what was checked. None of them is a promise about how a board sounds.
//   guard    the code it makes passes the safety check (guard.js)
//   readback the code, read back into modules and written again, plays the same attacks (start, slot, every control) over N cycles on this engine (importer round trip; a finite replay, not a proof for every cycle)
// Samples that must exist and a listening check are NOT done here; the labels say so. Needs the offline query (snapshot.js), so it works in the browser and in the tests.
import { compile } from './compile.js';
import { guardCode } from './guard.js';
import { importStrudel } from './importer.js';
import { queryEvents, midiOf } from './snapshot.js';
import { onsets, ENGINE_ID } from './events.js';

// every attack, compared in full: when it starts and how long its slot is (exact fractions), and EVERY control it resolved (numbers to nine places, text and booleans as they are). A pitch is compared as written, never rounded to a semitone.
const spell = (k, v) => (k === 'note' && typeof v === 'string' && midiOf(v) !== null ? midiOf(v) : v);   // eb2 and d#2 are the same pitch; a pitch is otherwise compared exactly, never rounded
const val = (v) => (typeof v === 'number' ? String(Math.round(v * 1e9) / 1e9) : JSON.stringify(v));
const sig = (rec) => onsets(rec).map((e) => `${e.at[0]}/${e.at[1]}|${e.dur[0]}/${e.dur[1]}|${Object.keys(e.controls).sort().map((k) => k + '=' + val(spell(k, e.controls[k]))).join(',')}`).sort().join('\n');
// the first place two records differ, in words: a record difference is not always an audible one (an explicit gain(1) that the importer drops resolves to a different control set, not a different sound)
function firstDiff(a, b) {
  const A = sig(a).split('\n'), B = sig(b).split('\n');
  for (let i = 0; i < Math.max(A.length, B.length); i++) {
    if (A[i] === B[i]) continue;
    const [pa, pb] = [A[i], B[i]].map((l) => (l === undefined ? null : l.split('|'))); if (!pa || !pb) return `one has ${pa ? 'an attack at ' + pa[0] : 'an extra attack at ' + pb[0]} that the other does not`;
    if (pa[0] !== pb[0]) return `an attack starts at ${pa[0]} in one and ${pb[0]} in the other`;
    if (pa[1] !== pb[1]) return `the slot of the attack at ${pa[0]} is ${pa[1]} in one and ${pb[1]} in the other`;
    const ca = new Map(pa.slice(2).join('|').split(',').map((x) => x.split(/=(.*)/s))), cb = new Map(pb.slice(2).join('|').split(',').map((x) => x.split(/=(.*)/s)));
    for (const k of new Set([...ca.keys(), ...cb.keys()])) if (ca.get(k) !== cb.get(k)) return `at ${pa[0]}, ${k} is ${ca.has(k) ? ca.get(k) : 'not set'} in one and ${cb.has(k) ? cb.get(k) : 'not set'} in the other`;
  }
  return null;
}
const quiet = (rec) => rec.warnings.length === 0;   // a record that was cut, folded or left things out is not a full-fidelity comparison
export async function evidenceFor(graph, { cycles = 8, sounds = () => true } = {}) {
  const labels = [], made = compile(graph), code = made.code, bad = guardCode(made.run);
  if (made.refused) return { labels: [{ id: 'guard', ok: false, text: 'The board cannot be written safely: ' + (made.issues[0]?.msg || 'too large') }], ok: false };
  labels.push(bad ? { id: 'guard', ok: false, text: 'The code the app runs is refused by the safety check: ' + bad } : { id: 'guard', ok: true, text: 'The code the app runs passes the safety check.' });
  if (bad) return { labels, ok: false };
  if (made.issues && made.issues.length) labels.push({ id: 'left-out', ok: false, text: `The compiler left ${made.issues.length} part${made.issues.length === 1 ? '' : 's'} of the board out (${made.issues.slice(0, 2).map((i) => i.msg).join('; ')}), so the checks below describe only the code that was kept, not the whole board.` });
  try {
    const imp = importStrudel(code, { sounds });
    if (imp.error || !imp.graph) { labels.push({ id: 'readback', ok: false, text: 'The code could not be read back into modules: ' + (imp.error || 'unknown') }); return { labels, ok: false }; }
    const again = compile(imp.graph).run;
    const a = await queryEvents(made.run, { from: 0, to: cycles }), b = await queryEvents(again, { from: 0, to: cycles }), n = onsets(a).length;
    const same = sig(a) === sig(b) && quiet(a) && quiet(b);
    const eq = sig(a) === sig(b), cut = !(quiet(a) && quiet(b)), fd = eq ? null : firstDiff(a, b);
    labels.push({ id: 'readback', ok: same, equal: eq, warnings: [...new Set([...a.warnings, ...b.warnings])], text: same ? `Read back into modules and written again, it plays the same ${n} attacks over ${cycles} cycles (${ENGINE_ID}): same start, same slot and the same value for every control it sets. That is a replay of those cycles, not a proof for every cycle.` : eq ? `Read back into modules and written again, the ${n} attacks over ${cycles} cycles match, but the read ${cut ? 'folded or left out some events (' + [...new Set([...a.warnings, ...b.warnings])].slice(0, 2).join('; ') + ')' : 'was cut'}, so it is not a full comparison.` : `Read back into modules and written again, it gives a different event record over ${cycles} cycles (${n} attacks before, ${onsets(b).length} after; first difference: ${fd}${cut ? '; the read was also cut or left things out, so it cannot show they are equal' : ''}). A different record is not always a different sound: a control the importer drops because it is the default shows up here.` });
    if (imp.report && imp.report.skipped && imp.report.skipped.length) labels.push({ id: 'skipped', ok: false, text: `${imp.report.skipped.length} part${imp.report.skipped.length === 1 ? '' : 's'} of the code could not be turned into modules.` });
  } catch (e) { labels.push({ id: 'readback', ok: false, text: 'The read-back check failed: ' + String((e && e.message) || e).slice(0, 120) }); }
  labels.push({ id: 'not-checked', ok: null, text: 'Not checked: that the sample files exist and download, and how it sounds.' });
  return { labels, ok: labels.every((l) => l.ok !== false) };
}
