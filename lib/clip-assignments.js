import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import * as store from './store.js';
import { activeRender, findScene, placement, renderSize, sceneRender } from './ops.js';
import { probe } from './media.js';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const CLIP = /^s\d+$/;
const PREVIEW = '.cutroom-preview.mp4';
const WORKERS = 3;
const TIMEOUT = 20 * 60_000;
const SCHEMA = {
  type: 'object',
  properties: { summary: { type: 'string' }, command: { type: 'string' } },
  required: ['summary', 'command'],
  additionalProperties: false,
};

function save(file, value) {
  const tmp = file + '.' + randomUUID() + '.tmp';
  try {
    fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
    fs.renameSync(tmp, file);
  } finally { fs.rmSync(tmp, { force: true }); }
}

const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const inside = (parent, child) => child === parent || child.startsWith(parent + path.sep);
const artifacts = () => path.resolve(process.env.SB_CLIP_HOME || path.join(os.homedir(), '.cache', 'cutroom', 'clips'));
const clipDir = (dir, id) => path.join(dir, id);
const claims = slug => path.join(store.dir(slug), '.clip-assignments');
const taskFile = (dir, id) => path.join(dir, id + '.json');

// Include shared settings and this clip's position, so independent uploads to other clips
// can proceed while a change to this clip or its timing requires another review.
export function sceneFingerprint(board, id) {
  const clip = findScene(board, id);
  if (!clip) return null;
  return createHash('sha256').update(JSON.stringify({
    clip, position: placement(board, id), project: board.project, fps: board.fps,
    width: board.width, height: board.height, render: board.render, audio: board.audio,
  })).digest('hex');
}

export async function listenerModel(explicit) {
  const thread = process.env.CODEX_THREAD_ID;
  const sessions = path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'sessions');
  let context;
  if (UUID.test(thread || '') && fs.existsSync(sessions)) {
    const file = fs.readdirSync(sessions, { recursive: true }).find(entry => path.basename(entry).endsWith(thread + '.jsonl'));
    if (file) {
      const lines = createInterface({ input: fs.createReadStream(path.join(sessions, file)), crlfDelay: Infinity });
      for await (const line of lines) {
        try {
          const event = JSON.parse(line);
          if (event.type === 'turn_context' && event.payload?.model) context = event.payload;
        } catch { /* the active turn may still be appending its last line */ }
      }
    }
  }
  if (context && explicit && explicit !== context.model) throw new Error('The requested model differs from the listener chat model.');
  const model = context?.model || explicit;
  if (!model) throw new Error('Cannot read the listener model. Pass --model with the actual model of the active listener chat.');
  return { model, effort: context?.effort };
}

