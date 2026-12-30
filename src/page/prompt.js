// The save prompt, top right of the page after a form with a password was
// sent: Save a new login into a vault, or Update the password of the login Lockwell found.
// The password itself never comes back to the page; the prompt shows dots of its length.
/* global LW */

function dots(length) {
  return '•'.repeat(Math.min(Math.max(length, 8), 16));
}

function card(title, onClose) {
  const c = LW.el('div', { class: 'card', role: 'dialog', 'aria-label': title }, LW.head(title, onClose));
  c.style.top = '12px';
  c.style.right = '12px';
  c.style.width = '320px';
  return c;
}

function pair(key, value, mono) {
  return [LW.el('span', { class: 'k' }, key), LW.el('span', { class: mono ? 'mono' : '' }, value)];
}

function button(label, kind, onclick) {
  return LW.el('button', { class: `btn ${kind}`, onclick }, label);
}

function saveCard(offer, close, done) {
  const into = LW.el(
    'select',
    { 'aria-label': LW.t('into') },
    ...offer.vaults.map((v) => LW.el('option', { value: String(v.vault) }, v.name)),
  );
  const c = card(LW.t('saveTitle'), close);
  c.append(
    LW.el(
      'div',
      { class: 'grid' },
      ...pair(LW.t('site'), offer.site),
      ...pair(LW.t('username'), offer.username || '-'),
      ...pair(LW.t('password'), dots(offer.length), true),
      LW.el('span', { class: 'k' }, LW.t('into')),
      into,
    ),
    LW.el(
      'div',
      { class: 'buttons' },
      button(LW.t('neverHere'), 'quiet', () => close({ type: 'never' })),
      button(LW.t('notNow'), '', close),
      button(LW.t('save'), 'go', () => done({ type: 'save', vault: Number(into.value) })),
    ),
  );
  return c;
}

function updateCard(offer, close, done) {
  const item = offer.item;
  const c = card(LW.t('updateTitle', item.username || item.title), close);
  c.append(
    LW.el(
      'div',
      { class: 'grid' },
      ...pair(LW.t('item'), `${item.title}, ${item.vaultName}`),
      ...pair(LW.t('newPassword'), dots(offer.length), true),
    ),
    LW.el(
      'div',
      { class: 'buttons' },
      button(LW.t('notNow'), '', close),
      button(LW.t('update'), 'go', () => done({ type: 'update', vault: item.vault, id: item.id })),
    ),
  );
  return c;
}

/** Lockwell is locked or closed: the login waits, and Unlock (or Open) asks Lockwell. Once it is
 *  unlocked, or the person comes back to the tab, the real Save or Update card takes this one's place. */
function lockedCard(offer, close) {
  const c = card(LW.t('saveTitle'), close);
  c.dataset.locked = 'yes';
  c.append(
    LW.el('div', { class: 'grid' }, ...pair(LW.t('site'), offer.site)),
    LW.el('div', { class: 'note' }, LW.t(offer.closed ? 'notOpenTitle' : 'lockedShort')),
    LW.el(
      'div',
      { class: 'buttons' },
      button(LW.t('notNow'), '', close),
      button(LW.t(offer.closed ? 'openApp' : 'unlockInApp'), 'go', async (e) => {
        if (e.isTrusted && (await LW.unlock())) await LW.offerSave();
      }),
    ),
  );
  return c;
}

function vaultName(offer, message) {
  const vault = (offer.vaults || []).find((v) => v.vault === message.vault);
  return vault ? vault.name : '';
}

/** Asks the service worker whether a sent login waits, and shows the prompt for it. */
LW.offerSave = async () => {
  if (window.top !== window) return;
  if (LW.prompt && !LW.prompt.dataset.locked) return;
  // A password still typed in a visible field: the sign-in has not happened, or failed.
  if (LW.passwords().some((p) => p.value)) return;
  const offer = await LW.ask({ type: 'offer' });
  if (LW.prompt && LW.prompt.dataset.locked) {
    if (offer && offer.mode === 'locked') return;
    LW.prompt.remove();
    LW.prompt = null;
  }
  if (!offer || LW.prompt) return;
  // Not now, ✕ and Never for this site: the prompt goes, and the login is dropped.
  const close = (message) => {
    void LW.ask(message && message.type === 'never' ? message : { type: 'dismiss' });
    LW.prompt.remove();
    LW.prompt = null;
  };
  // The answer shows in the card for two seconds: where it was saved, or why it was not.
  const done = async (message) => {
    const answer = await LW.ask(message);
    const ok = !!answer && answer.ok !== false;
    let words = LW.t('saveFailed');
    if (ok) words = message.type === 'update' ? LW.t('updated') : LW.t('savedIn', vaultName(offer, message));
    else if (answer && answer.message) words = answer.message;
    LW.prompt.replaceChildren(LW.head(LW.t('name')), LW.el('div', { class: 'note' }, words));
    setTimeout(() => {
      if (LW.prompt) LW.prompt.remove();
      LW.prompt = null;
    }, ok ? 2000 : 6000);
  };
  const cards = { update: updateCard, locked: lockedCard, save: saveCard };
  LW.prompt = (cards[offer.mode] || saveCard)(offer, close, done);
  LW.root().appendChild(LW.prompt);
};
