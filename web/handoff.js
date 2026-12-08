// Board presence, pinging a session, and copying handoff instructions for the selected app.

import { S, on, activeSay } from './store.js';
import { h, modal, ago, toast, authorName } from './util.js';
import { icons } from './icons.js';

let card = null;
let pending = null; // a board to hand over as soon as it opens
let preferredAgent = 'claude';
try { if (localStorage.getItem('sb.handoffAgent') === 'codex') preferredAgent = 'codex'; } catch {}

// `sent` names notes just sent while nobody was listening ("2 notes", "a render request").
export function handOff({ sent = null } = {}) {
  if (!S.board) return;
  card?.close();
  const slug = S.slug, { title, owner } = S.board;
  let agent = preferredAgent;
  let request, loading;
  const message = h('textarea.field.handoff-text', { readOnly: true, rows: 4, 'aria-label': 'Handoff message' });
  const copy = h('button.text-btn.primary', {
    onclick: async () => {
      const copiedRequest = request;
      try { await navigator.clipboard.writeText(message.value); } catch {
        if (!current(copiedRequest)) return;
        message.select();
        if (!document.execCommand('copy')) return toast('Copy the selected message manually', { err: true });
      }
      if (current(copiedRequest)) copy.textContent = 'Copied';
    },
  }, 'Copy message');
  const choices = Object.entries({ claude: 'Claude Code', codex: 'Codex' }).map(([value, label]) => [value,
    h('button', { type: 'button', onclick: () => {
      if (agent === value) return;
      agent = preferredAgent = value;
      try { localStorage.setItem('sb.handoffAgent', value); } catch {}
      load();
    } }, label),
  ]);
  const status = h('div.handoff-status', { role: 'status' });
  const codexHint = h('p', S.presence.codexWake?.status === 'failed'
    ? 'Automatic wake-up needs attention. Use the handoff below or check sb wake status.'
    : S.presence.codexWake ? 'This board queues each Send for its linked Codex chat.'
      : 'Keep the Codex turn open or bind this board to a chat with sb wake bind.');
  const titleText = sent ? 'Sent while no agent was listening' : owner ? `Resume “${title}” with an agent` : `Hand “${title}” to an agent`;
  const el = h('div.handoff', { role: 'dialog', 'aria-labelledby': 'handoffTitle' },
    h('h2#handoffTitle', titleText),
    h('div.seg.handoff-clients', { role: 'group', 'aria-label': 'Agent app' }, choices.map(([, button]) => button)),
    h('p', sent
      ? 'Paste this into a session in the selected app to pick up what you sent and listen for your next notes.'
      : 'Paste this into a session in the selected app. You can use an open session or start a new one.'),
    codexHint, message,
    status,
    h('div.row', h('button.text-btn', { onclick: () => close() }, 'Close'), copy));
  const closeModal = modal([el]);
  function close() {
    request?.abort();
    closeModal();
  }
  function current(controller) {
    return !controller.signal.aborted && el.isConnected && S.slug === slug;
  }
  function update() {
    if (loading) status.replaceChildren(h('span.wait', h('span.spin'), 'Loading handoff message…'));
    else if (!message.value) status.replaceChildren('Couldn’t load the handoff message. ', h('button.link', { onclick: load }, 'Retry'));
    else if (S.presence.watching > 0) status.replaceChildren(h('span.ok', h('span', { html: icons.check }), 'An agent is listening on this board.'));
    else status.replaceChildren(h('span.wait', 'No agent is listening on this board yet.'));
  }
  async function load() {
    request?.abort();
    const controller = request = new AbortController();
    const params = new URLSearchParams({ agent });
    if (sent) params.set('sent', sent);
    for (const [value, button] of choices) {
      button.classList.toggle('on', value === agent);
      button.setAttribute('aria-pressed', String(value === agent));
    }
    codexHint.hidden = agent !== 'codex';
    message.value = '';
    message.style.height = '';
    copy.disabled = true;
    copy.textContent = 'Copy message';
    loading = true;
    update();
    try {
      const r = await fetch(`/api/boards/${encodeURIComponent(slug)}/handoff?${params}`, { signal: controller.signal });
      const { text } = await r.json();
      if (!r.ok || typeof text !== 'string' || !text) throw new Error('No handoff message received');
      if (!current(controller)) return;
      message.value = text;
      message.style.height = `${Math.min(360, message.scrollHeight + 2)}px`;
      copy.disabled = false;
    } catch {
      if (!current(controller)) return;
    }
    loading = false;
    update();
  }
  card = { el, slug, close, update };
  load();
  choices.find(([value]) => value === agent)[1].focus();
}