function release(slug, scene, batch) {
  const lock = path.join(claims(slug), scene);
  try {
    if (fs.readFileSync(lock, 'utf8') === batch) fs.unlinkSync(lock);
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
}

function running(pid) {
  try { process.kill(pid, 0); return true; }
  catch (error) { if (error.code === 'ESRCH') return false; throw error; }
}

function validatePlan(board, plan) {
  if (!Array.isArray(plan) || !plan.length) throw new Error('Pass a JSON array of clip assignments.');
  const seen = new Set();
  return plan.map(item => {
    if (!item || !CLIP.test(item.scene) || seen.has(item.scene)) throw new Error('Each assignment needs a different scene ID.');
    const scene = findScene(board, item.scene);
    if (!scene) throw new Error('Unknown scene: ' + item.scene);
    if (typeof item.direction !== 'string' || !item.direction.trim()) throw new Error('Missing clip direction for ' + item.scene);
    if (!Array.isArray(item.notes) || !item.notes.length || item.notes.some(id => {
      const note = board.notes.find(n => n.id === id);
      return !note?.sent || note.resolved || note.author !== 'you' || (note.scene && note.scene !== scene.id);
    })) throw new Error('Use open, sent user notes for this clip or the whole film: ' + item.scene);
    seen.add(item.scene);
    return { scene: scene.id, notes: item.notes, direction: item.direction.trim(), fingerprint: sceneFingerprint(board, scene.id), status: 'waiting' };
  });
}

function workerPrompt(board, slug, task) {
  const scene = findScene(board, task.scene);
  const at = placement(board, scene.id);
  const { w, h } = renderSize(board, '720p');
  const version = activeRender(scene);
  const picture = version ? path.join(store.dir(slug), version.file) : null;
  const marks = board.notes.filter(n => task.notes.includes(n.id) && n.scene === scene.id && n.markup?.image)
    .map(n => path.join(store.dir(slug), n.markup.image));
  return [
    'You are a Cutroom clip worker. Work only on this assigned clip in the isolated film copy provided.',
    'Keep the shared soundtrack, other clips, timeline placement and clip duration as supplied. The parent reviews your work and publishes it.',
    'Use the working copy for source edits and assets. Report any change that needs the parent to coordinate with another clip.',
    'Stage the rendered draft as ' + PREVIEW + ' in the working directory. Return a summary of your changes and the reproducible command used.',
    'Clip context: ' + JSON.stringify({ id: scene.id, title: scene.title, start: at.start, duration: scene.duration,
      fps: board.fps, width: w, height: h, picture: scene.picture, sound: scene.sound, render: sceneRender(board, scene), reference: picture, markedFrames: marks }),
    'The parent assigned this direction: ' + task.direction,
  ].join('\n');
}

function runWorker(work, schema, log, result, model, effort, prompt) {
  const args = ['exec', '--ephemeral', '--ignore-user-config', '--skip-git-repo-check', '-C', work,
    '-m', model, '--disable', 'plugins', '--disable', 'hooks',
    '--disable', 'memories', '--disable', 'multi_agent', '--disable', 'request_permissions_tool',
    '--disable', 'network_proxy', '--disable', 'system_proxy_fallback', '-c', 'approval_policy="never"',
    '-c', 'default_permissions="cutroom-clip"',
    '-c', 'permissions.cutroom-clip.filesystem={":root"="read",":workspace_roots"={"."="write"}}',
    '-c', 'permissions.cutroom-clip.network.enabled=false',
    '--output-schema', schema, '--output-last-message', result, '--json'];
  if (/^(none|minimal|low|medium|high|xhigh|max|ultra)$/.test(effort || '')) args.push('-c', 'model_reasoning_effort=' + JSON.stringify(effort));
  const tmp = path.join(work, '.cutroom-tmp');
  fs.mkdirSync(tmp, { recursive: true });
  // The listener's process carries desktop transport and permission variables. The child
  // should resolve its own tools and use the clip profile instead of inheriting that transport.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('CODEX_') || key === 'CODEX_HOME'));
  env.TMPDIR = tmp;
  const fd = fs.openSync(log, 'w', 0o600);
  let child;
  try {
    const codex = process.env.SB_CODEX_BIN || process.env.CODEX_APP_RUNTIME_CLI_PATH || 'codex';
    child = spawn(codex, [...args, '-'], {
      cwd: work, env, stdio: ['pipe', fd, fd],
    });
  } finally { fs.closeSync(fd); }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => child.kill('SIGTERM'), TIMEOUT);
    child.stdin.on('error', () => {}); // if the CLI exits early, close/error carries the result
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('close', (code, signal) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error('Codex worker exited with ' + (signal || code)));
    });
    child.stdin.end(prompt);
  });
}

async function checkPreview(work, board, scene) {
  const file = path.join(work, PREVIEW);
  if (!fs.lstatSync(file, { throwIfNoEntry: false })?.isFile()) throw new Error('Worker did not stage a regular ' + PREVIEW);
  const media = await probe(file);
  const { w, h } = renderSize(board, '720p');
  if (media.width !== w || media.height !== h || !media.duration ||
      Math.abs(media.duration - scene.duration) > 1 / board.fps + 0.01) {
    throw new Error('Preview must match the assigned clip duration and the board’s 720p frame: ' + w + '×' + h);
  }
  return file;
}

