// CodeMirror view of the compiled Strudel code. The patch stays the source of truth, so the text is locked except for the numbers that come
// from a knob: click one, type, press Enter and the module's knob takes the value (Escape cancels; up and down arrows nudge it).
// Choices (a sound name, a bank, a filter type ...) are marked too: click one and the owner of the code opens a picker or menu (onChoice).
// Also:
//  - plain-English annotations at line ends (toggle-able, not part of the document)
//  - hover marks (module <-> code), and "playing now" marks driven by real event locations
import { EditorState, StateEffect, StateField, Annotation } from '@codemirror/state';
import { EditorView, Decoration, WidgetType } from '@codemirror/view';
import { javascript } from '@codemirror/lang-javascript';
import { syntaxHighlighting, HighlightStyle } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';

const programmatic = Annotation.define();   // a change we make ourselves (a new compile), as opposed to the person typing
const setModel = StateEffect.define();   // { lines, showNotes, segments, hover }
const setPlaying = StateEffect.define(); // Map<string,{from,to,n}>

import { editableNumbers } from './codenums.js';
export { editableNumbers };

class NoteWidget extends WidgetType {
  constructor(text, node, key, full = '') { super(); this.text = text; this.node = node; this.key = key; this.full = full; }
  eq(o) { return o.text === this.text && o.node === this.node && o.full === this.full; }
  toDOM(view) {
    const el = document.createElement('span');
    el.className = 'cm-note';
    el.textContent = this.text;
    el.dataset.node = this.node || '';
    el.dataset.key = this.key || '';
    if (this.full) {   // part of this line was explained further up: a "?" button writes it all out again, by click, tap or keyboard
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'cm-again';
      more.textContent = '?';
      more.title = this.full;
      more.setAttribute('aria-label', 'Explain this line');
      more.setAttribute('aria-expanded', 'false');
      more.addEventListener('click', () => {
        const open = more.getAttribute('aria-expanded') !== 'true';
        more.setAttribute('aria-expanded', String(open));
        text.textContent = open ? this.full : this.text;
        view.requestMeasure();
      });
      const text = document.createElement('span');
      text.textContent = this.text;
      el.replaceChildren(text, more);
    }
    return el;
  }
  ignoreEvent(e) { return !!e.target.closest?.('.cm-again'); }
}

// two explanations that differ only in the names and numbers they quote are the same explanation
const noteKind = (text) => String(text).replace(/"[^"]*"/g, '"…"').replace(/\d+(\.\d+)?/g, '#');

const highlight = HighlightStyle.define([
  { tag: t.string, color: 'var(--c-str)' },
  { tag: t.number, color: 'var(--c-num)' },
  { tag: t.propertyName, color: 'var(--c-prop)' },
  { tag: [t.function(t.variableName), t.variableName], color: 'var(--c-fn)' },
  { tag: t.comment, color: 'var(--c-dim)', fontStyle: 'italic' },
  { tag: [t.punctuation, t.bracket, t.operator], color: 'var(--c-punct)' },
  { tag: t.labelName, color: 'var(--c-label)' },
]);

