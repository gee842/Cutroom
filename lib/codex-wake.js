import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import * as store from './store.js';

const exec = promisify(execFile);
const threadId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const file = (slug, kind) => path.join(store.dir(slug), `.codex-wake-${kind}.json`);

function read(slug, kind) {
  try { return JSON.parse(fs.readFileSync(file(slug, kind), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

function write(slug, kind, value) {
  const dest = file(slug, kind), temp = `${dest}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temp, JSON.stringify(value) + '\n', { mode: 0o600 });
    fs.renameSync(temp, dest);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

function state(slug, binding) {
  const previous = read(slug, 'state');
  return previous?.bindingId === binding.id ? previous : { bindingId: binding.id, cursor: binding.since, status: 'armed' };
}

export function configureWake(slug, action, target) {
  const board = store.read(slug);
  const binding = read(slug, 'binding');
  if (action === 'off') {
    fs.rmSync(file(slug, 'binding'), { force: true });
    return 'Codex wake-up disabled.';
  }
  if (action === 'bind') {
    if (!threadId.test(target || '')) throw new Error('pass the Codex chat UUID from its link');
    if (target !== binding?.thread) write(slug, 'binding', { id: randomUUID(), thread: target, since: board.rev });
    return `Codex wake-up enabled for ${target} on ${slug}.`;
  }
  if (action === 'retry') {
    const current = binding && state(slug, binding);
    if (current?.status !== 'failed') throw new Error('wake retry requires a failed submission');
    write(slug, 'binding', { ...binding, id: randomUUID(), since: current.cursor });
    return 'Codex wake-up will retry pending sends.';
  }
  if (action !== 'status') throw new Error('use wake bind <chat-uuid>, status, retry or off');
  if (!binding) return 'Codex wake-up disabled.';
  const current = state(slug, binding);
  return `Codex wake-up ${current.status} · chat ${binding.thread} · queued through revision ${current.cursor}` +
    (current.error ? `\n${current.error}` : '');
}

export function wakeStatus(slug) {
  try {
    const binding = read(slug, 'binding');
    if (binding) {
      const current = state(slug, binding);
      return { status: current.status, cursor: current.cursor };
    }
  } catch {
    return { status: 'failed' };
  }
  return null;
}

// Watch the committed board log so a server restart before dispatch does not lose a Send.
export function startWakeWorker({ boards, base, changed }) {
  const inFlight = new Set();
  const checked = new Map();
  const report = (slug, value) => { write(slug, 'state', value); changed(slug); };
  async function dispatch(slug) {
    const binding = read(slug, 'binding');
    if (!binding || !threadId.test(binding.thread)) return;
    const current = state(slug, binding);
    if (current.status === 'sending') {
      report(slug, { ...current, status: 'failed', error: 'Cutroom restarted during queue submission. Check the chat before reconnecting.' });
      return;
    }
    if (current.status === 'failed') return;
    const log = fs.statSync(path.join(store.dir(slug), 'log.jsonl'), { throwIfNoEntry: false });
    if (!log) return;
    const checkpoint = `${binding.id}:${current.cursor}:${log.mtimeMs}:${log.size}`;
    if (checked.get(slug) === checkpoint) return;
    checked.set(slug, checkpoint);
    const latest = store.readLog(slug, { since: current.cursor, limit: Infinity })
      .findLast(entry => entry.author === 'you' && entry.ops?.some(op => op.op === 'notes.send'));
    if (!latest) return;
    const attempt = { ...current, status: 'sending' };
    report(slug, attempt);
    const api = `${base}/agent/boards/${encodeURIComponent(slug)}`;
    const url = `${api}/wait?since=${current.cursor}&through=${latest.rev}&as=codex`;
    const message = `Cutroom sent storyboard notes to this chat. Open ${url} through the local agent API and handle the directions in that exact revision range. Begin any open notes, reply and resolve them when done. In agent writes use "as":"codex". Acknowledge the result in this chat. This board has automatic wake-up, so finish the turn after handling this batch. The next Send will arrive as a new prompt.`;
    try {
      await exec(process.env.SB_CODEX_BIN || 'codex', ['--disable', 'daemon_auto_start', 'queue', '--thread', binding.thread, '--message', message], { timeout: 15000 });
      report(slug, { bindingId: binding.id, cursor: latest.rev, status: 'queued' });
    } catch (error) {
      // CLI failures can be ambiguous. Leave the cursor in place and stop submissions until reviewed.
      const detail = error.code === 'ENOENT' ? 'Codex CLI not found.' : 'Codex did not confirm the queue submission.';
      report(slug, { ...attempt, status: 'failed', error: `${detail} Check the destination chat before reconnecting.` });
    }
  }
  return setInterval(() => {
    for (const slug of boards()) {
      if (inFlight.has(slug)) continue;
      inFlight.add(slug);
      dispatch(slug)
        .catch(error => console.warn(`[${slug}] Codex wake-up: ${error.message}`))
        .finally(() => inFlight.delete(slug));
    }
  }, 1000).unref();
}
