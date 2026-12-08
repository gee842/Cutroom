// The agent API end to end: a real server on a spare port, with its boards in a temporary folder.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 18000 + Math.floor(Math.random() * 1000);
const BASE = `http://127.0.0.1:${PORT}`;
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'cutroom-test-'));
const QUEUE_LOG = path.join(HOME, 'codex-queue.jsonl');
const CODEX = path.join(HOME, 'codex');
const QUEUE_FAIL = path.join(HOME, 'codex-queue-fail');
let server;

async function call(method, url, body, headers = {}) {
  const r = await fetch(BASE + url, {
    method,
    headers: body === undefined ? headers : { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const type = r.headers.get('content-type') || '';
  return { status: r.status, body: type.includes('json') ? await r.json() : await r.text() };
}

before(async () => {
  fs.writeFileSync(CODEX, `#!${process.execPath}
const fs = require('node:fs');
fs.appendFileSync(${JSON.stringify(QUEUE_LOG)}, JSON.stringify(process.argv.slice(2)) + '\\n');
if (fs.existsSync(${JSON.stringify(QUEUE_FAIL)})) process.exitCode = 1;
`, { mode: 0o700 });
  server = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env: { ...process.env, SB_HOME: HOME, SB_PORT: String(PORT), SB_AUTORESTART: '', SB_CODEX_BIN: CODEX }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(`${BASE}/api/ping`)).ok) return; } catch {}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('the server did not start');
});

after(() => {
  server?.kill();
  fs.rmSync(HOME, { recursive: true, force: true });
});

test('an agent makes a board, fills it in and is told what is missing', async () => {
  const made = await call('POST', '/agent/boards', { title: 'API test', fps: 30 });
  assert.equal(made.status, 200);
  assert.equal(made.body.board, 'api-test');

  const ops = await call('POST', '/agent/boards/api-test/ops', { ops: [
    { op: 'scene.add', scene: { title: 'Open', duration: 2, picture: 'A door' } },
    { op: 'scene.add', scene: { title: 'Close', duration: 1 } },
  ] });
  assert.equal(ops.status, 200);
  assert.deepEqual(ops.body.created, { scenes: ['s1', 's2'] });
  assert.match(ops.body.todo, /board owner, project, brief, treatment/);
  assert.equal(ops.body.inverse, undefined, 'the undo stays in the log');
  assert.ok((await call('GET', '/agent/boards/api-test/log?format=json')).body.entries.at(-1).inverse.length);

  const text = await call('GET', '/agent/boards/api-test');
  assert.match(text.body, /TO FILL IN/);
  assert.match(text.body, /s2   02  0:02\.00–0:03\.00/);

  const bad = await call('POST', '/agent/boards/api-test/ops', { ops: [{ op: 'scene.set', id: 's9', fields: { title: 'x' } }] });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /no scene s9/);

  const stale = await call('POST', '/agent/boards/api-test/ops', { ops: [{ op: 'scene.set', id: 's1', fields: { title: 'x' } }], expectRev: 0 });
  assert.equal(stale.status, 409);
});

