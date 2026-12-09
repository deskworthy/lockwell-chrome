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

export function text(key, ...subs) {
  return chrome.i18n.getMessage(key, subs) || key;
}
