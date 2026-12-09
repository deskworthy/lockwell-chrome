// Lockwell's menu under a login field: the site's logins to pick from, a
// strong password for a new-password field, or "Unlock in Lockwell". It asks the app only
// when a login field is clicked, never when a page loads.
/* global LW */

LW.menu = null;

LW.closeMenu = () => {
  if (LW.menu) LW.menu.card.remove();
  LW.menu = null;
};

function place(card, field) {
  const box = field.getBoundingClientRect();
  const width = Math.min(Math.max(box.width, 260), 340);
  card.style.width = `${width}px`;
  card.style.left = `${Math.max(8, Math.min(box.left, innerWidth - width - 8))}px`;
  card.style.top = `${Math.min(box.bottom + 4, innerHeight - 60)}px`;
}

function loginRow(login, onPick) {
  const letter = (login.title || '?').trim().charAt(0).toUpperCase();
  return LW.el(
    'button',
    { class: 'row', onmousedown: (e) => e.preventDefault(), onclick: () => onPick(login) },
    LW.el('span', { class: 'tile' }, letter),
    LW.el(
      'span',
      { class: 'lines' },
      LW.el('span', { class: 'main' }, login.username || login.title),
      LW.el('span', { class: 'sub' }, `${login.title}, ${login.vaultName}`),
    ),
  );
}

async function strongRows(field, characters) {
  const answer = await LW.ask({ type: 'generate', characters });
  if (!answer || !answer.ok) return [];
  const password = answer.value.password;
  const use = LW.el(
    'button',
    {
      class: 'row',
      onmousedown: (e) => e.preventDefault(),
      onclick: () => {
        LW.fillNew(field, password);
        void LW.ask({ type: 'generated', password });
        LW.closeMenu();
      },
    },
    LW.el('span', { class: 'tile' }, '✦'),
    LW.el(
      'span',
      { class: 'lines' },
      LW.el('span', { class: 'main' }, LW.t('strongPassword')),
      LW.el('span', { class: 'sub mono' }, password),
    ),
  );
  const other = LW.el(
    'button',
    {
      class: 'link',
      onmousedown: (e) => e.preventDefault(),
      onclick: () => LW.openMenu(field, !characters),
    },
    LW.t(characters ? 'wordsPassword' : 'otherPassword'),
  );
  return [use, LW.el('div', { class: 'note' }, LW.t('savesOnSignUp')), other];
}

function lockedRows() {
  return [
    LW.el('div', { class: 'note' }, LW.t('lockedShort')),
    LW.el(
      'button',
      {
        class: 'row',
        onmousedown: (e) => e.preventDefault(),
        onclick: () => {
          void LW.ask({ type: 'unlock' });
          LW.closeMenu();
        },
      },
      LW.t('unlockInApp'),
    ),
  ];
}

async function pick(field, login) {
  LW.closeMenu();
  const answer = await LW.ask({ type: 'fill', vault: login.vault, id: login.id });
  if (answer && answer.ok) LW.fill(field, answer.value.username, answer.value.password);
}

/** Opens the menu under a field, or nothing when Lockwell has nothing to offer there. */
LW.openMenu = async (field, characters = false) => {
  const found = await LW.ask({ type: 'logins' });
  if (!found || document.activeElement !== field) return;
  const wantsNew = field.type === 'password' && LW.wantsNew(field);
  let rows = [];
  if (found.state === 'locked') rows = lockedRows();
  else if (found.state === 'unlocked' && wantsNew) rows = await strongRows(field, characters);
  else if (found.state === 'unlocked') rows = found.logins.map((l) => loginRow(l, (x) => pick(field, x)));
  LW.closeMenu();
  if (rows.length === 0) return;
  const card = LW.el('div', { class: 'card', role: 'menu' }, LW.head('Lockwell'), ...rows);
  place(card, field);
  LW.root().appendChild(card);
  LW.menu = { card, field };
};

document.addEventListener(
  'mousedown',
  (e) => {
    // A click in Lockwell's own card reaches the page as a click on its host element.
    const ours = e.target instanceof Element && e.target.localName === 'lockwell-ui';
    if (LW.menu && e.target !== LW.menu.field && !ours) LW.closeMenu();
  },
  true,
);
document.addEventListener(
  'keydown',
  (e) => {
    if (e.key === 'Escape') LW.closeMenu();
  },
  true,
);
addEventListener('scroll', () => LW.closeMenu(), true);
addEventListener('resize', () => LW.closeMenu());
