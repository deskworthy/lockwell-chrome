// Talking to the Lockwell app through Chrome's native messaging. The app answers every
// request; this file only adds the pairing token and turns a missing host into "not open".

const HOST = 'app.deskworthy.lockwell';

export async function token() {
  const { token } = await chrome.storage.local.get('token');
  return token;
}

/**
 * A missing host manifest means "Fill passwords in Chrome" is off (or Lockwell is not
 * installed): `noHost`. A host that answers but finds no app running says `notOpen` itself.
 */
function send(message) {
  return new Promise((resolve) => {
    chrome.runtime.sendNativeMessage(HOST, message, (answer) => {
      const error = chrome.runtime.lastError;
      if (error) {
        const missing = /not found|forbidden/i.test(error.message || '');
        resolve({ ok: false, problem: missing ? 'noHost' : 'notOpen' });
      } else {
        resolve(answer || { ok: false, problem: 'notOpen' });
      }
    });
  });
}

/** One request to Lockwell, with this browser's pairing token. */
export async function ask(message) {
  return send({ ...message, token: await token() });
}

/** Pairing: the words to show, then the app's answer once the person has allowed it. */
export async function pairBegin() {
  return send({ type: 'pairBegin' });
}

export async function pairFinish(nonce) {
  const answer = await send({ type: 'pairFinish', nonce });
  if (answer.ok && answer.value && answer.value.token) {
    await chrome.storage.local.set({ token: answer.value.token });
  }
  return answer;
}

/** The state the popup and the page menu start from. */
export async function status() {
  const answer = await ask({ type: 'hello' });
  if (!answer.ok) return answer.problem === 'noHost' ? 'noHost' : 'notOpen';
  if (!answer.value.paired) return 'notPaired';
  return answer.value.unlocked ? 'unlocked' : 'locked';
}

export function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/** The registrable part of a host, the same rule as the app's (site.rs): "example.co.uk" for
 *  "app.example.co.uk". */
export function siteOf(url) {
  const labels = hostOf(url).split('.');
  const n = labels.length;
  const twoPart = n >= 3 && labels[n - 2].length <= 3 && labels[n - 1].length === 2;
  return labels.slice(twoPart ? -3 : -2).join('.');
}

const STEP_MS = 1500;
const UNLOCK_MS = 60 * 1000;
let turn = 0;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Asks Lockwell to unlock (Touch ID, or its own box for the master password) and waits, up to
 * a minute, until it is unlocked. A newer request takes the place of an older one. Asking how
 * things stand meanwhile also works with an older app, which opens its window and says nothing
 * more, and keeps Chrome from putting the service worker to sleep.
 */
export async function unlock() {
  const mine = ++turn;
  const end = Date.now() + UNLOCK_MS;
  let asking = ask({ type: 'unlock' });
  let opened = false;
  let again = false;
  while (Date.now() < end && mine === turn) {
    const answer = await Promise.race([asking, sleep(STEP_MS)]);
    if (answer && answer.ok && answer.value && answer.value.unlocked) return mine === turn;
    // Nobody answered, so the app is closed: open it in the menu bar, then ask it
    // once more. An older app opens its window.
    if (answer && !answer.ok && !opened) {
      opened = true;
      if (!(await ask({ type: 'openApp', quiet: true })).ok) return false;
    }
    if (answer) await sleep(STEP_MS);
    const state = await status();
    if (state === 'unlocked') return mine === turn;
    if (state === 'noHost' || state === 'notPaired') return false;
    if (state === 'locked' && opened && !again) {
      again = true;
      asking = ask({ type: 'unlock' });
    }
  }
  return false;
}

export function text(key, ...subs) {
  return chrome.i18n.getMessage(key, subs) || key;
}
