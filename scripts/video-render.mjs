// Renders the intro video from docs/video/SCRIPT.md and the captures in .video: `node --import ./scripts/stub-loader.mjs scripts/video-render.mjs`
// Needs ffmpeg, a built dist/ and the captures (video-shots.mjs, video-clips.mjs). Output: .video/patchboard-intro.mp4
// Voice: macOS `say` per script row. To use another voice, put .video/voice/<row>.wav (or .mp3 / .m4a / .aiff) and it is used instead.
// Song build: the owner's screen recordings .video/build.mov (building and playing) and .video/open.mov (opening it in strudel.cc), with their sound.
// A script row with empty narration ("") has no voice or caption.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { startBrowser, sleep } from './cdp.mjs';

const ROOT = new URL('..', import.meta.url).pathname, V = ROOT + '.video/', B = V + 'build/';
fs.rmSync(B, { recursive: true, force: true }); fs.mkdirSync(B, { recursive: true });
const FPS = 30;
const ff = (...args) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: ['ignore', 'inherit', 'inherit'] });
const seconds = (f) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString());
const rows = fs.readFileSync(ROOT + 'docs/video/SCRIPT.md', 'utf8').split('\n').filter((l) => /^\| \d+ \|/.test(l)).map((l) => { const c = l.split('|').slice(1, -1).map((x) => x.trim()); return { n: Number(c[0]), text: c[2].replace(/^"|"$/g, '') }; });

// rows whose caption changes with the pictures: [seconds into the row, words]. Times follow the pauses in .video/voice.
const CUES = {
  10: [[0, "It's real Strudel, too."], [1.8, 'One click opens your song on strudel.cc,'], [5.2, 'and it plays there.']],
  11: [[0, 'Already know Strudel? Paste your code in.'], [2.75, 'Want company? Open a room and play together.'], [5.3, 'Patchboard, free in your browser.']],
};
const captions = (r) => (!r.text ? [] : CUES[r.n] || [[0, r.text]]);

// ---- cards and captions, drawn by Chrome ----
const { connect, stopAll } = await startBrowser({ port: 4192, debug: 9352 });
const c = await connect();
await c.send('Page.enable');
await c.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
await c.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const draw = async (name, body) => {
  const { frameTree } = await c.send('Page.getFrameTree');
  await c.send('Page.setDocumentContent', { frameId: frameTree.frame.id, html: `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;width:1920px;height:1080px;overflow:hidden;font-family:-apple-system,Helvetica,sans-serif}.mono{font-family:Menlo,monospace}</style><body>${body}</body>` });
  await sleep(150);
  const r = await c.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(B + name + '.png', Buffer.from(r.data, 'base64')); return B + name + '.png';
};
for (const r of rows) for (const [i, [, words]] of captions(r).entries()) await draw(`cap${r.n}-${i}`, `<div style="position:absolute;left:0;right:0;bottom:44px;display:flex;justify-content:center"><div style="max-width:1500px;background:rgba(10,13,18,.9);color:#fff;font-size:38px;line-height:1.35;padding:18px 34px;border-radius:16px;text-align:center">${esc(words)}</div></div>`);
const end = await draw('end', `<div style="background:#1b2027;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;color:#e8ecf1"><div style="font-size:150px;font-weight:700;color:#f4c99a">Patchboard</div><div style="font-size:48px;margin-top:20px">Free and open source, in your browser</div><div style="font-size:46px;margin-top:60px" class="mono">strudel-patchboard.pages.dev</div><div style="font-size:26px;margin-top:90px;color:#7d8795">An unofficial tool, not made or endorsed by the Strudel team</div></div>`);
stopAll();

