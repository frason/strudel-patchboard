// Release notes (docs/RELEASES.md): the parser, shared by the app (Settings, "What's new"), the release script and the tests.
// Format: "## Unreleased" or "## rN · YYYY-MM-DD", an optional line of plain text, then bullets "- New|Fixed|Changed|Note: text".
export const KINDS = ['New', 'Changed', 'Fixed', 'Note'];
export function parseReleases(text) {
  const releases = [], problems = [];
  let cur = null;
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  lines.forEach((line, i) => {
    const h = /^##\s+(.*)$/.exec(line);
    if (h) {
      const t = h[1].trim(), m = /^r(\d+)\s*·\s*(\d{4}-\d{2}-\d{2})$/.exec(t);
      if (/^unreleased$/i.test(t)) cur = { id: 'Unreleased', n: 0, date: '', intro: '', items: [] };
      else if (m) cur = { id: 'r' + m[1], n: Number(m[1]), date: m[2], intro: '', items: [] };
      else { cur = null; problems.push(`line ${i + 1}: "${t}" is not "Unreleased" or "rN · YYYY-MM-DD"`); return; }
      releases.push(cur);
      return;
    }
    if (!cur) return;
    const b = /^-\s+(\w+):\s*(.+)$/.exec(line);
    if (b) { if (KINDS.includes(b[1])) cur.items.push({ kind: b[1], text: b[2].trim() }); else problems.push(`line ${i + 1}: "${b[1]}" is not one of ${KINDS.join(', ')}`); return; }
    if (/^-\s/.test(line)) { problems.push(`line ${i + 1}: a bullet must start with ${KINDS.join(', ')} and a colon`); return; }
    if (line.trim() && !cur.items.length) cur.intro += (cur.intro ? ' ' : '') + line.trim();
  });
  const done = releases.filter((r) => r.id !== 'Unreleased');
  if (releases.filter((r) => r.id === 'Unreleased').length !== 1) problems.push('there must be exactly one "## Unreleased" section');
  else if (releases[0].id !== 'Unreleased') problems.push('"## Unreleased" must come first');
  done.forEach((r, i) => { if (i && r.n !== done[i - 1].n - 1) problems.push(`release ${r.id} is out of order (newest first, counting down by one)`); if (!r.items.length) problems.push(`release ${r.id} has no notes`); });
  return { releases, problems, unreleased: releases.find((r) => r.id === 'Unreleased') || null, latest: done[0] || null };
}
// the text of the file after stamping Unreleased as the next release
export function stamp(text, date) {
  const { unreleased, latest, problems } = parseReleases(text);
  if (problems.length) throw new Error(problems.join('\n'));
  if (!unreleased || !unreleased.items.length) throw new Error('Unreleased is empty: nothing to release');
  const id = 'r' + ((latest ? latest.n : 0) + 1);
  return { id, text: String(text).replace(/^## Unreleased\s*$/m, `## Unreleased\n\n## ${id} · ${date}`) };
}
