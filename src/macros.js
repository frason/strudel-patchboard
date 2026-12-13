// Simple helpers written in a song, written out where they are used (roadmap K, step M1; decision D96).
//
// Real songs often define their own helpers:
//     register('withAsdr', (a, d, s, r, pat) => pat.attack(a).decay(d).sustain(s).release(r))
//     let chordSynth = (notes, wave) => n(notes).scale("C:minor").s(wave).lpf(1200)
// This runs before the importer reads the code. It finds the helpers it can expand, replaces each use by the helper's body with the arguments put
// in, and blanks out the definitions. What comes out is ordinary Strudel with no function definitions, so the importer and the guard see the same kind of
// code they always did. Nothing here runs the song: it only moves text around. D2 (no script mode) is unchanged.
//
// Only the plainest helpers are expanded: an arrow function with plain parameter names and one expression for a body, made of calls, method calls,
// names, numbers, text, lists, a minus sign, + - * / and inner arrow functions. A default argument, ??, ||, a condition (? :), an object, a lookup
// (a[0]), a spread, a block body, a comment inside the body, a helper that calls itself, and a pattern used twice are refused, with the reason.
// Every line stays on its own line number: definitions become blank lines, and a body is written on one line.
import { parse } from 'acorn';

const MAX_PASSES = 4, MAX_USES = 300, MAX_DEFS = 60, MAX_GROWTH = 80_000;
const NAME = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const RESERVED = new Set(['acidenv']);   // the importer already knows this one by its shape

const kids = (n) => { const out = []; for (const k of Object.keys(n)) { if (k === 'loc') continue; const v = n[k]; if (Array.isArray(v)) { for (const x of v) if (x && typeof x.type === 'string') out.push(x); } else if (v && typeof v.type === 'string') out.push(v); } return out; };

// why a body cannot be expanded, or null when it can. `bound` holds the names that belong to inner arrow functions.
function refuse(n, bound) {
  switch (n.type) {
    case 'Identifier': return null;
    case 'Literal': return n.regex ? 'a regular expression' : n.bigint ? 'a big number' : null;
    case 'TemplateLiteral': return n.expressions.length ? 'text with ${...} in it' : null;
    case 'ArrayExpression': for (const e of n.elements) { if (!e) return 'a list with a gap'; if (e.type === 'SpreadElement') return 'a spread (...)'; const w = refuse(e, bound); if (w) return w; } return null;
    case 'UnaryExpression': return n.operator === '-' || n.operator === '+' ? refuse(n.argument, bound) : `the "${n.operator}" operator`;
    case 'BinaryExpression': return '+-*/'.includes(n.operator) && n.operator.length === 1 ? refuse(n.left, bound) || refuse(n.right, bound) : `the "${n.operator}" operator`;
    case 'MemberExpression': return n.computed ? 'a lookup like a[0]' : n.optional ? 'an optional ?. lookup' : refuse(n.object, bound);
    case 'CallExpression': {
      if (n.optional) return 'an optional call';
      const w = refuse(n.callee, bound); if (w) return w;
      for (const a of n.arguments) { if (a.type === 'SpreadElement') return 'a spread (...)'; const x = refuse(a, bound); if (x) return x; }
      return null;
    }
    case 'ArrowFunctionExpression': {
      if (n.async || n.generator) return 'an async function';
      if (n.params.some((p) => p.type !== 'Identifier')) return 'a default argument or destructuring';
      if (n.body.type === 'BlockStatement') return 'a function with a block body';
      return refuse(n.body, bound);
    }
    case 'ConditionalExpression': return 'a condition (? :)';
    case 'LogicalExpression': return `the "${n.operator}" operator`;
    case 'ObjectExpression': return 'an object ({ ... })';
    case 'SpreadElement': return 'a spread (...)';
    case 'AssignmentExpression': case 'UpdateExpression': return 'an assignment';
    case 'AwaitExpression': return 'await';
    case 'SequenceExpression': return 'a comma expression';
    default: return `a ${n.type.replace(/Expression$/, '').toLowerCase()}`;
  }
}