// ---- moving pictures: each returns a silent 1920x1080 file of exactly `d` seconds ----
let count = 0;
const out = () => B + `v${String(count++).padStart(2, '0')}.mp4`;
const enc = ['-r', String(FPS), '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-an'];
// Ken Burns: from [zoom, centre x, centre y] to another, centres as fractions of the picture
const pan = (img, d, a, b) => {
  const f = Math.round(d * FPS), file = out(), t = `(0.5-0.5*cos(PI*on/${f - 1}))`, lerp = (i) => `(${a[i]}+(${b[i] - a[i]})*${t})`;
  ff('-i', img, '-vf', `scale=6400:3600,zoompan=z='${lerp(0)}':x='max(0,min(iw-iw/zoom,${lerp(1)}*iw-iw/zoom/2))':y='max(0,min(ih-ih/zoom,${lerp(2)}*ih-ih/zoom/2))':d=${f}:s=1920x1080:fps=${FPS}`, '-frames:v', String(f), ...enc, file);
  return file;
};
// captured frames as [frame, seconds] states: the code panel enlarged, with the module it belongs to beside it
const PANEL = '1084:689:2116:184';
const clip = (name, states, module) => {
  const dir = V + 'clips/' + name + '/', d = states.reduce((s, [, x]) => s + x, 0);
  const timed = B + name + '.txt'; fs.writeFileSync(timed, states.map(([n, x]) => `file '${dir}${n}.png'\nduration ${x.toFixed(3)}`).join('\n') + `\nfile '${dir}${states.at(-1)[0]}.png'\n`);
  const file = out();
  ff('-f', 'concat', '-safe', '0', '-i', timed, '-filter_complex',
    `[0:v]fps=${FPS},tpad=stop_mode=clone:stop_duration=3,split[a][b];[a]crop=${PANEL},scale=1400:890[panel];[b]crop=${module.crop},scale=450:-2[mod];color=c=0x12161d:s=1920x1080:r=${FPS}[bg];[bg][panel]overlay=500:0:shortest=1[x];[x][mod]overlay=24:${module.y}`,
    '-t', String(d), ...enc, file);
  return file;
};
const INSTRUMENT = { crop: '250:395:955:195', y: 90 }, PITCH_ENV = { crop: '264:250:1241:266', y: 232 };
const shot = (n) => V + 'shots/' + n + '.png';
// one part of a screenshot, as large as fits above the caption, with a slight push
const framed = (img, crop, d) => {
  const still = B + `framed${count}.png`;
  ff('-i', img, '-vf', `crop=${crop},scale=1800:820:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:30:color=0x12161d`, '-frames:v', '1', still);
  return pan(still, d, [1, 0.5, 0.5], [1.04, 0.5, 0.4]);
};
// the owner's screenshot of strudel.cc, kept at the top of the frame so the caption sits on empty space
const strudel = () => {
  const still = B + 'strudel-cc.png';
  ff('-i', V + 'shots/strudel-cc.webp', '-vf', 'scale=1920:-2,pad=1920:1080:0:0:color=0x222222', '-frames:v', '1', still);
  return still;
};
// ---- the owner's screen recordings: [from, to] seconds are kept, the waits between them are cut ----
const BUILD = V + 'build.mov', OPEN = V + 'open.mov';
const cuts = {
  // modules dragged in, then cabled until the code appears
  7: [BUILD, [[13, 17], [25, 28], [34, 36.5], [62, 65], [74, 84.5]]],
  // reverb dropped on a cable, two sounds picked, filter turned, play pressed
  8: [BUILD, [[124, 130], [151.5, 156], [169, 174], [189, 193.5], [216, 217.6]]],
  // a short taste of the song, at normal speed
  9: [BUILD, [[217.6, 221.8]]],
  // "Open in strudel.cc": the click lands on "One click", the page load is cut, and it plays as the voice finishes
  10: [OPEN, [[4.85, 7.35], [10, 13.48], [13.48, 15.9]]],
};
const AUDIBLE = [9, 10];   // rows that keep the recording's sound (always at normal speed)
const length = (n) => cuts[n][1].reduce((s, [a, b]) => s + b - a, 0);
const inputs = (n) => cuts[n][1].flatMap(([a, b]) => ['-ss', String(a), '-t', (b - a).toFixed(3), '-i', cuts[n][0]]);
// the browser window of the recording, sped up or slowed to last exactly `d` seconds
const recording = (n, d) => {
  const file = out(), k = cuts[n][1].length;
  ff(...inputs(n), '-filter_complex', `${Array.from({ length: k }, (_, i) => `[${i}:v]`).join('')}concat=n=${k}:v=1:a=0,setpts=PTS/${(length(n) / d).toFixed(4)},fps=${FPS},crop=3176:1822:114:78,scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=black,tpad=stop_mode=clone:stop_duration=1`, '-t', String(d), ...enc, file);
  return [file];
};
const sound = (n) => {
  const file = B + `sound${n}.wav`, k = cuts[n][1].length;
  ff(...inputs(n), '-filter_complex', `${Array.from({ length: k }, (_, i) => `[${i}:a]`).join('')}concat=n=${k}:v=0:a=1`, '-ar', '48000', file);
  return file;
};
const scenes = {
  // Strudel stays up for the whole first line; the board arrives with line 2
  1: (d) => [pan(strudel(), d, [1, 0.5, 0.5], [1.25, 0.2, 0.25])],
  2: (d) => [pan(shot('demo-board'), d, [1.8, 0.28, 0.2], [1.55, 0.72, 0.28])],
  // the number changes after "change a number there"; the keystroke frames are left out because the notes hide while typing and the lines jump
  3: (d) => [clip('edit', [['000', d * 0.54], ['001', d * 0.16], ['009', d * 0.3]], INSTRUMENT)],
  4: (d) => [clip('bypass', [['000', d * 0.26], ['001', d * 0.43], ['002', d * 0.31]], PITCH_ENV)],
  5: (d) => [pan(shot('xray'), d * 0.5, [2.6, 0.6, 0.19], [3.4, 0.6, 0.19]), framed(shot('xray'), '800:524:2371:1248', d * 0.5)],
  6: (d) => [pan(shot('board-key'), d, [1.5, 0.3, 0.3], [2.2, 0.22, 0.24])],
  7: (d) => recording(7, d),
  8: (d) => recording(8, d),
  9: (d) => recording(9, d),
  10: (d) => recording(10, d),
  // import, Rooms and the logo each arrive with their own sentence
  11: (d) => [framed(shot('import'), '1282:866:959:468', CUES[11][1][0]), framed(shot('intro-4'), '1122:1066:1039:118', CUES[11][2][0] - CUES[11][1][0]), pan(end, d - CUES[11][2][0], [1, 0.5, 0.5], [1.06, 0.5, 0.5])],
};

