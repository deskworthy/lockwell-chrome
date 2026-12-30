// The toolbar popup: logins for this site, search across vaults and a generated password
// when Lockwell is unlocked; otherwise one clear next step: turn on the setting, open the
// app, pair this browser, or unlock in the app.

import { ask, pairBegin, pairFinish, status, text as t } from './lockwell.js';
import { codeLinkOnPage, codeRows } from './popup-qr.js';

const GET_LOCKWELL = 'https://deskworthy.app/apps/password-manager?ref=chrome-extension';

const view = document.getElementById('view');
let tab = null;

function el(tag, attrs, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v);
  }
  for (const c of children) if (c !== null && c !== undefined) node.append(c);
  return node;
}

function show(...nodes) {
  view.replaceChildren(...nodes);
}

function step(title, body, label, action, extra) {
  show(
    el('h2', {}, title),
    el('p', {}, body),
    el('div', { class: 'actions' }, el('button', { class: 'go', onclick: action }, label), extra),
  );
}

function getLink() {
  return el('a', { href: GET_LOCKWELL, target: '_blank', rel: 'noreferrer' }, t('getLockwell'));
}

/** An answer that failed: its words and Try again, never an empty list posing as a fact. */
function failed(answer, retry) {
  return el(
    'div',
    { class: 'failed' },
    el('p', {}, (answer && answer.message) || t('noAnswer')),
    el('button', { class: 'small', onclick: retry }, t('tryAgain')),
  );
}

function noHost() {
  step(t('noHostTitle'), t('turnOnSetting'), t('tryAgain'), start, getLink());
}

function notOpen() {
  step(
    t('notOpenTitle'),
    t('notOpenBody'),
    t('openApp'),
    async () => {
      // Unlocking opens the app first, and goes on when it is there.
      await chrome.runtime.sendMessage({ type: 'unlock' });
      await start();
    },
    getLink(),
  );
}

async function pair() {
  const begun = await pairBegin();
  if (!begun.ok) return start();
  show(
    el('h2', {}, t('pairTitle')),
    el('p', {}, t('pairCheck')),
    el('div', { class: 'words' }, ...begun.value.words.map((w) => el('span', {}, w))),
    el('p', {}, t('pairWaiting')),
  );
  const done = await pairFinish(begun.value.nonce);
  if (done.ok) return start();
  return step(t('pairTitle'), done.message || t('pairDenied'), t('pairAgain'), pair);
}

async function fill(login, row) {
  const answer = await ask({ type: 'fill', vault: login.vault, id: login.id, url: tab.url });
  if (!answer.ok) {
    row.after(failed(answer, () => fill(login, row)));
    return;
  }
  await chrome.tabs
    .sendMessage(tab.id, { type: 'fillNow', vault: login.vault, id: login.id, code: login.code === true, ...answer.value }, { frameId: 0 })
    .catch(() => {});
  window.close();
}

function loginRow(login) {
  const letter = (login.title || '?').trim().charAt(0).toUpperCase();
  const row = el(
    'div',
    { class: 'row' },
    el('span', { class: 'tile' }, letter),
    el(
      'span',
      { class: 'lines' },
      el('span', { class: 'main' }, login.title),
      el('span', { class: 'sub' }, login.here ? login.username : `${login.username}, ${t('otherSite')}`),
    ),
  );
  if (login.here) row.append(el('button', { class: 'small', onclick: () => fill(login, row) }, t('fill')));
  return row;
}

/** "Generate a password" as one row; the password shows in its place with Copy. */
function generatorRow() {
  const row = el('button', { class: 'row wide' }, el('span', { class: 'tile' }, '✦'), t('generate'));
  row.addEventListener('click', async () => {
    const answer = await ask({ type: 'generate', characters: true });
    if (!answer.ok) return row.replaceWith(failed(answer, () => void start()));
    const password = answer.value.password;
    const copy = el('button', { class: 'small' }, t('copy'));
    copy.addEventListener('click', async () => {
      await navigator.clipboard.writeText(password);
      copy.textContent = t('copied');
      copy.disabled = true;
    });
    const shown = el(
      'div',
      { class: 'row' },
      el(
        'span',
        { class: 'lines' },
        el('span', { class: 'mono' }, password),
        el('span', { class: 'sub' }, t('copiedHint')),
      ),
      copy,
    );
    return row.replaceWith(shown);
  });
  return row;
}

/** The keyboard shortcut Chrome has for filling, and the way to change it. */
async function shortcutRow() {
  const all = await chrome.commands.getAll();
  const keys = all.find((c) => c.name === 'fill-login')?.shortcut;
  const change = () => void chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
  return el(
    'footer',
    {},
    keys ? t('shortcutIs', keys) : t('shortcutNone'),
    el('button', { class: 'small', onclick: change }, keys ? t('shortcutChange') : t('shortcutSet')),
  );
}

async function unlocked() {
  const list = el('div', {});
  const qr = codeLinkOnPage();
  const listHere = async () => {
    const found = await ask({ type: 'logins', url: tab.url });
    if (!found.ok) return list.replaceChildren(failed(found, listHere));
    const here = found.value.logins;
    const link = await qr;
    const codes = link ? codeRows(el, here, link, tab.url) : [];
    return list.replaceChildren(
      el('div', { class: 'label' }, t('forThisSite')),
      ...(here.length ? here.map(loginRow) : [el('p', {}, t('noneHere'))]),
      ...codes,
    );
  };
  const search = el('input', { type: 'search', placeholder: t('searchAll') });
  const find = async () => {
    const query = search.value.trim();
    if (!query) return listHere();
    const hits = await ask({ type: 'search', query, url: tab.url });
    if (search.value.trim() !== query) return null;
    if (!hits.ok) return list.replaceChildren(failed(hits, find));
    const logins = hits.value.logins;
    // A QR on this page can go to any login found here, such as one saved under another address.
    const link = await qr;
    const codes = link && logins.length ? codeRows(el, logins, link, tab.url) : [];
    return list.replaceChildren(...(logins.length ? logins.map(loginRow) : [el('p', {}, t('noMatch'))]), ...codes);
  };
  search.addEventListener('input', find);
  show(
    search,
    list,
    generatorRow(),
    await shortcutRow(),
    el(
      'footer',
      {},
      t('unlockedNote'),
      el('button', { class: 'small', onclick: () => void ask({ type: 'openApp' }) }, t('openApp')),
    ),
  );
  await listHere();
  search.focus();
}

async function start() {
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  try {
    document.getElementById('site').textContent = new URL(tab.url).hostname;
  } catch {
    // A tab with no address, such as a new tab page.
  }
  const state = await status();
  if (state === 'noHost') return noHost();
  if (state === 'notOpen') return notOpen();
  if (state === 'notPaired') return step(t('pairTitle'), t('pairIntro'), t('pairButton'), pair);
  if (state === 'locked') {
    return step(t('lockedTitle'), t('lockedBody'), t('unlockInApp'), async () => {
      const answer = await chrome.runtime.sendMessage({ type: 'unlock' });
      if (answer && answer.unlocked) await start();
    });
  }
  return unlocked();
}

void start();