// the names a body calls (to find a helper that reaches itself)
function called(n, out) { if (n.type === 'CallExpression') { if (n.callee.type === 'Identifier') out.add(n.callee.name); else if (n.callee.type === 'MemberExpression' && !n.callee.computed) out.add(n.callee.property.name); } for (const k of kids(n)) called(k, out); return out; }

// every reference to one of `names` in a body, with its position (not a property name, not shadowed by an inner function's own parameter)
function refs(n, names, shadow, out, parent = null) {
  if (n.type === 'Identifier') { if (names.has(n.name) && !shadow.has(n.name) && !(parent && parent.type === 'MemberExpression' && parent.property === n && !parent.computed)) out.push(n); return out; }
  let sh = shadow;
  if (n.type === 'ArrowFunctionExpression') sh = new Set([...shadow, ...n.params.map((p) => p.name)]);
  for (const k of kids(n)) refs(k, names, sh, out, n);
  return out;
}

// the names a piece of code uses that it does not bind itself (not property names)
function free(n, shadow = new Set(), out = new Set(), parent = null) {
  if (n.type === 'Identifier') { if (!shadow.has(n.name) && !(parent && parent.type === 'MemberExpression' && parent.property === n && !parent.computed)) out.add(n.name); return out; }
  const sh = n.type === 'ArrowFunctionExpression' ? new Set([...shadow, ...n.params.map((p) => p.name)]) : shadow;
  for (const k of kids(n)) if (!(n.type === 'ArrowFunctionExpression' && n.params.includes(k))) free(k, sh, out, n);
  return out;
}

// An argument is put inside the body, where an inner arrow function may use the same name for its own parameter and take the argument's name over
// (`x => x.add(amount)` with amount written as `x`). Those parameters get another name. Returns the text changes on the body.
function renames(body, taken, all) {
  const out = [];
  const walk = (n) => {
    if (n.type === 'ArrowFunctionExpression') for (const p of n.params) if (taken.has(p.name)) {
      let k = 1, to = all.has('x') ? p.name + '_1' : 'x'; while (all.has(to)) to = p.name + '_' + (++k);   // x is the name the importer knows these functions by
      all.add(to);
      for (const h of [p, ...refs(n.body, new Set([p.name]), new Set(), [])]) out.push({ start: h.start, end: h.end, to });
    }
    for (const k of kids(n)) walk(k);
  };
  walk(body);
  return out;
}

const simple = new Set(['Literal', 'Identifier', 'CallExpression', 'MemberExpression', 'TemplateLiteral', 'ArrayExpression']);