const parts = [];
for (const r of rows) {
  let voice = r.text && ['wav', 'mp3', 'm4a', 'aiff'].map((e) => V + `voice/${r.n}.${e}`).find((f) => fs.existsSync(f));
  if (r.text && !voice) { voice = B + `say${r.n}.aiff`; fs.writeFileSync(B + `say${r.n}.txt`, r.text.replaceAll('Strudel', 'Strew-dle')); execFileSync('say', ['-r', '175', '-o', voice, '-f', B + `say${r.n}.txt`]); }
  const speech = voice ? seconds(voice) : 0;
  const lead = r.n === 1 ? 1000 : 300;   // ms before the voice starts; the opening gets a moment first
  const real = AUDIBLE.includes(r.n);
  if (real && speech + lead / 1000 > length(r.n)) console.log('row', r.n, 'voice is longer than its footage');
  const d = real ? length(r.n) : speech + lead / 1000 + (r.n === 11 ? 2.2 : 0.6);
  const silent = B + `s${r.n}.txt`; fs.writeFileSync(silent, scenes[r.n](d).map((f) => `file '${f}'`).join('\n'));
  const part = B + `part${r.n}.mp4`;
  // the sound is mixed on its own first: mixed in the same run as several captions, ffmpeg 9.1 dropped it
  const audio = B + `a${r.n}.wav`;
  // every voice (stand-in, recorded or cloned) is brought to the same loudness; the recordings already are
  const speak = `[0:a]loudnorm=I=-16:TP=-1.5,adelay=${lead}:all=1,aresample=48000`;
  const music = `[${voice ? 1 : 0}:a]afade=t=out:st=${(d - 0.5).toFixed(3)}:d=0.5`;
  const mix = voice && real ? `${speak}[v];${music}[m];[v][m]amix=inputs=2:duration=longest:normalize=0,apad[a]` : voice ? `${speak},apad[a]` : `${music},apad[a]`;
  ff(...(voice ? ['-i', voice] : []), ...(real ? ['-i', sound(r.n)] : []), '-filter_complex', mix, '-map', '[a]', '-t', d.toFixed(3), '-ar', '48000', '-ac', '2', audio);
  // inputs: 0 picture, then one per caption, then the sound
  const caps = captions(r);
  const picture = caps.length ? caps.map(([from], i) => `[${i ? 'p' + i : '0:v'}][${i + 1}:v]overlay=enable='between(t,${from},${(caps[i + 1]?.[0] ?? d + 1) - 0.001})'[${i === caps.length - 1 ? 'p' : 'p' + (i + 1)}]`).join(';') : '[0:v]null[p]';
  ff('-f', 'concat', '-safe', '0', '-i', silent, ...caps.flatMap((_, i) => ['-i', B + `cap${r.n}-${i}.png`]), '-i', audio,
    '-filter_complex', picture, '-map', '[p]', '-map', `${caps.length + 1}:a`, '-t', d.toFixed(3),
    '-r', String(FPS), '-c:v', 'libx264', '-crf', '19', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '192k', part);
  parts.push(part); console.log('row', r.n, d.toFixed(1) + ' s');
}
const final = V + 'patchboard-intro.mp4';
ff(...parts.flatMap((f) => ['-i', f]), '-filter_complex', `${parts.map((_, i) => `[${i}:v][${i}:a]`).join('')}concat=n=${parts.length}:v=1:a=1[v][a]`, '-map', '[v]', '-map', '[a]',
  '-c:v', 'libx264', '-crf', '19', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', final);
console.log('wrote', final, seconds(final).toFixed(1) + ' s', (fs.statSync(final).size / 1e6).toFixed(1) + ' MB');
process.exit(0);