test('a render goes on its scene with the command that made it', async () => {
  const png = path.join(HOME, 'still.png');
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=64x36', '-frames:v', '1', png]);
  const r = await call('POST', '/agent/boards/api-test/renders', { scene: 's1', path: png, caption: 'first look', meta: { cmd: 'node render.js still' } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.created, { renders: ['r1'] });
  assert.match(r.body.next, /picture, sound, duration and status/);
  const scene = await call('GET', '/agent/boards/api-test/scenes/s1');
  assert.match(scene.body, /▸ r1 · still · 64×36 · by claude · “first look” · made with: node render\.js still/);
});

test('sketches: an SVG drawing on paper, a code sketch as a new idea scene, and one by op', async () => {
  const svg = await call('POST', '/agent/boards/api-test/sketches', { scene: 's2', svg: '<svg viewBox="0 0 160 90"><circle cx="80" cy="45" r="30" fill="none" stroke="#222" stroke-width="3"/></svg>' });
  assert.equal(svg.status, 200, JSON.stringify(svg.body));
  const code = 'const ctx = canvas.getContext("2d");\nfunction draw(t, s) { ctx.fillStyle = "#123"; ctx.fillRect(0, 0, s.w, s.h); ctx.fillStyle = "#fc3"; ctx.fillRect(0, 0, s.w * s.progress, s.h); }';
  const idea = await call('POST', '/agent/boards/api-test/sketches', { new: { title: 'Wipe', duration: 1 }, code });
  assert.equal(idea.status, 200, JSON.stringify(idea.body));
  const byOp = await call('POST', '/agent/boards/api-test/ops', { ops: [{ op: 'sketch.add', scene: 's1', code, caption: 'by op' }] });
  assert.equal(byOp.status, 200, JSON.stringify(byOp.body));
  const board = (await call('GET', '/agent/boards/api-test?format=json')).body;
  const drawing = board.scenes[1].renders.at(-1), wipe = board.scenes.at(-1).renders[0];
  assert.deepEqual([drawing.kind, drawing.sketch, /\.svg$/.test(drawing.file)], ['image', true, true]);
  assert.deepEqual([wipe.kind, wipe.sketch, board.scenes.at(-1).title, board.scenes.at(-1).status], ['code', true, 'Wipe', 'idea']);
  const op = board.scenes[0].renders.at(-1);
  assert.deepEqual([op.kind, op.caption, board.scenes[0].activeRender], ['code', 'by op', op.id]);
  for (const f of [drawing.poster, wipe.poster, wipe.strip, op.poster]) assert.ok(fs.existsSync(path.join(HOME, 'api-test', f)), f);
  const bad = await call('POST', '/agent/boards/api-test/sketches', { scene: 's1', code: 'function draw(t, s) { nope( }' });
  assert.equal(bad.status, 400);
  const broken = await call('POST', '/agent/boards/api-test/sketches', { scene: 's1', svg: '<g>\n  <rect x="1" y="1" width="9" height="9">\n</g>' });
  assert.equal(broken.status, 400);
  assert.match(broken.body.error, /isn't valid SVG \(XML\) at line 3, column \d+ of what you sent/);
});

test('a file saved in the sketches folder becomes a version, and saving it again updates it', async () => {
  const file = path.join(HOME, 'api-test', 'sketches', 's2-folder.svg');
  const until = async (ok, what) => {
    for (let i = 0; i < 60; i++) {
      const b = (await call('GET', '/agent/boards/api-test?format=json')).body;
      const r = b.scenes[1].renders.find(x => x.caption === 's2-folder.svg');
      if (ok(r)) return r;
      await new Promise(res => setTimeout(res, 100));
    }
    assert.fail(what);
  };
  fs.writeFileSync(file, '<svg viewBox="0 0 160 90"><rect x="20" y="20" width="60" height="40" fill="#222"/></svg>');
  const first = await until(r => r, 'the sketch never arrived');
  assert.deepEqual([first.kind, first.sketch, first.author], ['image', true, 'sketches folder']);
  await new Promise(res => setTimeout(res, 20));
  fs.writeFileSync(file, '<svg viewBox="0 0 160 90"><circle cx="80" cy="45" r="20" fill="#222"/></svg>');
  const again = await until(r => r && r.file !== first.file, 'the sketch was never updated');
  assert.equal(again.id, first.id, 'the same version, updated in place');
});

test('wait returns when the user sends notes, and reads them', async () => {
  const quiet = await call('GET', '/agent/boards/api-test/wait?on=send&timeout=1');
  assert.match(quiet.body, /^Nobody other than claude changed the board/);

  const before = (await call('GET', '/agent/boards/api-test?format=json')).body.rev;
  const add = await call('POST', '/api/boards/api-test/ops', { ops: [{ op: 'note.add', note: { scene: 's2', at: 0.5, text: 'Slower here' } }], author: 'you' });
  const id = add.body.ops[0].note.id;
  await call('POST', '/api/boards/api-test/ops', { ops: [{ op: 'notes.send', ids: [id] }], author: 'you' });

  const sent = await call('GET', `/agent/boards/api-test/wait?on=send&since=${before}&timeout=5`);
  assert.match(sent.body, /^The user sent you 1 note on “API test”/);
  assert.match(sent.body, /Slower here/);
  const board = (await call('GET', '/agent/boards/api-test?format=json')).body;
  assert.equal(board.notes[0].readBy, 'claude', 'handing the notes over marks them read');
});

test('the user’s own changes reach the agent with their next Send, as was → now', async () => {
  const board = async () => (await call('GET', '/agent/boards/api-test?format=json')).body;
  const before = (await board()).rev, s2 = (await board()).scenes[1].id;
  await call('POST', '/api/boards/api-test/ops', { ops: [{ op: 'scene.set', id: s2, fields: { picture: 'A dot, slower' } }], author: 'you' });
  assert.equal((await call('GET', '/api/boards')).body.boards.find(b => b.slug === 'api-test').changes, 1, 'the board list counts it as waiting');
  await call('POST', '/api/boards/api-test/ops', { ops: [{ op: 'notes.send', ids: [] }], author: 'you' });
  const sent = await call('GET', `/agent/boards/api-test/wait?on=send&since=${before}&timeout=5`);
  assert.match(sent.body, /^The user sent you 1 change they made on the board themselves on “API test”/);
  assert.match(sent.body, new RegExp(`\\n- ${s2} “[^”]*”, its picture: was (empty|“[^”]*”) → now “A dot, slower”\\n`));
  assert.equal((await board()).edits, undefined, 'sent, nothing waits');
});

test('a session handed notes is busy until it waits again; a ping reaches it either way', async () => {
  const boards = async () => (await call('GET', '/api/boards')).body.boards.find(b => b.slug === 'api-test');
  // the wait above handed over a note and nothing has waited since: the session is on it
  assert.equal((await boards()).busy, true);
  // a ping while it's busy is kept for it, and its next wait answers at once
  const rev = (await call('GET', '/agent/boards/api-test?format=json')).body.rev;
  assert.equal((await call('POST', '/api/boards/api-test/ping')).body.heardNow, false);
  const queued = await call('GET', `/agent/boards/api-test/wait?on=send&since=${rev}&timeout=5`);
  assert.match(queued.body, /^The user pinged you from the editor: they're looking for the window that has “API test”/);
  assert.match(queued.body, /“This is the API test session/);
  // answering it, the session still counts as listening (it waits again in moments), not busy or gone
  assert.deepEqual([(await boards()).listening, (await boards()).busy], [1, false]);
  // a session listening hears a ping at once, and is no longer busy
  const listening = call('GET', `/agent/boards/api-test/wait?on=send&since=${rev}&timeout=20`);
  await new Promise(r => setTimeout(r, 300));
  const b = await boards();
  assert.deepEqual([b.listening, b.busy], [1, false]);
  assert.equal((await call('POST', '/api/boards/api-test/ping')).body.heardNow, true);
  assert.match((await listening).body, /pinged you from the editor/);
});

test('a render request reaches the agent through wait, with how to deliver it', async () => {
  const before = (await call('GET', '/agent/boards/api-test?format=json')).body.rev;
  const add = await call('POST', '/api/boards/api-test/ops', { ops: [{ op: 'note.add', note: { render: { size: '1080p' }, text: 'For the client' } }], author: 'you' });
  const id = add.body.ops[0].note.id;
  await call('POST', '/api/boards/api-test/ops', { ops: [{ op: 'notes.send', ids: [id] }], author: 'you' });
  const sent = await call('GET', `/agent/boards/api-test/wait?on=send&since=${before}&timeout=5`);
  assert.match(sent.body, new RegExp(`${id} +#\\d+ you · RENDER REQUEST: the whole film, 1080p final: 1920×1080 at 30 fps, final quality, H\\.264`));
  assert.match(sent.body, /\nA RENDER REQUEST asks you to render: .*GET http:\/\/127\.0\.0\.1:\d+\/agent\/help\/requests says\.$/m);
  assert.match((await call('GET', '/agent/help/requests')).body, /^## Render requests\n/);
});

test('a soundtrack note: look at what is on screen at its moment', async () => {
  const add = await call('POST', '/api/boards/api-test/ops', { ops: [{ op: 'note.add', note: { soundtrack: true, at: 0.5, text: 'Kick' } }, { op: 'note.add', note: { soundtrack: true, text: 'Louder' } }], author: 'you' });
  const [moment, whole] = add.body.ops.map(o => o.note.id);
  const r = await call('GET', `/agent/boards/api-test/frame?note=${moment}&format=json`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.caption, new RegExp(`^${moment} on the soundtrack: 0:00\\.50 → s1 `));
  const no = await call('GET', `/agent/boards/api-test/frame?note=${whole}&format=json`);
  assert.match(no.body.error, /about the whole soundtrack, not a moment/);
});

test('the editor\'s own API wants its header for raw uploads', async () => {
  const r = await fetch(`${BASE}/api/boards/api-test/attach?name=x.txt`, { method: 'POST', body: 'hello' });
  assert.equal(r.status, 403);
  const ok = await fetch(`${BASE}/api/boards/api-test/attach?name=x.txt`, { method: 'POST', body: 'hello', headers: { 'x-storyboard': '1' } });
  assert.equal(ok.status, 200);
  assert.match((await ok.json()).file.file, /^media\/refs\/.+-x\.txt$/);
});

test('the editor\'s drops: a still onto a scene, a clip onto empty timeline, a soundtrack', async () => {
  const make = (name, args) => { const f = path.join(HOME, name); execFileSync('ffmpeg', ['-y', '-v', 'error', ...args, f]); return fs.readFileSync(f); };
  const drop = (query, body) => fetch(`${BASE}/api/boards/api-test/ingest?${query}`, { method: 'POST', body, headers: { 'x-storyboard': '1' } });
  const still = make('drop.png', ['-f', 'lavfi', '-i', 'color=c=blue:s=64x36', '-frames:v', '1']);
  const clip = make('drop.mp4', ['-f', 'lavfi', '-i', 'testsrc=s=64x36:r=30:d=1.5', '-pix_fmt', 'yuv420p']);
  const wav = make('drop.wav', ['-f', 'lavfi', '-i', 'sine=d=2']);
  assert.equal((await fetch(`${BASE}/api/boards/api-test/ingest?name=x.png&scene=s1`, { method: 'POST', body: still })).status, 403);
  assert.equal((await drop('name=drop.png&scene=s1', still)).status, 200);
  assert.equal((await drop('name=my_clip.mp4&after=s1', clip)).status, 200);
  assert.equal((await drop('name=drop.wav', wav)).status, 200);
  const b = (await call('GET', '/agent/boards/api-test?format=json')).body;
  assert.deepEqual([b.scenes[0].renders.at(-1).kind, b.scenes[0].renders.at(-1).source], ['image', 'drop.png']);
  const made = b.scenes[1];
  assert.deepEqual([made.title, made.status, made.renders[0].kind, made.duration], ['my clip', 'draft', 'video', 1.5]);
  assert.deepEqual([b.audio.name, Math.round(b.audio.duration)], ['drop.wav', 2]);
});

test('the sb command line, through the same server', async () => {
  // Always this test's server and folder, never the real ones.
  const env = { ...process.env, SB_PORT: String(PORT), SB_HOME: HOME };
  const sb = (...args) => new Promise((resolve, reject) => {
    execFile(process.execPath, [path.join(ROOT, 'sb'), '-b', 'api-test', ...args], { env }, (err, stdout, stderr) => (err ? reject(Object.assign(err, { stderr })) : resolve(stdout)));
  });
  assert.match(await sb('set', 's1', 'title=Door opens'), /^✓ .*s1/m);
  assert.match(await sb('show'), /^s1 .* Door opens$/m);
  assert.match(await sb('say', 'rendering', '--scene', 's1'), /^✓ status: rendering \(on s1\)/);
  assert.match(await sb('focus', 's1'), /^✓ /);
  const film = path.join(HOME, 'film.mp4');
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=s=64x36:r=30:d=3', '-pix_fmt', 'yuv420p', film]);
  assert.match(await sb('split', film, '--scenes', 's1', '--cmd', 'node film.js'), /^✓ .*s1/m);
  await assert.rejects(sb('set', 's99', 'title=x'), e => /no scene s99 \(scenes: s1, /.test(e.stderr));
});

test('seeing: a code sketch\'s frame and strip, moments of the cut, and a sketch that throws', async () => {
  const b = (await call('GET', '/agent/boards/api-test?format=json')).body;
  const wipe = b.scenes.find(s => s.title === 'Wipe').id;
  const isJpg = async url => {
    const r = await call('GET', url);
    assert.equal(r.status, 200, `${url}: ${r.body}`);
    assert.deepEqual([...fs.readFileSync(r.body.trim()).subarray(0, 2)], [0xff, 0xd8], url);
  };
  await isJpg(`/agent/boards/api-test/frame?scene=${wipe}&at=0.5&format=path`);
  await isJpg(`/agent/boards/api-test/scenes/${wipe}/strip?n=3&format=path`);
  await isJpg('/agent/boards/api-test/frames?t=0.5,1&format=path');
  const boom = await call('POST', '/agent/boards/api-test/sketches', { scene: 's1', code: 'function draw(t, s) { throw new Error("boom"); }' });
  assert.equal(boom.status, 400);
  assert.match(boom.body.error, /the code sketch threw an error: .*boom/);
});

test('a code sketch is redrawn when its scene is retimed', async () => {
  const find = async () => (await call('GET', '/agent/boards/api-test?format=json')).body.scenes.find(s => s.title === 'Wipe');
  const before = await find();
  const r0 = before.renders[0];
  await call('POST', '/agent/boards/api-test/ops', { ops: [{ op: 'scene.set', id: before.id, fields: { duration: 2 } }] });
  let r;
  for (let i = 0; i < 100 && !(r?.drawn?.duration === 2); i++) {
    await new Promise(res => setTimeout(res, 100));
    r = (await find()).renders[0];
  }
  assert.equal(r.drawn.duration, 2, 'redrawn for the new length');
  assert.notEqual(r.poster, r0.poster);
  assert.equal(r.stripFrames, 10);
  assert.ok(fs.existsSync(path.join(HOME, 'api-test', r.strip)));
});

test('the animatic: every kind of version cut together, exactly as long as the board', async () => {
  const b = (await call('GET', '/agent/boards/api-test?format=json')).body;
  const kinds = new Set(b.scenes.map(s => s.renders.find(r => r.id === s.activeRender)?.kind ?? 'card'));
  assert.ok(['video', 'image', 'code'].every(k => kinds.has(k)), [...kinds].join(', '));
  const r = await call('GET', '/agent/boards/api-test/animatic?scale=0.1&fps=10&format=json');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const frames = +execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-select_streams', 'v:0', '-show_entries', 'stream=nb_read_frames', '-of', 'csv=p=0', r.body.path], { encoding: 'utf8' }).trim();
  const want = b.scenes.reduce((n, s) => n + Math.max(1, Math.round(s.duration * 10)), 0);
  assert.equal(frames, want);
});

test('media is served with ranges', async () => {
  const board = (await call('GET', '/agent/boards/api-test?format=json')).body;
  const url = `/media/api-test/${board.scenes[0].renders[0].file.replace(/^media\//, '')}`;
  const all = await fetch(BASE + url);
  const size = (await all.arrayBuffer()).byteLength;
  const part = await fetch(BASE + url, { headers: { range: 'bytes=0-9' } });
  assert.equal(part.status, 206);
  assert.equal((await part.arrayBuffer()).byteLength, 10);
  assert.ok(size > 10);
  const tail = await fetch(BASE + url, { headers: { range: `bytes=-${size + 100}` } });
  assert.equal(tail.status, 206, 'a suffix longer than the file is the whole file');
  assert.equal((await tail.arrayBuffer()).byteLength, size);
  const outside = await fetch(BASE + '/media/api-test/../../etc/passwd');
  assert.notEqual(outside.status, 200);
});

test('the contact sheet draws', { skip: !fs.existsSync('/usr/bin/swiftc') && 'needs swiftc' }, async () => {
  const r = await call('GET', '/agent/boards/api-test/sheet?format=path');
  assert.equal(r.status, 200);
  assert.ok(fs.existsSync(r.body.trim()));
  // A long film's sheet comes in pages: every page's path, one a line, or one page as an image.
  await call('POST', '/agent/boards', { title: 'Long sheet' });
  await call('POST', '/agent/boards/long-sheet/ops', { ops: Array.from({ length: 17 }, (_, i) => ({ op: 'scene.add', scene: { title: `Shot ${i + 1}`, duration: 1 } })) });
  const pages = (await call('GET', '/agent/boards/long-sheet/sheet?format=path')).body.trim().split('\n');
  assert.equal(pages.length, 2);
  assert.ok(pages.every(f => /-p[12]\.jpg$/.test(f) && fs.existsSync(f)), pages.join('\n'));
  assert.equal((await call('GET', '/agent/boards/long-sheet/sheet?page=2&format=path')).body.trim(), pages[1]);
  assert.equal((await call('GET', '/agent/boards/long-sheet/sheet?page=3')).status, 400);
});

test('boards come in a shape, and the editor can hand one to a Claude session', async () => {
  const made = await call('POST', '/agent/boards', { title: 'Vertical', aspect: '9:16', beatsPerBar: 3 });
  assert.equal(made.status, 200, JSON.stringify(made.body));
  const b = (await call('GET', '/agent/boards/vertical?format=json')).body;
  assert.deepEqual([b.width, b.height, b.beatsPerBar], [1080, 1920, 3]);
  assert.match((await call('GET', '/agent/boards/vertical')).body, /· 9:16 \(1080×1920\) ·/);
  // The editor makes a board from the idea alone, then asks for the message to hand it over.
  const fresh = await call('POST', '/api/boards', { title: 'Untitled', brief: 'A 20 s loop of ink in water', aspect: '1:1', fps: 24 });
  const slug = fresh.body.slug;
  let text = (await call('GET', `/api/boards/${slug}/handoff`)).body.text;
  assert.match(text, new RegExp(`^Take over my Cutroom storyboard “Untitled”: ${BASE}/#${slug}\n`));
  assert.match(text, /\nUse your storyboard skill \(without it, read http:\/\/127\.0\.0\.1:\d+\/agent first/);
  assert.match(text, /What it's for: A 20 s loop of ink in water/);
  assert.match(text, /starting with a title.*Lay the idea out as scenes with quick sketches/);
  assert.match(text, new RegExp(`keep \`SB_PORT=${PORT} .*/sb -b ${slug} wait --since \\d+\` running in the background`));
  await call('POST', `/agent/boards/${slug}/ops`, { ops: [{ op: 'board.set', fields: { owner: 'Claude (ink session)' } }] });
  text = (await call('GET', `/api/boards/${slug}/handoff`)).body.text;
  assert.match(text, /^Pick up my Cutroom storyboard “Untitled” again.*\nUse your storyboard skill/);
  text = (await call('GET', `/api/boards/${slug}/handoff?sent=2%20notes`)).body.text;
  assert.match(text, /^I've sent you 2 notes on my Cutroom storyboard “Untitled” \(.*\)\. Use your storyboard skill/);
});

test('agents and browsers get different things at /', async () => {
  const agent = await fetch(`${BASE}/`);
  assert.match(await agent.text(), /^# Cutroom agent API/);
  const page = await fetch(`${BASE}/`, { headers: { accept: 'text/html' } });
  assert.match(await page.text(), /<title>Cutroom<\/title>/);
  const manual = await call('GET', '/agent/help/all');
  assert.equal(manual.status, 200);
  assert.match(manual.body, /`canvas` is 1600×\d+: 1600 wide/);
});

test('Codex handoff and wait carry the author and revision across sends', async () => {
  const made = await call('POST', '/agent/boards', { title: 'Codex handoff' });
  const slug = made.body.board;
  const api = `/agent/boards/${slug}`;
  const editor = `/api/boards/${slug}`;
  const sb = (...args) => new Promise((resolve, reject) => {
    const env = { ...process.env, SB_PORT: String(PORT), SB_HOME: HOME };
    execFile(process.execPath, [path.join(ROOT, 'sb'), '-b', slug, '--as', 'codex', ...args],
      { env, timeout: 6000 }, (err, stdout) => err ? reject(err) : resolve(stdout));
  });
  const sendNote = async text => {
    const added = await call('POST', `${editor}/ops`, {
      author: 'you', ops: [{ op: 'note.add', note: { text } }],
    });
    assert.equal(added.status, 200);
    const id = added.body.ops[0].note.id;
    const sent = await call('POST', `${editor}/ops`, { author: 'you', ops: [{ op: 'notes.send', ids: [id] }] });
    assert.equal(sent.status, 200);
    return id;
  };
  const start = (await call('GET', `${editor}/handoff?agent=codex`)).body.text;
  assert.match(start, /\$storyboard/);
  assert.match(start, /--as codex wait --since \d+ --timeout 30/);
  assert.match(start, /Keep this Codex turn open/);
  assert.match(start, /poll that same terminal/);
  assert.match(start, /After a quiet timeout, wait again/);
  assert.match(start, new RegExp(`SB_PORT=${PORT}`));
  assert.equal((await call('GET', `${editor}/handoff?agent=unknown`)).status, 400);

  const first = await sendNote('First pass');
  const handoff = (await call('GET', `${editor}/handoff?agent=codex&sent=1%20note`)).body.text;
  assert.match(handoff, /\/wait\?since=\d+&timeout=1&as=codex/);
  const initial = await sb('wait', '--since', String(made.body.rev), '--timeout', '2');
  assert.match(initial, /First pass/);
  assert.match(initial, /If the user asked you to keep listening, keep this turn open/);
  const since = /--as codex wait --since (\d+) --timeout 30/.exec(initial)?.[1];
  assert.ok(since, initial);
  const second = await sendNote('Sent during the first pass');
  await sb('reply', first, 'Preview updated', '--resolve');
  const resumed = await sb('wait', '--since', since, '--timeout', '2');
  assert.match(resumed, /Sent during the first pass/);
  assert.doesNotMatch(resumed, /First pass/);
  const board = (await call('GET', editor)).body.board;
  const received = board.notes.find(n => n.id === second);
  assert.equal(received.readBy, 'codex');
  assert.equal(board.notes.find(n => n.id === first).replies[0].author, 'codex');

  assert.equal((await call('POST', `${editor}/ping`)).status, 200);
  const ping = await sb('wait', '--since', String(board.rev), '--timeout', '2');
  assert.match(ping, /pinged you from the editor/);
  assert.match(ping, new RegExp(`--as codex wait --since ${board.rev} --timeout 30`));
  const quiet = await sb('wait', '--since', String(board.rev), '--timeout', '1');
  assert.match(quiet, new RegExp(`--as codex wait --since ${board.rev} --timeout 1`));

  await sb('board', 'owner=Ink session');
  const reconnect = (await call('GET', `${editor}/handoff?agent=codex`)).body.text;
  assert.match(reconnect, /\/notes\?as=codex/);
  assert.match(reconnect, /last revision/);

  // Deliver a new note after the command has registered its listener.
  const online = sb('wait', '--since', String(board.rev), '--timeout', '5');
  for (let i = 0; i < 40; i++) {
    const presence = (await call('GET', `${api}/presence?format=json`)).body;
    if (presence.agentsWaiting) break;
    assert.ok(i < 39, 'the first wait must be listening before Send');
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  await sendNote('Delivered while the Codex turn was waiting');
  assert.match(await online, /Delivered while the Codex turn was waiting/);
});

test('a bound board wakes its Codex chat on Send with exactly the queued revision range', async () => {
  const { body: { board: slug } } = await call('POST', '/agent/boards', { title: 'Wake fixture' });
  const editor = `/api/boards/${slug}`;
  const agent = `/agent/boards/${slug}`;
  const sb = (...args) => execFileSync(process.execPath, [path.join(ROOT, 'sb'), '-b', slug, 'wake', ...args], {
    env: { ...process.env, SB_HOME: HOME, SB_PORT: String(PORT) }, encoding: 'utf8',
  });
  const readQueue = () => fs.existsSync(QUEUE_LOG) ? fs.readFileSync(QUEUE_LOG, 'utf8').trim().split('\n').map(line => JSON.parse(line)) : [];
  const putNote = async note => (await call('POST', `${editor}/ops`, { ops: [{ op: 'note.add', note }] })).body.ops[0].note.id;
  const sendNote = async id => (await call('POST', `${editor}/ops`, { ops: [{ op: 'notes.send', ids: [id] }] })).body;
  const baseline = await sendNote(await putNote({ text: 'Older than binding' }));
  const thread = '9ea76528-b9b1-4f26-8312-edeb26702ea6';
  assert.match(sb('bind', thread), /wake-up enabled/i);
  const draft = await putNote({ text: 'Do not queue drafts', render: { size: '1080p', quality: 'final' } });
  const first = await sendNote(await putNote({ text: 'First queued send' }));
  assert.equal(first.codexWake.status, 'armed');
  for (let i = 0; i < 100 && !readQueue().length; i++) await new Promise(resolve => setTimeout(resolve, 25));
  assert.equal(readQueue().length, 1);
  const args = readQueue()[0];
  assert.deepEqual(args.slice(0, 6), ['--disable', 'daemon_auto_start', 'queue', '--thread', thread, '--message']);
  assert.match(args[6], new RegExp(`through=${first.rev}&as=codex`));
  assert.doesNotMatch(args[6], /First queued send|Do not queue drafts/);
  const second = await sendNote(draft);
  const result = await call('GET', `${agent}/wait?since=${baseline.rev}&through=${first.rev}&as=codex`);
  assert.match(result.body, /First queued send/);
  assert.doesNotMatch(result.body, /Do not queue drafts|Older than binding|listen again/i);
  const board = (await call('GET', editor)).body.board;
  assert.equal(board.notes.find(n => n.id === draft).read, null);
  const render = await call('GET', `${agent}/wait?since=${first.rev}&through=${second.rev}&as=codex`);
  assert.match(render.body, /RENDER REQUEST.*1080p.*final/);
  for (let i = 0; i < 100 && readQueue().length < 2; i++) await new Promise(resolve => setTimeout(resolve, 25));
  assert.equal(readQueue().length, 2);
  fs.writeFileSync(QUEUE_FAIL, '');
  const failed = await sendNote(await putNote({ text: 'Queue failure keeps the previous cursor' }));
  for (let i = 0; i < 100 && readQueue().length < 3; i++) await new Promise(resolve => setTimeout(resolve, 25));
  assert.equal(readQueue().length, 3);
  await new Promise(resolve => setTimeout(resolve, 1250));
  assert.match(sb('status'), new RegExp(`wake-up failed.*through revision ${second.rev}`));
  assert.equal(readQueue().length, 3, 'an ambiguous submission is not automatically queued again');
  fs.rmSync(QUEUE_FAIL);
  assert.match(sb('retry'), /retry pending sends/);
  for (let i = 0; i < 100 && readQueue().length < 4; i++) await new Promise(resolve => setTimeout(resolve, 25));
  assert.match(readQueue()[3][6], new RegExp(`since=${second.rev}&through=${failed.rev}`));
  assert.match(sb('off'), /disabled/i);
  await sendNote(await putNote({ text: 'After unbinding' }));
  await new Promise(resolve => setTimeout(resolve, 1250));
  assert.equal(readQueue().length, 4);
});

test('whole-film directions stage isolated clips on the listener model and only the parent publishes', async () => {
  const scratch = fs.mkdtempSync(path.join(HOME, 'clip-fixture-'));
  const film = path.join(scratch, 'film');
  fs.mkdirSync(film);
  fs.writeFileSync(path.join(film, 'shared.txt'), 'original');
  const preview = path.join(scratch, 'preview.mp4');
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=blue:s=1280x720:r=30:d=1', '-c:v', 'libx264', preview]);
  const worker = path.join(scratch, 'worker');
  fs.writeFileSync(worker, `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
const opts = key => args[args.indexOf(key) + 1];
if (opts('-m') !== 'fixture-listener-model' || !args.includes('default_permissions="cutroom-clip"') ||
    !args.includes('permissions.cutroom-clip.network.enabled=false') || process.env.CODEX_THREAD_ID ||
    process.env.CODEX_PERMISSION_PROFILE || process.env.CODEX_APP_TOOLS_PIPE_PATH) process.exit(1);
const direction = fs.readFileSync(0, 'utf8').split('The parent assigned this direction: ').at(-1);
fs.writeFileSync('shared.txt', direction);
fs.copyFileSync(${JSON.stringify(preview)}, '.cutroom-preview.mp4');
fs.writeFileSync(opts('--output-last-message'), JSON.stringify({summary: direction, command: 'fixture render'}));
`, { mode: 0o700 });
  const thread = '91e7b6e2-66d9-4b38-a882-69f148a17fa9';
  const sessions = path.join(scratch, 'codex', 'sessions');
  fs.mkdirSync(sessions, { recursive: true });
  fs.writeFileSync(path.join(sessions, 'fixture-' + thread + '.jsonl'), JSON.stringify({
    type: 'turn_context', payload: { model: 'fixture-listener-model', effort: 'high' },
  }) + '\n');
  const created = await call('POST', '/agent/boards', { title: 'Assignment fixture', project: film });
  assert.equal(created.status, 200);
  const slug = created.body.board;
  const editor = '/api/boards/' + slug;
  const agent = '/agent/boards/' + slug;
  await call('POST', agent + '/ops', { ops: ['Opening', 'Close-up'].map(title => ({ op: 'scene.add', scene: { title, duration: 1 } })) });
  const added = await call('POST', editor + '/ops', { ops: [{ op: 'note.add', note: { text: 'Opening: brighten. Close-up: hold.' } }] });
  const note = added.body.ops[0].note.id;
  await call('POST', editor + '/ops', { ops: [{ op: 'notes.send', ids: [note] }] });
  const received = await call('GET', agent + '/wait?since=0&as=codex&timeout=1');
  assert.match(received.body, /help\/clips/);
  assert.match((await call('GET', '/agent/help/clips')).body, /one entry per scene/i);
  const cli = (args, input) => new Promise((resolve, reject) => {
    const env = { ...process.env, SB_HOME: HOME, SB_PORT: String(PORT), SB_CLIP_HOME: path.join(scratch, 'work'),
      SB_CODEX_BIN: worker, CODEX_HOME: path.join(scratch, 'codex'), CODEX_THREAD_ID: thread,
      CODEX_PERMISSION_PROFILE: ':danger-full-access', CODEX_APP_TOOLS_PIPE_PATH: '/unused-parent-transport' };
    const child = execFile(process.execPath, [path.join(ROOT, 'sb'), '-b', slug, '--as', 'codex', 'clips', ...args],
      { env, timeout: 8000 }, (error, stdout) => error ? reject(error) : resolve(JSON.parse(stdout.slice(stdout.indexOf('{')))));
    child.stdin.end(input ? JSON.stringify(input) : '');
  });
  const plan = [{ scene: 's1', notes: [note], direction: 'Brighten opening' }, { scene: 's2', notes: [note], direction: 'Hold close-up' }];
  await assert.rejects(cli(['run', '-', '--model', 'other-model'], plan), /differs from the listener chat model/);
  const batch = await cli(['run', '-'], plan);
  assert.equal(batch.model, 'fixture-listener-model');
  assert.deepEqual(batch.tasks.map(task => task.status), ['ready', 'ready']);
  assert.equal(fs.readFileSync(path.join(film, 'shared.txt'), 'utf8'), 'original');
  for (const [i, task] of batch.tasks.entries()) {
    assert.equal(fs.readFileSync(path.join(path.dirname(task.preview), 'shared.txt'), 'utf8'), plan[i].direction);
  }
  assert.deepEqual((await call('GET', editor)).body.board.scenes.map(scene => scene.renders.length), [0, 0]);
  await assert.rejects(cli(['run', '-'], [plan[0]]), /already has an assignment/);
  await Promise.all([cli(['publish', batch.id, 's1']), cli(['publish', batch.id, 's2'])]);
  assert.deepEqual((await cli(['status', batch.id])).tasks.map(task => task.status), ['published', 'published']);
  await cli(['publish', batch.id, 's1']);
  let board = (await call('GET', editor)).body.board;
  assert.deepEqual(board.scenes.map(scene => scene.renders.length), [1, 1]);
  for (const scene of board.scenes) {
    assert.equal(scene.renders[0].meta.clipWorkerModel, 'fixture-listener-model');
    assert.equal(scene.renders[0].meta.quality, 'draft');
    assert.equal(scene.activeRender, scene.renders[0].id);
  }
  assert.equal(board.notes.find(n => n.id === note).resolved, false, 'only the parent resolves the whole-film note');
  const stale = await cli(['run', '-'], [plan[0]]);
  await call('POST', agent + '/ops', { ops: [{ op: 'scene.set', id: 's1', fields: { title: 'Changed in review' } }] });
  await assert.rejects(cli(['publish', stale.id, 's1']), /changed/);
  const staleAPI = await call('POST', agent + '/renders', { scene: 's1', path: preview, expectScene: stale.tasks[0].fingerprint });
  assert.equal(staleAPI.status, 409);
  await cli(['discard', stale.id, 's1']);
  board = (await call('GET', editor)).body.board;
  assert.deepEqual(board.scenes.map(scene => scene.renders.length), [1, 1]);
});

test('the cut: each scene from its own render, conformed to the film; or what is missing', async () => {
  assert.equal((await call('POST', '/agent/boards', { title: 'Cut test', fps: 30 })).status, 200);
  await call('POST', '/agent/boards/cut-test/ops', { ops: [
    { op: 'scene.add', scene: { title: 'Rays', duration: 1, render: { type: 'raytrace', final: '64 samples a pixel' } } },
    { op: 'scene.add', scene: { title: 'Card', duration: 0.5, render: { type: '2d' } } },
    { op: 'scene.add', scene: { title: 'Glass', duration: 0.5, render: { type: 'pathtrace', cmd: 'node glass.js' } } },
  ] });
  const make = (name, args) => { const f = path.join(HOME, name); execFileSync('ffmpeg', ['-y', '-v', 'error', ...args, f]); return f; };
  // A final clip at 24 fps (the film is 30), a final still, and only a small draft for the third.
  const clip = make('rays.mp4', ['-f', 'lavfi', '-i', 'testsrc=s=1280x720:r=24:d=0.8', '-pix_fmt', 'yuv420p']);
  const still = make('card.png', ['-f', 'lavfi', '-i', 'color=c=blue:s=1280x720', '-frames:v', '1']);
  const draft = make('glass.mp4', ['-f', 'lavfi', '-i', 'testsrc=s=640x360:r=30:d=0.5', '-pix_fmt', 'yuv420p']);
  for (const [scene, p, quality] of [['s1', clip, 'final'], ['s2', still, 'final'], ['s3', draft, 'draft']]) {
    const r = await call('POST', '/agent/boards/cut-test/renders', { scene, path: p, meta: { quality } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
  const plan = await call('GET', '/agent/boards/cut-test/cut?size=720p&quality=final&plan=1');
  assert.match(plan.body, /2 of 3 scenes have a render that fits/);
  assert.match(plan.body, /03 Glass \(s3\): MISSING \(has 640×360 draft clip\)\. Render it path traced; made with: node glass\.js/);
  assert.equal((await call('GET', '/agent/boards/cut-test/cut?size=720p&quality=final')).status, 409);
  // A partial cut lets the draft stand in; the 24 fps clip is conformed to the film's 30, the short one holds.
  const cut = await call('GET', '/agent/boards/cut-test/cut?size=720p&quality=final&partial=1&format=json');
  assert.equal(cut.status, 200, JSON.stringify(cut.body));
  const v = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-select_streams', 'v', '-show_entries', 'stream=width,height,nb_read_frames,r_frame_rate,color_primaries', '-of', 'json', cut.body.path]).toString()).streams[0];
  assert.deepEqual([v.width, v.height, v.r_frame_rate, +v.nb_read_frames, v.color_primaries], [1280, 720, '30/1', 60, 'bt709']);
  // The editor asks where it stands, and gets the same file.
  const st = await call('GET', '/api/boards/cut-test/cut?size=720p&quality=final&partial=1');
  assert.equal(st.body.state, 'done', JSON.stringify(st.body));
  assert.equal(st.body.ready, 2);
});

test('the board stays current: a resolved note with nothing new on its scene, and a finished scene still on its sketch', async () => {
  await call('POST', '/agent/boards', { title: 'Current' });
  await call('POST', '/agent/boards/current/ops', { ops: [
    { op: 'scene.add', scene: { title: 'One', duration: 1, sketch: '<circle cx="800" cy="450" r="100"/>' } },
    { op: 'scene.add', scene: { title: 'Two', duration: 1 } },
  ] });
  const send = async (scene, text) => {
    const added = await call('POST', '/api/boards/current/ops', { ops: [{ op: 'note.add', note: { scene, text, author: 'you' } }] });
    const id = added.body.ops[0].note.id;
    await call('POST', '/api/boards/current/ops', { ops: [{ op: 'notes.send', ids: [id] }] });
    return id;
  };
  // Resolved with nothing new on the scene: the reply says the board still plays it as it was.
  const n1 = await send('s1', 'Make it red');
  const done = await call('POST', '/agent/boards/current/ops', { ops: [{ op: 'note.set', id: n1, fields: { resolved: true } }] });
  assert.match(done.body.check, new RegExp(`${n1} on s1: nothing new is on the scene since the note was sent`));
  // With its new preview on first, no warning.
  const n2 = await send('s1', 'Redder');
  const png = path.join(HOME, 'current.png');
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=1280x720', '-frames:v', '1', png]);
  await call('POST', '/agent/boards/current/renders', { scene: 's1', path: png, meta: { cmd: 'node render.js still', quality: 'draft' } });
  const ok = await call('POST', '/agent/boards/current/ops', { ops: [{ op: 'note.set', id: n2, fields: { resolved: true } }] });
  assert.equal(ok.body.check, undefined);
  // A scene marked review that still plays only its card is listed until its preview is on.
  const review = await call('POST', '/agent/boards/current/ops', { ops: [{ op: 'scene.set', id: 's2', fields: { status: 'review' } }] });
  assert.match(review.body.todo, /a render to play \(its status says it is finished, but it plays a sketch or its card: put its preview on\) on s2/);
});

test('scenes the user deleted and Claude brought back are no change to send', async () => {
  await call('POST', '/agent/boards', { title: 'Put back' });
  await call('POST', '/agent/boards/put-back/ops', { ops: [
    { op: 'scene.add', scene: { title: 'One', duration: 1 } },
    { op: 'scene.add', scene: { title: 'Two', duration: 1 } },
    { op: 'scene.add', scene: { title: 'Three', duration: 1 } },
  ] });
  const changes = async () => (await call('GET', '/api/boards')).body.boards.find(b => b.slug === 'put-back').changes;
  const since = (await call('GET', '/agent/boards/put-back?format=json')).body.rev;
  // The user deletes two scenes in the editor; Claude brings both back with the log's inverse ops, as sb apply does.
  for (const id of ['s3', 's2']) await call('POST', '/api/boards/put-back/ops', { ops: [{ op: 'scene.remove', id }], author: 'you' });
  assert.equal(await changes(), 2);
  const undo = (await call('GET', `/agent/boards/put-back/log?since=${since}&format=json`)).body.entries.reverse().flatMap(e => e.inverse);
  await call('POST', '/api/boards/put-back/ops', { ops: undo, author: 'claude' });
  assert.equal(await changes(), 0, 'the board is as it was at the last send');
  assert.equal((await call('GET', '/agent/boards/put-back?format=json')).body.edits, undefined);
  // A note sent now goes alone.
  await call('POST', '/api/boards/put-back/ops', { ops: [{ op: 'note.add', note: { scene: 's1', text: 'Warmer' } }], author: 'you' });
  await call('POST', '/api/boards/put-back/ops', { ops: [{ op: 'notes.send' }], author: 'you' });
  const sent = await call('GET', `/agent/boards/put-back/wait?on=send&since=${since}&timeout=5`);
  assert.match(sent.body, /^The user sent you 1 note on “Put back”/);
  assert.doesNotMatch(sent.body, /Their own changes/);
});
