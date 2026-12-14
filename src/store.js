// Single source of truth + undo/redo + autosave + named saves + history snapshots (all localStorage, all JSON).
import { clone, normalize, validateShape, emptyGraph } from './graph.js';

const K = { auto: 'pb.autosave', prev: 'pb.previousSession', hist: 'pb.history', saves: 'pb.saves', personal: 'pb.roomPersonal' };
const lsGet = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };

export const storage = {
  // capture the previous session BEFORE the first autosave of this one overwrites it
  capturePrevious() {
    const a = localStorage.getItem(K.auto);
    if (a) { try { localStorage.setItem(K.prev, a); } catch {} }
  },
  previous: () => lsGet(K.prev),
  autosaved: () => lsGet(K.auto),
  saves: () => lsGet(K.saves) || {},
  putSave(name, graph) { const s = storage.saves(); s[name] = { t: Date.now(), graph }; return lsSet(K.saves, s); },
  deleteSave(name) { const s = storage.saves(); const old = s[name]; delete s[name]; lsSet(K.saves, s); return old; },
  restoreSave(name, entry) { const s = storage.saves(); s[name] = entry; lsSet(K.saves, s); },
  history: () => lsGet(K.hist) || [],
  // the person's own board, kept on its own when they join a room (0019 F5): not part of the undo stack, the autosave or the history
  personal: () => lsGet(K.personal),
  putPersonal(graph) { return lsSet(K.personal, graph); },
  clearPersonal() { try { localStorage.removeItem(K.personal); } catch { /* ignore */ } },
};

export function createStore(initial) {
  let graph = initial;
  let undo = [], redo = [];   // { json, tag }
  let dragging = null;   // set while a pointer is dragging something: the whole drag is one undo step, however many settings it moves
  let tag = null;   // a name that belongs to the board on screen and travels with it through undo and redo (the id of the lesson it is)
  let lastKey = null, lastAt = 0;
  let fresh = false;   // true from a replace() until the next change: the automatic tidy after a load can join that one undo step
  const subs = new Set();
  let autosaveTimer = null, lastSnapshotAt = 0, lastSnapshot = '';
  const saveSubs = new Set();   // told after every autosave whether it worked (the browser's storage can be full or blocked)

  const emit = (meta = {}) => subs.forEach((f) => f(graph, meta));

  let held = false;   // while in somebody else's room the autosave and snapshots are held: a reload brings back the person's own board
  function scheduleSave() {
    clearTimeout(autosaveTimer);
    if (held) return;
    autosaveTimer = setTimeout(() => {
      const json = JSON.stringify(graph);
      const saved = lsSet(K.auto, graph);
      saveSubs.forEach((f) => { try { f(saved); } catch { /* ignore */ } });
      const now = Date.now();
      if (json !== lastSnapshot && now - lastSnapshotAt > 4000) {
        const h = storage.history();
        h.unshift({ t: now, graph });
        lsSet(K.hist, h.slice(0, 25));
        lastSnapshot = json; lastSnapshotAt = now;
      }
    }, 350);
  }

  const store = {
    get graph() { return graph; },
    get canUndo() { return undo.length > 0; },
    get canRedo() { return redo.length > 0; },
    get tag() { return tag; },
    setTag(t) { tag = t || null; },
    subscribe(f) { subs.add(f); return () => subs.delete(f); },
    onSave(f) { saveSubs.add(f); return () => saveSubs.delete(f); },
    // mutate a draft copy; coalesce lets a knob drag or node drag count as one undo step
    update(fn, { coalesce = null, label = '' } = {}) {
      const draft = clone(graph);
      fn(draft);
      const removed = normalize(draft);
      if (JSON.stringify(draft) === JSON.stringify(graph)) return removed;
      const now = Date.now();
      fresh = false;
      if (dragging ? !dragging.stepped : !(coalesce && coalesce === lastKey && now - lastAt < 700)) {
        undo.push({ json: JSON.stringify(graph), tag });
        if (undo.length > 200) undo.shift();
      }
      if (dragging) dragging.stepped = true;
      lastKey = dragging ? null : coalesce; lastAt = now;
      redo = [];
      graph = draft;
      emit({ label, removed, coalesce });
      scheduleSave();
      return removed;
    },
    // call on pointerdown of a handle that changes more than one setting; it ends by itself when the pointer is let go (the handle may be redrawn mid-drag, so this does not rely on it)
    gesture() {
      const mine = dragging = { stepped: false };
      const end = () => { if (dragging === mine) dragging = null; for (const t of ['pointerup', 'pointercancel', 'blur']) globalThis.removeEventListener?.(t, end); };
      for (const t of ['pointerup', 'pointercancel', 'blur']) globalThis.addEventListener?.(t, end);
      return end;
    },
    // change the patch as part of the step just taken (e.g. the automatic tidy right after a load): no extra undo step.
    // Anything else in between, and it falls back to an ordinary update.
    amend(fn, { label = '' } = {}) {
      if (!fresh) return store.update(fn, { label });
      const draft = clone(graph);
      fn(draft);
      const removed = normalize(draft);
      if (JSON.stringify(draft) === JSON.stringify(graph)) return removed;
      graph = draft;
      emit({ label, removed });
      scheduleSave();
      return removed;
    },
    // a room hands the screen its board (the confirmed board with my pending changes on top): no undo step, and the listeners are told it did not come from me
    sync(next, label = 'room') {
      graph = clone(next); lastKey = null; fresh = false;
      emit({ label, remote: true });
      scheduleSave();
    },
    // replace the whole patch (load / import / starter): one undoable step
    replace(next, label = '') {
      const g = validateShape(clone(next));
      normalize(g);
      undo.push({ json: JSON.stringify(graph), tag }); tag = null;
      redo = []; lastKey = null; fresh = true;
      graph = g;
      emit({ label, replaced: true });
      scheduleSave();
    },
    undo() {
      if (!undo.length) return false;
      redo.push({ json: JSON.stringify(graph), tag });
      const back = undo.pop(); graph = JSON.parse(back.json); tag = back.tag; lastKey = null; fresh = false;
      emit({ label: 'undo', replaced: true }); scheduleSave();
      return true;
    },
    redo() {
      if (!redo.length) return false;
      undo.push({ json: JSON.stringify(graph), tag });
      const on = redo.pop(); graph = JSON.parse(on.json); tag = on.tag; lastKey = null; fresh = false;
      emit({ label: 'redo', replaced: true }); scheduleSave();
      return true;
    },
    flush() { clearTimeout(autosaveTimer); if (!held) lsSet(K.auto, graph); },
    holdSaves(on) { held = !!on; if (!held) scheduleSave(); },
  };
  return store;
}

export { emptyGraph };
