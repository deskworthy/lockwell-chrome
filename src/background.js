// The service worker: answers the page script. A page never names its own address; every
// request uses the frame's address as Chrome reports it (sender.url), so a page can only ask
// for logins of its own site. A login caught from a sent form waits here, in session memory
// only, until the next page in the same tab offers to save it.

import { ask, status } from './lockwell.js';
import * as passkeys from './passkeys.js';

const WAIT_MS = 5 * 60 * 1000;

const pendingKey = (tabId) => `pending:${tabId}`;

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/** The registrable part of a host, the same rule as the app's (site.rs): "example.co.uk" for
 *  "app.example.co.uk". */
function siteOf(url) {
  const labels = hostOf(url).split('.');
  const n = labels.length;
  const twoPart = n >= 3 && labels[n - 2].length <= 3 && labels[n - 1].length === 2;
  return labels.slice(twoPart ? -3 : -2).join('.');
}

// A login sent this recently is offered on any site, for a sign-in that ends on another
// site; an older one only on its own site, so it never turns up somewhere unrelated.
const FRESH_MS = 20 * 1000;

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

/** Whether a stored login already holds this password, so there is nothing to save. */
async function holds(login, p) {
  const known = await ask({ type: 'fill', vault: login.vault, id: login.id, url: p.url });
  return known.ok && known.value.password === p.password;
}

/** What the save prompt shows on a page: Save for a new login, Update for a changed password
 *  of the login for this exact host, or Locked when Lockwell must be unlocked first. */
async function offer(tabId, pageUrl) {
  const p = await pending(tabId);
  if (!p) return null;
  if (Date.now() - p.at > FRESH_MS && siteOf(pageUrl) !== siteOf(p.url)) return null;
  const site = hostOf(p.url);
  const found = await ask({ type: 'logins', url: p.url });
  if (!found.ok) {
    const waits = found.problem === 'locked' || found.problem === 'notOpen';
    return waits ? { mode: 'locked', site, closed: found.problem === 'notOpen' } : null;
  }
  const mine = found.value.logins.filter((l) => l.username === p.username);
  // An older app does not say `exact`; its logins are then read as exact, as before.
  const same = mine.find((l) => l.exact !== false);
  if (same) {
    if (await holds(same, p)) {
      await drop(tabId);
      return null;
    }
    // The one login Update may change, kept here: the page's later "update" message only
    // confirms it, so a page can never name another item.
    const offered = { vault: same.vault, id: same.id };
    await chrome.storage.session.set({ [pendingKey(tabId)]: { ...p, offered } });
    return { mode: 'update', site, item: same, length: p.password.length };
  }
  // The same account saved for another host of this site, with this very password: nothing
  // new to save. With another password it is another login, so Save, never Update.
  for (const login of mine) {
    if (await holds(login, p)) {
      await drop(tabId);
      return null;
    }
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
  if (!p || !p.offered || p.offered.vault !== vault || p.offered.id !== id) return { ok: false };
  const answer = await ask({ type: 'update', vault, id, url: p.url, password: p.password });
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
  // Unlock shows the app's unlock window; with the app closed nothing answers, so open it.
  unlock: async () => {
    const shown = await ask({ type: 'unlock' });
    return shown.ok ? shown : ask({ type: 'openApp' });
  },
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
  offer: (m, s) => (s.tab ? offer(s.tab.id, s.url) : null),
  save: (m, s) => save(s.tab.id, m.vault),
  update: (m, s) => update(s.tab.id, m.vault, m.id),
  dismiss: (m, s) => drop(s.tab.id).then(() => ({ ok: true })),
  never: (m, s) => neverHere(s.tab.id),
  passkeyOffer: (m, s) => passkeys.offer(m, s),
  passkeyRun: (m, s) => passkeys.run(m, s),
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