export async function assignClips({ slug, plan, model: explicit }) {
  const board = store.read(slug);
  const tasks = validatePlan(board, plan);
  const { model, effort } = await listenerModel(explicit);
  if (!board.project) throw new Error('Set the board’s film project folder before assigning clips.');
  const project = fs.realpathSync(board.project);
  const home = artifacts();
  if (inside(store.ROOT, home) || inside(project, home) || inside(store.ROOT, project)) {
    throw new Error('The film project and assignment workspaces need separate locations outside the Cutroom checkout.');
  }
  const id = randomUUID();
  const dir = path.join(home, slug, id);
  const manifest = path.join(dir, 'batch.json');
  const baseline = path.join(dir, 'baseline');
  const batch = { id, slug, model, project, baseline, runnerPid: process.pid, tasks };
  fs.mkdirSync(claims(slug), { recursive: true, mode: 0o700 });
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const held = [];
  const schema = path.join(dir, 'result-schema.json');
  try {
    for (const task of tasks) {
      const lock = path.join(claims(slug), task.scene);
      try { fs.writeFileSync(lock, id, { flag: 'wx', mode: 0o600 }); }
      catch (error) {
        if (error.code !== 'EEXIST') throw error;
        throw new Error(task.scene + ' already has an assignment in batch ' + fs.readFileSync(lock, 'utf8'));
      }
      held.push(task.scene);
    }
    save(manifest, batch);
    save(schema, SCHEMA);
    fs.cpSync(project, baseline, { recursive: true, verbatimSymlinks: true, mode: fs.constants.COPYFILE_FICLONE,
      filter: file => !['.git', '.codex', '.agents', '.claude', PREVIEW, '.cutroom-tmp'].includes(path.basename(file)) });
  } catch (error) {
    for (const scene of held) release(slug, scene, id);
    throw error;
  }
  console.log('Clip batch ' + id + ' · ' + model + ' · ' + dir);
  let next = 0, attempts = 0, failures = 0;
  async function lane() {
    while (next < tasks.length && !(attempts > 10 && failures * 2 > attempts)) {
      const task = tasks[next++];
      const stage = clipDir(dir, task.scene);
      const work = path.join(stage, 'project');
      const result = path.join(stage, 'result.json');
      task.workspace = work;
      try {
        fs.mkdirSync(stage, { mode: 0o700 });
        fs.cpSync(baseline, work, { recursive: true, verbatimSymlinks: true, mode: fs.constants.COPYFILE_FICLONE });
        task.status = 'running';
        save(taskFile(dir, task.scene), task);
        attempts++;
        try {
          await runWorker(work, schema, path.join(stage, 'worker.jsonl'), result, model, effort, workerPrompt(board, slug, task));
          const review = read(result);
          if (!review.summary?.trim() || !review.command?.trim()) throw new Error('Worker did not report a summary and render command.');
          task.preview = await checkPreview(work, board, findScene(board, task.scene));
          task.digest = await digest(task.preview);
          task.summary = review.summary;
          task.command = review.command;
          task.status = 'ready';
        } catch (error) {
          failures++;
          throw error;
        }
      } catch (error) {
        task.status = 'failed';
        task.error = error.message;
        release(slug, task.scene, id);
      }
      save(taskFile(dir, task.scene), task);
    }
  }
  await Promise.all(Array.from({ length: Math.min(tasks.length, WORKERS) }, lane));
  for (const task of tasks.slice(next)) {
    task.status = 'skipped';
    task.error = 'Stopped starting workers because more than half of over 10 attempts failed.';
    save(taskFile(dir, task.scene), task);
    release(slug, task.scene, id);
  }
  return batch;
}

async function digest(file) {
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

export async function clipBatch({ slug, id, scene, action, base, as }) {
  if (!UUID.test(id || '')) throw new Error('Pass a clip batch UUID.');
  const dir = path.join(artifacts(), slug, id);
  const manifest = path.join(dir, 'batch.json');
  const batch = read(manifest);
  if (action === 'status') return loadTaskStates(dir, batch);
  if (!batch.tasks.some(task => task.scene === scene)) throw new Error('This batch has no assignment for ' + scene);
  const review = path.join(dir, scene + '.review-lock');
  try { fs.writeFileSync(review, String(process.pid), { flag: 'wx', mode: 0o600 }); }
  catch (error) {
    if (error.code === 'EEXIST') throw new Error('A review operation has the clip locked. Check the operation before retrying.');
    throw error;
  }
  try { return await reviewClip({ dir, batch: loadTaskStates(dir, batch), slug, id, scene, action, base, as }); }
  finally { fs.rmSync(review, { force: true }); }
}

function loadTaskStates(dir, batch) {
  batch.tasks = batch.tasks.map(task => fs.existsSync(taskFile(dir, task.scene)) ? read(taskFile(dir, task.scene)) : task);
  return batch;
}

async function reviewClip({ dir, batch, slug, id, scene, action, base, as }) {
  const task = batch.tasks.find(t => t.scene === scene);
  if (action === 'discard') {
    const abandoned = ['waiting', 'running'].includes(task.status) && !running(batch.runnerPid);
    if (!abandoned && task.status !== 'ready') throw new Error('Discard requires a ready preview or an abandoned worker.');
    task.status = 'discarded';
    save(taskFile(dir, scene), task);
    release(slug, scene, id);
    return batch;
  }
  if (action === 'publish' && task.status === 'published') return batch;
  if (action !== 'publish' || task.status !== 'ready') throw new Error('Publish requires a completed preview awaiting review.');
  const board = store.read(slug);
  const version = findScene(board, scene)?.renders.find(r => r.meta?.clipAssignment === id);
  if (!version) {
    if (fs.readFileSync(path.join(claims(slug), scene), 'utf8') !== id) throw new Error('This batch no longer owns the clip assignment.');
    if (sceneFingerprint(board, scene) !== task.fingerprint) throw new Error('The assigned clip or shared render settings changed. Review and rerun against the new board.');
    const preview = await checkPreview(path.join(clipDir(dir, scene), 'project'), board, findScene(board, scene));
    if (task.digest !== await digest(preview)) throw new Error('The staged preview changed after the worker finished.');
    const response = await fetch(base + '/agent/boards/' + encodeURIComponent(slug) + '/renders', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ scene, as, path: preview, expectScene: task.fingerprint, activate: true,
        caption: task.summary, meta: { cmd: task.command, quality: 'draft', clipAssignment: id, clipWorkerModel: batch.model } }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Preview publication failed.');
  }
  task.status = 'published';
  save(taskFile(dir, scene), task);
  release(slug, scene, id);
  return batch;
}
