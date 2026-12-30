// Lockwell's menu under a login field: the site's logins to pick from, a
// strong password for a new-password field, or "Unlock in Lockwell". It asks the app only
// when a login field is clicked, never when a page loads.
/* global LW */

LW.menu = null;
/** Goes up when a menu still being asked for must not open any more. */
LW.menuTurn = 0;

/** Makes a button a choice of the menu: a real click runs it, or Return (see `KEYS`). The focus
 *  stays in the page's field, so a dialog that keeps the focus inside does not fight the menu. */
function choice(attrs, run, ...children) {
  const row = LW.el(
    'button',
    {
      role: 'option',
      tabindex: '-1',
      'aria-selected': 'false',
      onmousedown: (e) => e.preventDefault(),
      onclick: (e) => e.isTrusted && run(),
      ...attrs,
    },
    ...children,
  );
  row.run = run;
  return row;
}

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

function loginRow(login, onPick, code) {
  const letter = (login.title || '?').trim().charAt(0).toUpperCase();
  const name = login.username || login.title;
  return choice(
    { class: 'row' },
    () => onPick(login),
    LW.el('span', { class: 'tile' }, letter),
    LW.el(
      'span',
      { class: 'lines' },
      LW.el('span', { class: 'main' }, code ? LW.t('fillCode') : name),
      LW.el('span', { class: 'sub' }, code ? `${name}, ${login.title}` : `${login.title}, ${login.vaultName}`),
    ),
  );
}

async function strongRows(field, characters) {
  const answer = await LW.ask({ type: 'generate', characters });
  if (!answer || !answer.ok) return [];
  const password = answer.value.password;
  const use = choice(
    { class: 'row' },
    () => {
      LW.fillNew(field, password);
      void LW.ask({ type: 'generated', password });
      LW.closeMenu();
    },
    LW.el('span', { class: 'tile' }, '✦'),
    LW.el(
      'span',
      { class: 'lines' },
      LW.el('span', { class: 'main' }, LW.t('strongPassword')),
      LW.el('span', { class: 'sub mono' }, password),
    ),
  );
  const other = choice(
    { class: 'link' },
    () => LW.openMenu(field, !characters),
    LW.t(characters ? 'wordsPassword' : 'otherPassword'),
  );
  return [use, LW.el('div', { class: 'note' }, LW.t('savesOnSignUp')), other];
}

/** Unlocks, then goes on with what the click was for, if the person is still in that field. */
async function unlockFor(field) {
  LW.closeMenu();
  if ((await LW.unlock()) && !document.hidden && document.activeElement === field) {
    await LW.fillOrList(field);
  }
}

function lockedRows(field) {
  return [
    LW.el('div', { class: 'note' }, LW.t('lockedShort')),
    choice({ class: 'row' }, () => void unlockFor(field), LW.t('unlockInApp')),
  ];
}

/** Fills a chosen login: its code in a code field, else its username, its password or both. */
LW.pick = async (field, login) => {
  LW.closeMenu();
  const { vault, id } = login;
  if (LW.isCodeField(field)) {
    const got = await LW.ask({ type: 'code', vault, id, ancestors: LW.ancestors() });
    if (got) LW.fillCode(field, got.code);
    return;
  }
  const answer = await LW.ask({ type: 'fill', vault, id, usernameOnly: LW.isUsernameStep(field) });
  if (answer && answer.ok) await LW.fillLogin(field, login, answer.value);
};

/** The logins a field can take: in a code field only those with a one-time code. An older app
 *  does not say which have one, and is then not asked. */
const fitting = (field, logins) => (LW.isCodeField(field) ? logins.filter((l) => l.code === true) : logins);

/** Fills the site's only login, or the one just used in this tab. With several, or in a
 *  new-password field, opens the menu; with none, the menu says so, for the person asked. */