let freeMode = false;   // set by createCodePanel: in free mode the person's own typing makes the highlights stale at once (they are positions in the board's code, not in theirs)
const STALE = { lines: [], segments: [], editable: [], choices: [], hover: null };
const field = StateField.define({
  create: () => ({ model: { lines: [], showNotes: true, segments: [], hover: null, editable: [], choices: [] }, playing: new Map(), deco: Decoration.none }),
  update(v, tr) {
    let { model, playing } = v;
    let dirty = tr.docChanged;
    if (freeMode && tr.docChanged && !tr.annotation(programmatic) && !tr.effects.some((e) => e.is(setModel))) model = { ...model, ...STALE };
    for (const e of tr.effects) {
      if (e.is(setModel)) { model = { ...model, ...e.value }; dirty = true; }
      if (e.is(setPlaying)) { playing = e.value; dirty = true; }
    }
    if (!dirty) return v;
    const r = [];
    const docLen = tr.state.doc.length;
    if (model.hover) {
      for (const s of model.segments) {
        if (s.node !== model.hover.node) continue;
        const key = model.hover.key;
        r.push(Decoration.mark({ class: key && s.key === key ? 'cm-hover-key' : 'cm-hover-node' }).range(s.from, s.to));
      }
    }
    for (const [, p] of playing) if (p.to <= docLen && p.from < p.to) r.push(Decoration.mark({ class: 'cm-play' }).range(p.from, p.to));
    for (const c of model.choices || []) if (c.to <= docLen && c.from < c.to) r.push(Decoration.mark({ class: 'cm-choice', attributes: { title: 'Click to choose something else' } }).range(c.from, c.to));
    for (const e of model.editable || []) if (e.to <= docLen && e.from < e.to) r.push(Decoration.mark({ class: 'cm-editnum', attributes: { title: 'Click to edit this number. Enter applies it, Esc cancels, up and down arrows nudge it.' } }).range(e.from, e.to));
    if (model.showNotes) {
      const said = new Set();   // each explanation is written out once; a later line that only repeats shows a "?" that holds it
      for (const l of model.lines) {
        if (!l.notes.length || l.to > docLen) continue;
        const fresh = l.notes.filter((n) => { const k = noteKind(n.text); if (said.has(k)) return false; said.add(k); return true; });
        const full = fresh.length === l.notes.length ? '' : l.notes.map((n) => n.text).join('\n\n');
        const first = fresh[0] || l.notes[0];
        r.push(Decoration.widget({ widget: new NoteWidget(fresh.map((n) => n.text).join('  ·  '), first.node, first.key, full), side: 1 }).range(l.to));
      }
    }
    return { model, playing, deco: Decoration.set(r, true) };
  },
  provide: (f) => EditorView.decorations.from(f, (v) => v.deco),
});

