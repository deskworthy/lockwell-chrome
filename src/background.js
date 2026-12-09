// The service worker: answers the page script. A page never names its own address; every
// request uses the frame's address as Chrome reports it (sender.url), so a page can only ask
// for logins of its own site. A login caught from a sent form waits here, in session memory
// only, until the next page in the same tab offers to save it.

import { ask, status } from './lockwell.js';

const WAIT_MS = 5 * 60 * 1000;

const pendingKey = (tabId) => `pending:${tabId}`;

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

async function never() {
  const { never } = await chrome.storage.local.get('never');
  return never || [];
}

async function pending(tabId) {
  const key = pendingKey(tabId);
  const { [key]: p } = await chrome.storage.session.get(key);
  if (!p || Date.now() - p.at > WAIT_MS) return null;
  if ((await never()).includes(hostOf(p.url))) return null;
  return p;
}

async function drop(tabId) {
  await chrome.storage.session.remove(pendingKey(tabId));
}

/** What the save prompt shows: Save for a new login, Update for a changed password. */
async function offer(tabId) {
  const p = await pending(tabId);
  if (!p) return null;
  const found = await ask({ type: 'logins', url: p.url });
  if (!found.ok) return null;
  const site = hostOf(p.url);
  const same = found.value.logins.find((l) => l.username === p.username);
  if (same) {
    const known = await ask({ type: 'fill', vault: same.vault, id: same.id, url: p.url });
    if (known.ok && known.value.password === p.password) {
      await drop(tabId);
      return null;
    }
    return { mode: 'update', site, item: same, length: p.password.length };
  }
  const vaults = await ask({ type: 'vaults' });
  if (!vaults.ok || vaults.value.vaults.length === 0) return null;
  return {
    mode: 'save',
    site,
    username: p.username,
    length: p.password.length,
    vaults: vaults.value.vaults,
  };
}

async function save(tabId, vault) {
  const p = await pending(tabId);
  if (!p) return { ok: false };
  const answer = await ask({
    type: 'save',
    url: p.url,
    username: p.username,
    password: p.password,
    vault,
  });
  await drop(tabId);
  return answer;
}

async function update(tabId, vault, id) {
  const p = await pending(tabId);
  if (!p) return { ok: false };
  const answer = await ask({ type: 'update', vault, id, password: p.password });
  await drop(tabId);
  return answer;
}

async function neverHere(tabId) {
  const p = await pending(tabId);
  if (p) {
    const list = await never();
    await chrome.storage.local.set({ never: [...new Set([...list, hostOf(p.url)])] });
  }
  await drop(tabId);
  return { ok: true };
}

async function logins(url) {
  const state = await status();
  if (state !== 'unlocked') return { state, logins: [] };
  const answer = await ask({ type: 'logins', url });
  if (!answer.ok) return { state: answer.problem || 'notOpen', logins: [] };
  return { state, logins: answer.value.logins, fillable: answer.value.fillable };
}

const HANDLERS = {
  logins: (m, s) => logins(s.url),
  fill: (m, s) => ask({ type: 'fill', vault: m.vault, id: m.id, url: s.url }),
  generate: (m) => ask({ type: 'generate', characters: !!m.characters }),
  unlock: () => ask({ type: 'unlock' }),
  captured: async (m, s) => {
    if (!m.password || !s.tab) return { ok: false };
    const before = await pending(s.tab.id);
    // A sent form whose username field was left out keeps the one noted earlier.
    const username = m.username || (before && before.password === m.password ? before.username : '');
    const entry = { url: s.url, username, password: m.password, at: Date.now() };
    await chrome.storage.session.set({ [pendingKey(s.tab.id)]: entry });
    return { ok: true };
  },
  // A generated password is kept the moment it is filled, so the save prompt still comes
  // if the form is sent in several steps or the page sends it without a submit.
  generated: async (m, s) => {
    if (!m.password || !s.tab) return { ok: false };
    const entry = { url: s.url, username: '', password: m.password, at: Date.now() };
    await chrome.storage.session.set({ [pendingKey(s.tab.id)]: entry });
    return { ok: true };
  },
  offer: (m, s) => (s.tab ? offer(s.tab.id) : null),
  save: (m, s) => save(s.tab.id, m.vault),
  update: (m, s) => update(s.tab.id, m.vault, m.id),
  dismiss: (m, s) => drop(s.tab.id).then(() => ({ ok: true })),
  never: (m, s) => neverHere(s.tab.id),
};

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  const handler = HANDLERS[message && message.type];
  if (!handler || sender.id !== chrome.runtime.id) return false;
  Promise.resolve(handler(message, sender)).then(reply, () => reply({ ok: false }));
  return true;
});

chrome.tabs.onRemoved.addListener((tabId) => {
  void drop(tabId);
});