LW.fillOrList = async (field) => {
  const found = await LW.ask({ type: 'logins' });
  const logins = found && found.state === 'unlocked' ? fitting(field, found.logins) : [];
  const one = logins.length === 1 || (logins.length > 1 && logins[0].recent);
  const fresh = field.type === 'password' && !LW.isCodeField(field) && LW.wantsNew(field);
  if (one && !fresh) return LW.pick(field, logins[0]);
  LW.filling = true;
  field.focus();
  LW.filling = false;
  return LW.openMenu(field, true, true);
};

/** Opens the menu under a field, or nothing when Lockwell has nothing to offer there, unless
 *  the person `asked`. */
LW.openMenu = async (field, characters = true, asked = false) => {
  const mine = LW.menuTurn;
  const found = await LW.ask({ type: 'logins' });
  if (!found || document.activeElement !== field) return;
  const code = LW.isCodeField(field);
  const wantsNew = field.type === 'password' && !code && LW.wantsNew(field);
  let rows = [];
  if (found.state === 'locked') rows = lockedRows(field);
  else if (found.state === 'unlocked' && wantsNew) rows = await strongRows(field, characters);
  else if (found.state === 'unlocked') rows = fitting(field, found.logins).map((l) => loginRow(l, (x) => LW.pick(field, x), code));
  if (asked && found.state === 'unlocked' && rows.length === 0) {
    rows = [LW.el('div', { class: 'note' }, LW.t(code ? 'noCode' : 'noneHere'))];
  }
  if (mine !== LW.menuTurn) return;
  LW.closeMenu();
  if (rows.length === 0) return;
  const list = LW.el('div', { class: 'list', role: 'listbox', 'aria-label': LW.t('name') }, ...rows);
  const card = LW.el('div', { class: 'card' }, LW.head('Lockwell'), list);
  place(card, field);
  LW.root().appendChild(card);
  const choices = rows.filter((row) => row.run);
  LW.menu = { card, field, choices, at: -1 };
  LW.say(choices.length > 0 ? LW.t('menuKeys', String(choices.length)) : list.textContent);
};

/** Marks a choice, round from the last to the first, and has VoiceOver say it. */
function mark(menu, at) {
  menu.at = (at + menu.choices.length) % menu.choices.length;
  menu.choices.forEach((row, i) => {
    row.classList.toggle('on', i === menu.at);
    row.setAttribute('aria-selected', String(i === menu.at));
  });
  const row = menu.choices[menu.at];
  row.scrollIntoView({ block: 'nearest' });
  const words = [...row.querySelectorAll('.main, .sub')].map((n) => n.textContent);
  LW.say(`${words.join(', ') || row.textContent}, ${menu.at + 1}/${menu.choices.length}`);
}

/** What a key does while the menu is open; false leaves the key to the page. */
const KEYS = {
  ArrowDown: (menu) => mark(menu, menu.at + 1),
  ArrowUp: (menu) => mark(menu, menu.at < 0 ? -1 : menu.at - 1),
  // Return with nothing marked still sends the page's form.
  Enter: (menu) => (menu.at < 0 ? false : menu.choices[menu.at].run()),
  Escape: () => LW.closeMenu(),
};

addEventListener(
  'keydown',
  (e) => {
    const menu = LW.menu;
    const { key } = e;
    if (!menu || !e.isTrusted || e.isComposing || !Object.hasOwn(KEYS, key)) return;
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.target !== menu.field) return;
    if (menu.choices.length === 0 && key !== 'Escape') return;
    if (KEYS[key](menu) === false) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  },
  true,
);
document.addEventListener(
  'mousedown',
  (e) => {
    // A click in Lockwell's own card reaches the page as a click on its host element.
    const ours = e.target instanceof Element && e.target.localName === 'lockwell-ui';
    if (LW.menu && e.target !== LW.menu.field && !ours) LW.closeMenu();
  },
  true,
);
addEventListener('scroll', () => LW.closeMenu(), true);
addEventListener('resize', () => LW.closeMenu());
