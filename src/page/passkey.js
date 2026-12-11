// The passkey cards: Save a passkey, Sign in as, and Lockwell locked or closed,
// each with "Use another device or Chrome", which hands the request to Chrome untouched. The
// page-world script (webauthn.js) posts the site's request here; only a real click in the
// card answers it. Top frame only.
/* global LW */

(() => {
  if (window.top !== window) return;
  const TO = 'lockwell-page';
  let open = null;

  const answer = (id, value) => window.postMessage({ to: TO, id, answer: value }, location.origin);

  function close() {
    if (open) open.card.remove();
    open = null;
  }

  /** A button that only a person can press: a page cannot click into the closed shadow root,
   *  and a synthetic event is refused anyway. */
  function press(label, kind, run) {
    return LW.el('button', { class: `btn ${kind}`, onclick: (e) => e.isTrusted && run() }, label);
  }

  function shell(id, title) {
    close();
    const finish = (value) => {
      close();
      answer(id, value);
    };
    const c = LW.el(
      'div',
      { class: 'card', role: 'dialog', 'aria-label': title },
      LW.head(title, () => finish({ mode: 'cancel' })),
    );
    Object.assign(c.style, { top: '12px', right: '12px', width: '320px' });
    const way = LW.el('button', { class: 'link way', onclick: (e) => e.isTrusted && finish({ mode: 'chrome' }) }, LW.t('passkeyOther'));
    open = { id, card: c, way };
    LW.root().appendChild(c);
    return { c, finish, way };
  }

  async function run(id, kind, request, extra) {
    const shown = await LW.ask({ type: 'passkeyRun', kind, request, ...extra });
    if (!open || open.id !== id) return;
    if (!shown || !shown.ok) {
      LW.passkeyError(id, shown && shown.message);
      return;
    }
    open.card.remove();
    open = null;
    answer(id, shown.value);
  }

  function lockedCard(id, kind, request, offer) {
    const { c, way } = shell(id, offer.closed ? LW.t('notOpenTitle') : LW.t('lockedShort'));
    c.append(
      LW.el('div', { class: 'note' }, LW.t('passkeyUnlockNote', offer.site)),
      LW.el(
        'div',
        { class: 'buttons' },
        press(offer.closed ? LW.t('openApp') : LW.t('unlockInApp'), 'go', () => {
          void LW.ask({ type: 'unlock' });
          LW.passkeyWait(id, kind, request);
        }),
      ),
      way,
    );
  }

  function saveCard(id, request, offer) {
    const { c, way } = shell(id, LW.t('passkeySaveTitle', offer.site));
    const into = offer.home
      ? LW.el('span', {}, offer.home)
      : LW.el('select', { 'aria-label': LW.t('into') }, ...offer.vaults.map((v) => LW.el('option', { value: String(v.vault) }, v.name)));
    const vault = () => (offer.home ? offer.homeVault : Number(into.value));
    c.append(
      LW.el('div', { class: 'grid' }, LW.el('span', { class: 'k' }, LW.t('passkeyAccount')), LW.el('span', {}, offer.account || '-'), LW.el('span', { class: 'k' }, LW.t('passkeyGoesOn')), into),
      LW.el('div', { class: 'buttons' }, press(LW.t('passkeySave'), 'go', () => void run(id, 'create', request, { vault: vault() }))),
      way,
    );
  }

  function signCard(id, request, offer) {
    const { c, way } = shell(id, LW.t('passkeySignTitle', offer.site));
    for (const p of offer.passkeys) {
      const row = LW.el(
        'button',
        { class: 'row', onclick: (e) => e.isTrusted && void run(id, 'get', request, { vault: p.vault, item: p.item }) },
        LW.el('span', { class: 'tile' }, (p.title || p.username || '?').slice(0, 1).toUpperCase()),
        LW.el('span', { class: 'lines' }, LW.el('span', { class: 'main' }, p.username || p.title), LW.el('span', { class: 'sub' }, `${p.title}, ${p.vaultName}`)),
      );
      c.append(row);
    }
    c.append(way);
  }

  LW.passkeyError = (id, message) => {
    if (!open || open.id !== id) return;
    open.card.querySelector('.note.error')?.remove();
    open.way.before(LW.el('div', { class: 'note error' }, message || LW.t('passkeyFailed')));
  };

  /** Shows what the service worker says this request needs; Chrome's own passkeys when
   *  Lockwell has nothing to offer. */
  async function show(id, kind, request) {
    const offer = await LW.ask({ type: 'passkeyOffer', kind, request });
    if (!offer || offer.mode === 'chrome') return answer(id, { mode: 'chrome' });
    if (offer.mode === 'exists') return answer(id, { mode: 'exists' });
    if (offer.mode === 'locked') return lockedCard(id, kind, request, offer);
    if (offer.mode === 'save') return saveCard(id, request, offer);
    return signCard(id, request, offer);
  }

  /** After Unlock: the same request continues once Lockwell is unlocked, for a minute. */
  LW.passkeyWait = (id, kind, request) => {
    let waited = 0;
    const timer = setInterval(async () => {
      waited += 1500;
      if (!open || open.id !== id || waited > 60000) return clearInterval(timer);
      const offer = await LW.ask({ type: 'passkeyOffer', kind, request });
      if (offer && offer.mode !== 'locked') {
        clearInterval(timer);
        void show(id, kind, request);
      }
    }, 1500);
  };

  window.addEventListener('message', (e) => {
    const m = e.data;
    if (e.source !== window || !m || m.to !== 'lockwell-bridge') return;
    if (m.cancel) {
      if (open && open.id === m.id) close();
      return;
    }
    if (m.kind === 'create' || m.kind === 'get') void show(m.id, m.kind, m.request);
  });
  window.postMessage({ to: TO, ready: true }, location.origin);
})();