// the helpers a piece of code defines at its top level, and which of them can be written out. Returns { ast, comments, stmts, defs, why }.
function analyze(src, why) {
  let ast; const comments = [];
  try { ast = parse(src, { ecmaVersion: 2022, onComment: comments, allowAwaitOutsideFunction: true, allowReturnOutsideFunction: true }); } catch { return null; }
  const defs = new Map(), seen = new Map(), stmts = [];
  const defOf = (st) => {
    let name = null, fn = null, kind = null;
    if (st.type === 'ExpressionStatement' && st.expression.type === 'CallExpression' && st.expression.callee.type === 'Identifier' && st.expression.callee.name === 'register' && st.expression.arguments.length === 2) {
      const a = st.expression.arguments[0], f = st.expression.arguments[1];
      if (a.type === 'Literal' && typeof a.value === 'string' && NAME.test(a.value)) { name = a.value; fn = f; kind = 'register'; }
    } else if (st.type === 'VariableDeclaration' && st.declarations.length === 1 && st.declarations[0].id.type === 'Identifier' && st.declarations[0].init && st.declarations[0].init.type === 'ArrowFunctionExpression') {
      name = st.declarations[0].id.name; fn = st.declarations[0].init; kind = 'let';
    }
    return name ? { name, fn, kind, st } : null;
  };
  for (const st of ast.body) { const d = defOf(st); if (d) { stmts.push(d); seen.set(d.name, (seen.get(d.name) || 0) + 1); } }
  if (stmts.length > MAX_DEFS) return { ast, comments, stmts, defs, tooMany: true };
  for (const d of stmts) {
    const fn = d.fn, bad = (w) => { if (!why.has(d.name)) why.set(d.name, w); };
    if (RESERVED.has(d.name)) continue;
    if (seen.get(d.name) > 1) { bad('it is defined more than once'); continue; }
    if (fn.type !== 'ArrowFunctionExpression') { bad('it is not an arrow function'); continue; }
    if (fn.async || fn.generator) { bad('it is an async function'); continue; }
    if (fn.params.some((p) => p.type !== 'Identifier')) { bad('it has a default argument or destructuring in its parameters'); continue; }
    if (fn.body.type === 'BlockStatement') { bad('its body is a block of statements, not one expression'); continue; }
    if (d.kind === 'register' && !fn.params.length) { bad('it has no pattern parameter'); continue; }
    if (comments.some((c) => c.start >= fn.body.start && c.end <= fn.body.end)) { bad('there is a comment inside it'); continue; }
    const w = refuse(fn.body, new Set()); if (w) { bad(`its body has ${w}`); continue; }
    const params = fn.params.map((p) => p.name);
    if (new Set(params).size !== params.length) { bad('two parameters have the same name'); continue; }
    let pat = null;
    if (d.kind === 'register') {
      pat = params[params.length - 1];
      let r = fn.body; while (r.type === 'CallExpression' || r.type === 'MemberExpression') r = r.type === 'CallExpression' ? r.callee : r.object;
      if (!(r.type === 'Identifier' && r.name === pat) || fn.body.type === 'Identifier') { bad('its body is not a chain of calls on the pattern parameter'); continue; }
      if (refs(fn.body, new Set([pat]), new Set(), []).length !== 1) { bad('the pattern is used more than once'); continue; }
    }
    defs.set(d.name, { ...d, params, pat });
  }
  // a helper that reaches itself, directly or through another helper, is left alone
  for (const name of [...defs.keys()]) {
    const seenN = new Set(), go = (nm) => { if (seenN.has(nm)) return false; seenN.add(nm); const dd = defs.get(nm); if (!dd) return false; for (const c of called(dd.fn.body, new Set())) { if (c === name || (defs.has(c) && go(c))) return true; } return false; };
    if (go(name)) { why.set(name, 'it calls itself'); defs.delete(name); }
  }
  return { ast, comments, stmts, defs };
}

// the calls that can be written out now (outermost first: one inside the arguments of another is written out on the next pass).
// Both limits are checked while the edits are made, not after: a helper that repeats a long argument would otherwise build hundreds of megabytes of
// text only to have it thrown away. `room` is how many characters the code may still grow, `uses` how many more uses may be written out.
function usesIn(src, a, room, uses) {
  const { ast, stmts, defs } = a, edits = [];
  let grown = 0, over = null;
  const visit = (n, shadow = new Set()) => {
    if (over) return;
    if (n.type === 'CallExpression') {
      let d = null, obj = null;
      if (n.callee.type === 'MemberExpression' && !n.callee.computed && defs.has(n.callee.property.name) && defs.get(n.callee.property.name).kind === 'register') { d = defs.get(n.callee.property.name); obj = n.callee.object; if (n.arguments.length !== d.params.length - 1) d = null; }
      else if (n.callee.type === 'Identifier' && defs.has(n.callee.name) && defs.get(n.callee.name).kind === 'let') { d = defs.get(n.callee.name); if (n.arguments.length !== d.params.length) d = null; }
      // the other way round: a name the body uses from outside must not be a parameter of an arrow function around this use
      const outside = d && free(d.fn.body, new Set(d.params));
      if (outside && [...outside].some((x) => shadow.has(x))) { a.why.set(d.name, 'a name it uses means something else where it is called'); d = null; }
      if (d && n.arguments.every((x) => x.type !== 'SpreadElement')) {
        const map = new Map(), text = (x) => (simple.has(x.type) ? src.slice(x.start, x.end) : '(' + src.slice(x.start, x.end) + ')');
        (d.kind === 'register' ? d.params.slice(0, -1) : d.params).forEach((p, i) => map.set(p, text(n.arguments[i])));
        if (d.kind === 'register') map.set(d.pat, text(obj));
        if (edits.length >= uses) { over = 'uses'; return; }
        const body = d.fn.body, given = new Set();
        for (const x of [...n.arguments, ...(obj ? [obj] : [])]) free(x, new Set(), given);
        const all = new Set([...given, ...free(body), ...d.params]);
        const hits = [...refs(body, new Set(d.params), new Set(), []).map((h) => ({ start: h.start, end: h.end, to: map.get(h.name) })), ...renames(body, given, all)].sort((x, y) => y.start - x.start);
        const size = hits.reduce((sum, h) => sum + h.to.length - (h.end - h.start), body.end - body.start);   // before it is built
        if (size - (n.end - n.start) > room + src.length) { over = 'growth'; return; }
        let t = src.slice(body.start, body.end);
        for (const h of hits) t = t.slice(0, h.start - body.start) + h.to + t.slice(h.end - body.start);
        if (!t.includes('`')) t = t.replace(/\s*\n\s*/g, ' ');   // one line, so every later line keeps its number
        const out = d.kind === 'let' ? '(' + t + ')' : t;
        grown += out.length - (n.end - n.start);
        if (grown > room) { over = 'growth'; return; }
        edits.push({ start: n.start, end: n.end, text: out, name: d.name });
        return;
      }
    }
    const sh = n.type === 'ArrowFunctionExpression' ? new Set([...shadow, ...n.params.map((p) => p.name)]) : shadow;
    for (const k of kids(n)) visit(k, sh);
  };
  for (const st of ast.body) { if (!stmts.some((d) => d.st === st)) visit(st); }
  return { edits, over };
}
const apply = (src, edits) => { let out = src; for (const e of [...edits].sort((x, y) => y.start - x.start)) out = out.slice(0, e.start) + e.text + out.slice(e.end); return out; };

