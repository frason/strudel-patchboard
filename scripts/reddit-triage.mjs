// Reddit triage (read-only): finds pasted Strudel code in posts, opens each as a Patchboard board, and writes DRAFT comments for the owner to read and post by hand.
// Nothing here posts, votes or messages anyone. The share link is the board itself in the address (no upload, no server, see src/share.js).
//   node --import ./scripts/stub-loader.mjs scripts/reddit-triage.mjs posts.json
// posts.json: [{ "id": "abc123", "title": "...", "permalink": "/r/strudel/comments/abc123/...", "author": "name", "selftext": "..." }]
// Output: .reddit/drafts.md (read this), .reddit/seen.json (posts already looked at; they are not drafted twice).
import fs from 'node:fs';
import path from 'node:path';
import { importStrudel } from '../src/importer.js';
import { makeShareFragment, checkBoard } from '../src/share.js';

const SITE = 'https://strudel-patchboard.pages.dev/';
const DIR = path.resolve('.reddit');
const src = process.argv[2];
if (!src) { console.error('usage: reddit-triage.mjs posts.json'); process.exit(2); }
const posts = JSON.parse(fs.readFileSync(src, 'utf8'));
fs.mkdirSync(DIR, { recursive: true });
const seenFile = path.join(DIR, 'seen.json');
const seen = new Set(fs.existsSync(seenFile) ? JSON.parse(fs.readFileSync(seenFile, 'utf8')) : []);

const LOOKS = /(^\s*\$:)|\b(s|sound|n|note|stack|cat|seq)\(\s*["'`]|\bset(cps|cpm)\(/m;
// code blocks in a post: fenced ``` blocks, then 4-space indented blocks, else the whole text when it reads like code
export function codeBlocks(text) {
  const t = String(text || '').replace(/\r/g, '');
  const out = [];
  for (const m of t.matchAll(/```[a-z]*\n([\s\S]*?)```/gi)) out.push(m[1]);
  if (!out.length) { const ind = t.split('\n'); let cur = []; for (const l of [...ind, '']) { if (/^( {4}|\t)/.test(l)) cur.push(l.replace(/^( {4}|\t)/, '')); else { if (cur.length) out.push(cur.join('\n')); cur = []; } } }
  if (!out.length && LOOKS.test(t) && (t.match(/\n/g) || []).length >= 1) out.push(t);
  return out.filter((c) => LOOKS.test(c) && c.trim().length > 20);
}

const lines = ['# Drafts for r/strudel', '', `Made ${new Date().toISOString().slice(0, 10)}. Nothing has been posted. Read each, change it as you like, and post it yourself (or skip it).`, ''];
let drafted = 0, failed = 0, skipped = 0;
for (const p of posts) {
  if (!p || !p.id || seen.has(p.id)) continue;
  seen.add(p.id);
  if (/strudel-patchboard\.pages\.dev/i.test(p.selftext || '')) { skipped++; continue; }
  const blocks = codeBlocks(p.selftext);
  if (!blocks.length) { skipped++; continue; }
  const code = blocks.sort((a, b) => b.length - a.length)[0];
  const url = 'https://www.reddit.com' + (p.permalink || '');
  const head = `## ${String(p.title || '(no title)').replace(/\s+/g, ' ').slice(0, 120)}\n${url} · u/${p.author || '?'}\n`;
  let r; try { r = importStrudel(code); } catch (e) { r = { error: 'importer crashed: ' + e.message }; }
  if (r.error) { failed++; lines.push(head, `Does not open as a board: ${r.error}`, '', '(no draft)', ''); continue; }
  const checked = checkBoard(r.graph);
  if (checked.error) { failed++; lines.push(head, `Opened but refused by the safety check: ${checked.error}`, '', '(no draft)', ''); continue; }
  const f = await makeShareFragment(checked.graph);
  if (f.error) { failed++; lines.push(head, `Too big for a link: ${f.error}`, '', '(no draft)', ''); continue; }
  const sk = r.report.skipped.length, n = checked.graph.nodes.length;
  lines.push(head,
    `Opens as ${n} modules${sk ? `; ${sk} part${sk === 1 ? '' : 's'} could not be turned into modules and stay as comments` : ''}. Open the link and press Start to check that it sounds like their song before you post.`, '',
    '**Draft comment**', '', '> ' + [
      `Disclosure: I make Patchboard, a free visual patcher for Strudel. I opened your code as a board, in case it is useful to see it as connected modules: ${SITE}${f.fragment}`,
      `Nothing is uploaded; the link holds the board itself. ${sk ? `${sk} part${sk === 1 ? '' : 's'} of the code did not convert, so check it against your original.` : 'It converted without leftovers.'} If you would rather I had not, say so and I will delete this comment.`,
    ].join('\n> \n> '), '');
  drafted++;
}
fs.writeFileSync(path.join(DIR, 'drafts.md'), lines.join('\n'));
fs.writeFileSync(seenFile, JSON.stringify([...seen].slice(-2000)));
console.log(`${posts.length} posts: ${drafted} drafted, ${failed} did not open, ${skipped} without code or already linked. Read .reddit/drafts.md`);