// Whether an agent has this board, from the server's presence `p`: listening for notes (a green light that
// pings), working on notes it was given (orange: what you send now reaches it when it's done), not
// listening (red), or no session yet (grey). `word` names the state; `tip` says what it means for you.
export function agentState(owner, p = S.presence) {
  if (p.watching > 0 || (p.answeringUntil || 0) > Date.now()) return { key: 'listening', light: 'is-on is-live', word: 'Listening', tip: 'An agent is listening for your notes.' };
  if ((p.busyUntil || 0) > Date.now()) return { key: 'busy', light: 'is-work', word: 'Working', tip: 'New notes are queued until an agent listens again.' };
  if (owner) return { key: 'away', light: 'is-off', word: 'Not listening', tip: 'Your notes are queued until an agent listens again.' };
  return { key: 'none', light: 'is-none', word: 'No session yet', tip: 'No agent session has this board yet.' };
}
export const reachable = (owner, p = S.presence) => ['listening', 'busy'].includes(agentState(owner, p).key);

// Clicking the presence light pings a session that's there or offers the handoff dialog.
export const agentAct = () => (reachable(S.board?.owner) ? ping() : handOff());

// Find the session's window among several: it says which board it's on, in that window. A session
// waiting for notes hears it at once; a busy one when it's done.
export async function ping() {
  const slug = S.slug;
  try {
    const r = await fetch(`/api/boards/${encodeURIComponent(slug)}/ping`, { method: 'POST' });
    if (!r.ok) throw new Error('Ping failed');
    const { heardNow } = await r.json();
    if (S.slug === slug) toast(heardNow ? 'Pinged: look for the reply in your agent session' : 'Ping queued for the next time an agent listens');
  } catch {
    if (S.slug === slug) toast('The ping didn’t go through', { err: true });
  }
}

// The card on the presence light: the board's owner, status and available actions.
export function presenceCard() {
  const b = S.board;
  if (!b) return null;
  const p = S.presence, st = agentState(b.owner, p), say = activeSay();
  const pinged = p.ping && Date.now() - p.ping.at < 10 * 60_000 ? p.ping : null;
  const near = st.key === 'listening' || st.key === 'busy';
  return [
    h('div.tip-head', h('i.light', { class: st.light }), st.word),
    b.owner && h('div.tip-who', `Owner: ${b.owner}`),
    h('div.tip-text', st.tip),
    p.codexWake && h('div.tip-sub', p.codexWake.status === 'failed' ? 'Codex wake-up needs attention. Open the handoff for details.' : 'Automatic Codex wake-up is enabled.'),
    say && h('div.tip-say', `${authorName(say.author || 'agent')}: ${say.text}`),
    st.key === 'busy' && p.lastAgentAt > 0 && h('div.tip-sub', `Last heard from ${ago(new Date(p.lastAgentAt).toISOString())}`),
    pinged && near && h('div.tip-ping', pinged.heard ? 'Look for the ping reply in your agent session.' : 'Ping queued for the next time an agent listens.'),
    h('div.tip-actions',
      near && h('button.text-btn', { onclick: ping, title: 'Ping the agent to find its session' }, pinged ? 'Ping again' : 'Ping'),
      h('button.text-btn', { onclick: () => handOff() }, b.owner ? 'Handoff…' : 'Hand to an agent…')),
  ];
}

// After making a board: hand it over once the editor has opened it.
export const handOffWhenOpen = slug => { pending = slug; };

on('presence', () => card?.el.isConnected && card.slug === S.slug && card.update());
on('board-opening', () => { card?.close(); card = null; });
on('board-deleted', slug => { if (card?.slug === slug) { card.close(); card = null; } });
on('open', () => { if (pending && pending === S.slug) { pending = null; handOff(); } });