export function createCodePanel(parent, { onHover, onEdit, onNudge, choicesOf, onChoice, isFree = () => false, onText }) {
  let pending = null;          // the number being typed: { from, to, seg, call } (positions follow the typing)
  let idle = null, queued = null, lastEdit = null, typing = null;
  const flushText = () => { clearTimeout(typing); typing = null; onText?.(view.state.doc.toString()); };
  let current = { code: '', segments: [], lines: [] }, currentShow = true;
  const choiceAt = (state, pos) => state.field(field).model.choices.find((c) => pos >= c.from && pos <= c.to) || null;
  const openChoice = (v, c) => { const a = v.coordsAtPos(c.from), b = v.coordsAtPos(c.to) || a; if (a) onChoice?.(c, { left: a.left, right: b.right, top: a.top, bottom: a.bottom }); };
  const rangeAt = (state, pos) => state.field(field).model.editable.find((r) => pos >= r.from && pos <= r.to) || null;
  // the text stays locked except inside an editable number, and only digits, a minus sign and a point can go there
  const guard = EditorState.transactionFilter.of((tr) => {
    if (!tr.docChanged || tr.annotation(programmatic) || isFree()) return tr;
    const ranges = pending ? [pending] : tr.startState.field(field).model.editable;
    let hit = null, ok = true;
    tr.changes.iterChanges((fromA, toA, fromB, toB, ins) => {
      const r = ranges.find((q) => fromA >= q.from && toA <= q.to);
      if (!r || !/^[0-9.\-]*$/.test(ins.toString())) ok = false; else hit = r;
    });
    if (!ok || !hit) return [];
    pending = { seg: hit.seg, call: hit.call, from: tr.changes.mapPos(hit.from, -1), to: tr.changes.mapPos(hit.to, 1) };
    return tr;
  });
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: '',
      extensions: [
        javascript(), syntaxHighlighting(highlight), field,
        guard,
        EditorView.contentAttributes.of({ 'aria-label': 'Strudel code. You can type anywhere; the board follows what you write.', spellcheck: 'false', inputmode: isFree() ? 'text' : 'decimal', enterkeyhint: 'done' }),   // the only thing that can be typed is a number: phones show the number pad
        EditorView.updateListener.of((u) => {
          if (u.docChanged && isFree() && !u.transactions.some((t) => t.annotation(programmatic))) { clearTimeout(typing); typing = setTimeout(flushText, 600); return; }
          if (u.docChanged && pending && !u.transactions.some((t) => t.annotation(programmatic))) { clearTimeout(idle); idle = setTimeout(commit, 900); }
        }),
        EditorView.lineWrapping,
        EditorView.domEventHandlers({
          pointerdown(e, v) {
            if (isFree()) return false;
            // a number pad has no minus sign: a number that is already negative gets the full keyboard instead
            const pos = v.posAtCoords({ x: e.clientX, y: e.clientY });
            const r = pos == null ? null : rangeAt(v.state, pos);
            v.contentDOM.setAttribute('inputmode', r && /^-/.test(v.state.sliceDoc(r.from, r.to)) ? 'text' : 'decimal');
            return false;
          },
          mousemove(e, v) {
            const w = e.target.closest?.('.cm-note');
            if (w) return onHover?.(w.dataset.node ? { node: w.dataset.node, key: w.dataset.key || null } : null);
            const pos = v.posAtCoords({ x: e.clientX, y: e.clientY });
            if (pos == null) return onHover?.(null);
            const { segments } = v.state.field(field).model;
            let best = null;
            for (const s of segments) if (pos >= s.from && pos <= s.to && (!best || s.to - s.from < best.to - best.from)) best = s;
            onHover?.(best ? { node: best.node, key: best.key || null } : null);
          },
          mouseleave() { onHover?.(null); },
          click(e, v) {   // a click in an editable number selects all of it, so typing replaces it
            lastEdit = null;
            const pos = v.posAtCoords({ x: e.clientX, y: e.clientY });
            const ch = pos == null || pending ? null : choiceAt(v.state, pos);
            if (ch) { openChoice(v, ch); return true; }
            const r = pos == null ? null : rangeAt(v.state, pos);
            if (r && !pending && !isFree()) v.dispatch({ selection: { anchor: r.from, head: r.to }, annotations: programmatic.of(true) });
            return false;
          },
          blur() { if (typing) flushText(); commit(); lastEdit = null; },
          keydown(e, v) {
            const mod = e.metaKey || e.ctrlKey;
            if (isFree()) return false;   // free typing: Enter, arrows and Escape do what they do in any editor
            if (mod && e.key.toLowerCase() === 'z' && pending) { e.preventDefault(); e.stopPropagation(); pending = null; clearTimeout(idle); revert(); return true; }
            if (e.key === 'Enter') {
              e.preventDefault();
              if (!pending) { const ch = choiceAt(v.state, v.state.selection.main.head); if (ch) { openChoice(v, ch); return true; } }   // Enter on a choice opens it, like a click
              commit(); return true;
            }
            if (e.key === 'Escape') { if (pending) { pending = null; clearTimeout(idle); revert(); } return true; }
            if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !mod) {
              if (pending) { e.preventDefault(); commit(); return true; }
              const r = rangeAt(v.state, v.state.selection.main.head);
              if (!r) return false;
              e.preventDefault();
              lastEdit = { node: r.seg.node, key: r.seg.key, step: r.seg.step };
              onNudge?.({ seg: r.seg, call: r.call, dir: e.key === 'ArrowUp' ? 1 : -1, big: e.shiftKey });
              return true;
            }
            return false;
          },
        }),
      ],
    }),
  });

  let playing = new Map();
  const timers = new Set();

  const apply = (res, showNotes) => {
    current = res; currentShow = showNotes;
    const editable = editableNumbers(res), choices = choicesOf ? choicesOf(res) : [];
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: res.code },
      effects: setModel.of({ lines: res.lines, segments: res.segments, showNotes, editable, choices }),
      annotations: programmatic.of(true),
    });
    // after a nudge or an Enter the text was rewritten: put the caret back at the end of the same number
    if (lastEdit && view.hasFocus) {
      const r = editable.find((q) => q.seg.node === lastEdit.node && q.seg.key === lastEdit.key && q.seg.step === lastEdit.step);
      if (r) view.dispatch({ selection: { anchor: r.to }, annotations: programmatic.of(true) });
    }
  };
  function revert() { const q = queued; queued = null; apply(q ? q[0] : current, q ? q[1] : currentShow); }
  function commit() {
    clearTimeout(idle);
    if (!pending) return;
    const p = pending; pending = null;
    const text = view.state.doc.sliceString(p.from, p.to).trim(), fr = /^(\d+)\/(\d+)$/.exec(text), v = fr ? (Number(fr[2]) ? Number(fr[1]) / Number(fr[2]) : NaN) : Number(text);
    if (!(fr || /^-?(\d+\.?\d*|\.\d+)$/.test(text)) || !Number.isFinite(v)) return revert();
    lastEdit = { node: p.seg.node, key: p.seg.key, step: p.seg.step };
    queued = null;
    onEdit?.({ seg: p.seg, call: p.call, value: v });
    if (!aligned()) revert();   // nothing changed in the patch (same value, or clamped back): show the real code again
  }

  freeMode = isFree();
  parent.classList.toggle('free', freeMode);
  // the empty space under the last line is not part of the text area: a click there starts typing at the end, like any editor
  parent.addEventListener('mousedown', (e) => {
    if (!isFree() || (e.target !== view.dom && e.target !== parent)) return;
    e.preventDefault(); view.focus(); view.dispatch({ selection: { anchor: view.state.doc.length }, scrollIntoView: true });
  });
  const stale = () => view.state.doc.toString() !== current.code;
  // the board's code with only comment lines after it (what an import left out, or a note of the person's own): every position still holds
  const aligned = () => { const t = view.state.doc.toString(); return t.startsWith(current.code) && /^(?:\s*\/\/[^\n\r\u2028\u2029]*)*\s*$/.test(t.slice(current.code.length)); };
  return {
    view,
    // the board's code changed but the person's own text stays: only the highlight model is refreshed (and switched off while the texts differ)
    sync(res, showNotes) {
      current = res; currentShow = showNotes;
      const same = aligned();
      view.dispatch({ effects: setModel.of(same ? { lines: res.lines, segments: res.segments, showNotes, editable: editableNumbers(res), choices: choicesOf ? choicesOf(res) : [] } : { ...STALE, showNotes }), annotations: programmatic.of(true) });
    },
    // put a new text in the editor as one small change, so the caret and the scroll position stay where they are
    patch(text) {
      const cur = view.state.doc.toString();
      if (cur === text) return;
      let a = 0; const max = Math.min(cur.length, text.length);
      while (a < max && cur[a] === text[a]) a++;
      let z = 0; while (z < max - a && cur[cur.length - 1 - z] === text[text.length - 1 - z]) z++;
      view.dispatch({ changes: { from: a, to: cur.length - z, insert: text.slice(a, text.length - z) }, annotations: programmatic.of(true) });
    },
    get diverged() { return stale(); },
    get aligned() { return aligned(); },
    setFree(on) { freeMode = on; parent.classList.toggle('free', on); view.contentDOM.setAttribute('inputmode', on ? 'text' : 'decimal'); },
    flushText,
    setCompiled(res, showNotes) {
      if (pending) { queued = [res, showNotes]; current = res; currentShow = showNotes; return; }   // do not rewrite the text under someone's fingers
      apply(res, showNotes);
    },
    setShowNotes(showNotes) { currentShow = showNotes; view.dispatch({ effects: setModel.of({ showNotes }) }); },
    setHover(hover) { view.dispatch({ effects: setModel.of({ hover }) }); },
    // light up code ranges for the length of an event
    flash(ranges, ms) {
      const keys = ranges.map((r) => `${r.start}-${r.end}`);
      keys.forEach((k, i) => {
        const cur = playing.get(k);
        playing.set(k, { from: ranges[i].start, to: ranges[i].end, n: (cur?.n || 0) + 1 });
      });
      view.dispatch({ effects: setPlaying.of(new Map(playing)) });
      const id = setTimeout(() => {
        timers.delete(id);
        keys.forEach((k) => {
          const cur = playing.get(k);
          if (!cur) return;
          if (cur.n <= 1) playing.delete(k); else cur.n--;
        });
        view.dispatch({ effects: setPlaying.of(new Map(playing)) });
      }, ms);
      timers.add(id);
    },
    clearFlashes() { timers.forEach(clearTimeout); timers.clear(); playing = new Map(); view.dispatch({ effects: setPlaying.of(playing) }); },
    get code() { return view.state.doc.toString(); },
  };
}