export function expandMacros(code) {
  const none = { code, changed: false, notes: [], why: new Map(), expanded: 0 };
  if (typeof code !== 'string' || !/register\s*\(|(?:let|const|var)\s+[A-Za-z_$][\w$]*\s*=\s*(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/.test(code)) return none;
  const why = new Map(), notes = [], usesOf = new Map();
  let cur = code, total = 0, a = analyze(cur, why);
  if (!a) return none;
  if (a.tooMany) return { ...none, notes: [`More than ${MAX_DEFS} helpers are defined, so none were written out.`] };
  for (let pass = 0; pass < MAX_PASSES && a && a.defs.size; pass++) {
    a.why = why;
    const { edits, over } = usesIn(cur, a, code.length + MAX_GROWTH - cur.length, MAX_USES - total);
    if (over === 'uses') return { ...none, why, notes: [`The song uses its helpers more than ${MAX_USES} times, so they were not written out.`] };
    if (over === 'growth') return { ...none, why, notes: ['Writing the helpers out would make the code much longer, so they were left as they are.'] };
    if (!edits.length) break;
    total += edits.length;
    for (const e of edits) usesOf.set(e.name, (usesOf.get(e.name) || 0) + 1);
    cur = apply(cur, edits); a = analyze(cur, why);
  }
  // the definitions that were written out (or never used) are blanked, line for line; one that is still called somewhere stays, so nothing breaks
  if (a && a.defs.size) {
    const still = new Set(), scan = (n) => { if (n.type === 'CallExpression') { if (n.callee.type === 'MemberExpression' && !n.callee.computed) still.add(n.callee.property.name); else if (n.callee.type === 'Identifier') still.add(n.callee.name); } for (const k of kids(n)) scan(k); };
    for (const st of a.ast.body) { if (!a.stmts.some((d) => d.st === st)) scan(st); }
    const drop = [];
    for (const d of a.stmts) { if (!a.defs.has(d.name) || still.has(d.name)) { if (a.defs.has(d.name) && still.has(d.name) && !why.has(d.name)) why.set(d.name, 'it is called with a different number of arguments than it takes'); continue; } drop.push({ start: d.st.start, end: d.st.end, text: '\n'.repeat((cur.slice(d.st.start, d.st.end).match(/\n/g) || []).length) }); }
    cur = apply(cur, drop);
  }
  if (cur === code) return { ...none, why };
  for (const [name, k] of usesOf) notes.push(`${name}: a helper the song defines, written out in place at its ${k} use${k === 1 ? '' : 's'} (the song's own function is not needed).`);
  return { code: cur, changed: true, notes, why, expanded: total };
}
