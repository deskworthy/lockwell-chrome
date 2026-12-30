// The login just filled in a tab, for two minutes: the same sign-in's next step (the password
// after the username, then the one-time code) goes on with it. Only which login it was is kept,
// in session memory; the app checks the site again before it sends anything.

import { ask, siteOf } from './lockwell.js';

const LIMIT_MS = 2 * 60 * 1000;

const keyFor = (tabId) => `recent:${tabId}`;

const put = (tabId, entry) => chrome.storage.session.set({ [keyFor(tabId)]: entry });

export const forget = (tabId) => chrome.storage.session.remove(keyFor(tabId));

export async function recent(tabId) {
  const { [keyFor(tabId)]: entry } = await chrome.storage.session.get(keyFor(tabId));
  return entry && Date.now() - entry.at < LIMIT_MS ? entry : null;
}

/** The page filled this login. `next` is the step still to come: 'password', 'code' or null. */
export async function filled(m, s) {
  const { vault, id, username, code, next } = m;
  await put(s.tab.id, { vault, id, username, code, next, url: s.url, at: Date.now() });
  return { ok: true };
}

/** What a page watches for after a fill, and for how long. */
export async function waiting(m, s) {
  const entry = await recent(s.tab.id);
  return entry && entry.next ? { step: entry.next, left: entry.at + LIMIT_MS - Date.now() } : null;
}

/** Whether every page around a frame is the frame's own site. The app checks this again. */
function ownFrames(m, s) {
  const above = m.ancestors || [];
  if (s.frameId !== 0 && above.length === 0) return false;
  return above.every((a) => siteOf(a) !== '' && siteOf(a) === siteOf(s.url));
}

/** The current one-time code of a login, for a code field on its own site. Never the secret. */
export async function code(m, s) {
  if (!ownFrames(m, s)) return null;
  const answer = await ask({ type: 'code', vault: m.vault, id: m.id, url: s.url, ancestors: m.ancestors || [] });
  return answer.ok ? { code: answer.value.code } : null;
}

/** The next step is on screen: its password or its code, once. */
export async function carry(m, s) {
  const entry = await recent(s.tab.id);
  if (!entry || entry.next !== m.step || !ownFrames(m, s)) return null;
  // Taken before asking, so two frames, or a page that asks again, get it once.
  await put(s.tab.id, { ...entry, next: null });
  const { vault, id } = entry;
  if (m.step === 'code') return code({ vault, id, ancestors: m.ancestors }, s);
  const answer = await ask({ type: 'fill', vault, id, url: s.url, ancestors: m.ancestors || [] });
  if (!answer.ok) return null;
  await put(s.tab.id, { ...entry, at: Date.now(), next: entry.code ? 'code' : null });
  return { username: answer.value.username, password: answer.value.password };
}
