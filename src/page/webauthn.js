// Runs in the page's own world, top frame only: answers navigator.credentials
// create and get for passkeys through Lockwell, and hands every request Lockwell cannot or
// should not answer to Chrome's own passkeys untouched. It knows nothing secret: it posts the
// request to Lockwell's content script and turns the answer into the objects Chrome makes.
// The page's origin is never taken from here; the service worker gets it from Chrome.
(() => {
  const creds = navigator.credentials;
  if (!creds || !window.PublicKeyCredential || window.top !== window) return;
  const chromeCreate = creds.create.bind(creds);
  const chromeGet = creds.get.bind(creds);
  const TO = 'lockwell-bridge';
  const FROM = 'lockwell-page';

  const b64 = (data) => {
    const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  };
  const buf = (text) => {
    const s = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out.buffer;
  };
  const ids = (list) => (list || []).map((c) => b64(c.id));

  // The content script loads after the page; a request made before it is ready waits for it.
  let ready = false;
  const waiting = new Map();
  let next = 0;
  window.addEventListener('message', (e) => {
    const m = e.data;
    if (e.source !== window || !m || m.to !== FROM) return;
    if (m.ready) ready = true;
    const resolve = waiting.get(m.id);
    if (resolve) {
      waiting.delete(m.id);
      resolve(m.answer);
    }
  });
  const whenReady = () =>
    new Promise((resolve) => {
      let tries = 0;
      const check = () => (ready || tries++ > 30 ? resolve(ready) : setTimeout(check, 100));
      check();
    });

  async function lockwell(kind, request, signal) {
    if (!(await whenReady())) return { mode: 'chrome' };
    const id = ++next;
    return new Promise((resolve) => {
      waiting.set(id, resolve);
      signal?.addEventListener('abort', () => {
        waiting.delete(id);
        window.postMessage({ to: TO, id, cancel: true }, location.origin);
        resolve({ mode: 'aborted' });
      });
      window.postMessage({ to: TO, id, kind, request }, location.origin);
    });
  }

  const own = (proto, values) => {
    const o = Object.create(proto);
    for (const [k, v] of Object.entries(values)) Object.defineProperty(o, k, { value: v, enumerable: true });
    return o;
  };

  function credential(idText, response, json) {
    return own(PublicKeyCredential.prototype, {
      id: idText,
      rawId: buf(idText),
      type: 'public-key',
      authenticatorAttachment: 'platform',
      response,
      getClientExtensionResults: () => ({}),
      toJSON: () => ({ id: idText, rawId: idText, type: 'public-key', authenticatorAttachment: 'platform', clientExtensionResults: {}, response: json }),
    });
  }

  function created(c, clientData) {
    const response = own(AuthenticatorAttestationResponse.prototype, {
      clientDataJSON: buf(clientData),
      attestationObject: buf(c.attestationObject),
      getTransports: () => ['hybrid', 'internal'],
      getAuthenticatorData: () => buf(c.authenticatorData),
      getPublicKey: () => buf(c.publicKey),
      getPublicKeyAlgorithm: () => c.algorithm,
    });
    return credential(c.credentialId, response, {
      clientDataJSON: clientData,
      attestationObject: c.attestationObject,
      authenticatorData: c.authenticatorData,
      transports: ['hybrid', 'internal'],
      publicKey: c.publicKey,
      publicKeyAlgorithm: c.algorithm,
    });
  }

  function signedIn(a, clientData) {
    const response = own(AuthenticatorAssertionResponse.prototype, {
      clientDataJSON: buf(clientData),
      authenticatorData: buf(a.authenticatorData),
      signature: buf(a.signature),
      userHandle: a.userHandle ? buf(a.userHandle) : null,
    });
    return credential(a.credentialId, response, {
      clientDataJSON: clientData,
      authenticatorData: a.authenticatorData,
      signature: a.signature,
      userHandle: a.userHandle || undefined,
    });
  }

  const refuse = (name) => Promise.reject(new DOMException('The operation either timed out or was not allowed.', name));

  // Only ES256 is made; a site that will not take it goes to Chrome.
  const takesEs256 = (params) => !params || params.length === 0 || params.some((p) => p.alg === -7);

  creds.create = async function create(options) {
    const pk = options && options.publicKey;
    if (!pk || !takesEs256(pk.pubKeyCredParams)) return chromeCreate(options);
    const request = {
      challenge: b64(pk.challenge),
      rpId: pk.rp && pk.rp.id,
      userName: (pk.user && (pk.user.name || pk.user.displayName)) || '',
      userHandle: pk.user ? b64(pk.user.id) : '',
      exclude: ids(pk.excludeCredentials),
    };
    const answer = await lockwell('create', request, options.signal);
    if (answer.mode === 'done') return created(answer.created, answer.clientData);
    if (answer.mode === 'exists') return refuse('InvalidStateError');
    if (answer.mode === 'cancel' || answer.mode === 'aborted') return refuse('NotAllowedError');
    return chromeCreate(options);
  };

  creds.get = async function get(options) {
    const pk = options && options.publicKey;
    // Autofill passkey sign-in stays Chrome's in this version.
    if (!pk || options.mediation === 'conditional') return chromeGet(options);
    const request = { challenge: b64(pk.challenge), rpId: pk.rpId, allow: ids(pk.allowCredentials) };
    const answer = await lockwell('get', request, options.signal);
    if (answer.mode === 'done') return signedIn(answer.assertion, answer.clientData);
    if (answer.mode === 'cancel' || answer.mode === 'aborted') return refuse('NotAllowedError');
    return chromeGet(options);
  };
})();
