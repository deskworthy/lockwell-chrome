// The service worker's half of passkeys. A page never names its own origin: it is
// Chrome's (sender.origin), for the top frame only, and the client data the site checks is
// built here from it. The app checks again that the site the page names is that origin's own
// and signs; the key never leaves the app.

import { ask, status } from './lockwell.js';

function originOf(sender) {
  if (sender.frameId !== 0 || !sender.origin) return null;
  const url = new URL(sender.origin);
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  return url.protocol === 'https:' || local ? { origin: url.origin, host: url.hostname } : null;
}

const b64 = (text) => {
  let s = '';
  for (const b of new TextEncoder().encode(text)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

/** What the site checks: the ceremony, its challenge and the origin Chrome reported. */
function clientData(kind, request, origin) {
  const type = kind === 'create' ? 'webauthn.create' : 'webauthn.get';
  return JSON.stringify({ type, challenge: request.challenge, origin, crossOrigin: false });
}

const CHROME = { mode: 'chrome' };

async function saveOffer(at, rpId, request) {
  if (request.exclude.length > 0) {
    const had = await ask({ type: 'passkeys', origin: at.origin, rpId, allow: request.exclude });
    if (had.ok && had.value.passkeys.length > 0) return { mode: 'exists' };
  }
  const vaults = await ask({ type: 'vaults' });
  if (!vaults.ok || vaults.value.vaults.length === 0) return CHROME;
  const found = await ask({ type: 'logins', url: at.origin });
  const name = request.userName.toLowerCase();
  const home = found.ok && found.value.logins.find((l) => l.exact !== false && l.username.toLowerCase() === name);
  return {
    mode: 'save',
    site: rpId,
    account: request.userName,
    home: home ? `${home.title}, ${home.vaultName}` : null,
    homeVault: home ? home.vault : null,
    vaults: vaults.value.vaults,
  };
}

/** What the card shows: nothing (Chrome's own passkeys), Locked, Save or Sign in. */
export async function offer(m, sender) {
  const at = originOf(sender);
  if (!at) return CHROME;
  const rpId = m.request.rpId || at.host;
  const state = await status();
  if (state === 'noHost' || state === 'notPaired') return CHROME;
  if (state !== 'unlocked') return { mode: 'locked', site: rpId, closed: state === 'notOpen' };
  if (m.kind === 'create') return saveOffer(at, rpId, m.request);
  const found = await ask({ type: 'passkeys', origin: at.origin, rpId, allow: m.request.allow });
  if (!found.ok || found.value.passkeys.length === 0) return CHROME;
  const passkeys = found.value.passkeys.map((p) => ({ vault: p.vault, vaultName: p.vaultName, ...p.passkey }));
  return { mode: 'get', site: rpId, passkeys };
}

/** After the click: makes the passkey or signs in, and hands back what the site gets. */
export async function run(m, sender) {
  const at = originOf(sender);
  if (!at) return { ok: false };
  const rpId = m.request.rpId || at.host;
  const data = clientData(m.kind, m.request, at.origin);
  if (m.kind === 'create') {
    const r = m.request;
    const made = await ask({
      type: 'passkeyCreate',
      vault: m.vault,
      origin: at.origin,
      rpId,
      userName: r.userName,
      userHandle: r.userHandle,
      clientData: data,
      exclude: r.exclude,
    });
    if (!made.ok) return { ok: false, message: made.message };
    if (made.value.exists) return { ok: true, value: { mode: 'exists' } };
    return { ok: true, value: { mode: 'done', created: made.value.created, clientData: b64(data) } };
  }
  const signed = await ask({ type: 'passkeySign', vault: m.vault, item: m.item, origin: at.origin, clientData: data });
  if (!signed.ok) return { ok: false, message: signed.message };
  return { ok: true, value: { mode: 'done', assertion: signed.value.assertion, clientData: b64(data) } };
}
