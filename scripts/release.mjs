#!/usr/bin/env node
// Cuts a release: checks docs/RELEASES.md, runs the tests, and stamps "Unreleased" as the next release. It commits nothing and deploys nothing (see docs/RELEASING.md).
//   npm run release            cut the next release
//   npm run release -- check   only check the notes and show what the next release would hold
import fs from 'node:fs';
import { execSync, spawnSync } from 'node:child_process';
import { parseReleases, stamp } from '../src/releases.js';

const FILE = new URL('../docs/RELEASES.md', import.meta.url);
const text = fs.readFileSync(FILE, 'utf8'), parsed = parseReleases(text);
const fail = (m) => { console.error('release: ' + m); process.exit(1); };
if (parsed.problems.length) fail('docs/RELEASES.md has problems:\n  ' + parsed.problems.join('\n  '));
const next = 'r' + ((parsed.latest ? parsed.latest.n : 0) + 1), un = parsed.unreleased;
console.log(`Latest release: ${parsed.latest ? parsed.latest.id + ' (' + parsed.latest.date + ')' : 'none'}. Unreleased: ${un.items.length} note${un.items.length === 1 ? '' : 's'}.`);
un.items.forEach((i) => console.log(`  ${i.kind}: ${i.text}`));
if (process.argv[2] === 'check') process.exit(0);
if (!un.items.length) fail('Unreleased is empty: nothing to release. Add notes first.');
const dirty = execSync('git status --porcelain', { stdio: ['ignore', 'pipe', 'inherit'] }).toString().trim();
if (dirty) fail('there are uncommitted changes. Commit them first, so the release is exactly what is committed:\n' + dirty);
console.log('\nRunning npm test ...');
if (spawnSync('npm', ['test'], { stdio: 'inherit' }).status !== 0) fail('npm test failed: nothing was stamped.');
const out = stamp(text, new Date().toISOString().slice(0, 10));
fs.writeFileSync(FILE, out.text);
console.log(`\nStamped ${out.id}. Next:\n  git commit -am "Release ${out.id}" && git tag ${out.id} && git push --follow-tags\n  npm run build   (then deploy dist/)`);
