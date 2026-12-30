// The page scripts and the service worker together, in a headless browser with a pretend
// Lockwell. Needs Playwright and a browser, so it runs only when both are named:
//   PLAYWRIGHT=<its folder> CHROMIUM=<the browser's program> node --test
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ready = process.env.PLAYWRIGHT && process.env.CHROMIUM;
const it = (name, run) => test(name, { skip: !ready }, run);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const MESSAGES = JSON.parse(read('_locales/en/messages.json'));
const SCRIPTS = JSON.parse(read('manifest.json')).content_scripts[1].js.map(read).join('\n;\n');

// The pretend app. `old` answers as Lockwell 1.7.0 does: no `code`, and no idea of the ask.
let app;
let asked;
let session;
let onMessage;
const login = (id, code = true) => ({ vault: 0, id, title: `T ${id}`, username: `${id}@x`, vaultName: 'P', here: true, exact: true, code });

function lockwell(m) {
  asked.push(m);
  if (m.type === 'hello') return { ok: true, value: { paired: true, unlocked: app.unlocked } };
  if (m.type === 'unlock') return { ok: true, value: { unlocked: (app.unlocked = true) } };
  if (!app.unlocked) return { ok: false, problem: 'locked' };
  const here = new URL(m.url || 'https://none.test').hostname.endsWith('example.com');
  if (m.type === 'logins') {
    const all = here ? app.logins : [];
    return { ok: true, value: { fillable: true, logins: app.old ? all.map(({ code, ...l }) => l) : all } };
  }
  if (m.type === 'generate') return { ok: true, value: { password: 'made-up' } };
  if (m.type === 'vaults') return { ok: true, value: { vaults: [{ vault: 0, name: 'P' }] } };
  if (m.type === 'fill' && here) return { ok: true, value: { username: `${m.id}@x`, password: `pw-${m.id}` } };
  if (m.type === 'code' && here && !app.old) return { ok: true, value: { code: '492118' } };
  return { ok: false, problem: 'refused' };
}

globalThis.chrome = {
  storage: {
    local: { get: async () => ({ token: 't' }), set: async () => {} },
    session: {
      get: async (k) => ({ [k]: session[k] }),
      set: async (o) => Object.assign(session, o),
      remove: async (k) => delete session[k],
    },
  },
  runtime: {
    id: 'x',
    sendNativeMessage: (_h, m, reply) => reply(lockwell(m)),
    onMessage: { addListener: (f) => (onMessage = f) },
  },
  commands: { onCommand: { addListener() {} } },
  tabs: { onRemoved: { addListener() {} } },
  action: { openPopup: async () => {} },
};
await import('../src/background.js');

let browser;
let page;
let pages;
before(async () => {
  if (!ready) return;
  const { chromium } = await import(pathToFileURL(path.join(process.env.PLAYWRIGHT, 'index.mjs')).href);
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM, headless: true });
});
after(() => browser?.close());

beforeEach(async () => {
  if (!ready) return;
  app = { unlocked: true, logins: [login('a')], old: false };
  asked = [];
  session = {};
  pages = {};
  await page?.context().close();
  const context = await browser.newContext({ viewport: { width: 800, height: 600 } });
  await context.route('**/*', (r) => {
    const body = pages[r.request().url()] ?? '';
    return r.fulfill({ contentType: 'text/html', body: `<body style="margin:40px">${body}</body>` });
  });
  await context.exposeBinding('__send', ({ frame }, m) => {
    const sender = { id: 'x', tab: { id: 1 }, url: frame.url(), frameId: frame.parentFrame() ? 7 : 0 };
    return new Promise((resolve) => onMessage(m, sender, (a) => resolve(a ?? null)) || resolve(null));
  });
  await context.addInitScript(
    ({ messages, scripts }) => {
      const listeners = [];
      window.chrome = {
        i18n: { getMessage: (k, s = []) => (messages[k]?.message || '').replace(/\$\w+\$/g, () => s[0] ?? '') },
        runtime: {
          id: 'x',
          onMessage: { addListener: (f) => listeners.push(f) },
          sendMessage: (m, reply) => void window.__send(m).then(reply),
        },
      };
      window.tell = (m) => listeners.forEach((f) => f(m, { id: 'x' }, () => {}));
      const attach = Element.prototype.attachShadow;
      Element.prototype.attachShadow = function open() {
        return (window.shadow = attach.call(this, { mode: 'open' }));
      };
      window.keys = [];
      window.sent = 0;
      document.addEventListener('DOMContentLoaded', () => {
        const s = document.createElement('script');
        s.textContent = scripts;
        document.head.append(s);
        document.addEventListener('keydown', (e) => keys.push(e.code));
        document.addEventListener('submit', (e) => {
          e.preventDefault();
          sent += 1;
        });
      });
    },
    { messages: MESSAGES, scripts: SCRIPTS },
  );
  page = await context.newPage();
  page.on('pageerror', (e) => assert.fail(e.message));
});

const open = async (url, body) => {
  pages[url] = body;
  await page.goto(url);
};
const rest = (ms = 700) => page.waitForTimeout(ms);
const value = (at, where = page) => where.locator(at).inputValue();
const rows = () => page.locator('lockwell-ui .row').count();
const types = () => asked.map((m) => m.type);
const LOGIN = '<form><input id=u type=text autocomplete=username><input id=p type=password><button>Go</button></form>';
const EMAIL = '<form action="/login"><input id=u type=email name=email><button>Next</button></form>';
const PASS = '<form><input id=p type=password><button>Go</button></form>';
const CODE = '<form><input id=c name=otpCode maxlength=6><button>Go</button></form>';
const pickFirst = async (at) => {
  await page.click(at);
  await page.locator('lockwell-ui .row').first().click();
  await rest(250);
};

it('FR-LW-136 the code goes into the next step of the same site, and nothing is sent', async () => {
  await open('https://example.com/login', LOGIN);
  await pickFirst('#u');
  assert.equal(await value('#p'), 'pw-a');
  assert.ok(!types().includes('code'), 'not asked for without a code field');
  await open('https://id.example.com/step2', CODE);
  await rest();
  assert.equal(await value('#c'), '492118');
  assert.equal(await page.evaluate(() => sent), 0);
  assert.equal(await rows(), 0);
  // Once: the same page again is left to the person.
  await page.reload();
  await rest();
  assert.equal(await value('#c'), '');
});

it('FR-LW-136 a code field on the same page, and one digit to a box', async () => {
  const boxes = '<input maxlength=1 class=d>'.repeat(6);
  await open('https://example.com/login', `${LOGIN}<form id=f hidden>${boxes}</form>`);
  await pickFirst('#u');
  await page.evaluate(() => {
    document.querySelector('form').hidden = true;
    document.querySelector('#f').hidden = false;
  });
  await rest();
  assert.equal(await page.evaluate(() => [...document.querySelectorAll('.d')].map((i) => i.value).join('')), '492118');
});

it('FR-LW-136 the menu of a code field offers the login just used first, then fills on a click', async () => {
  app.logins = [login('a'), login('b'), login('none', false)];
  await open('https://example.com/2fa', CODE);
  await page.click('#c');
  await rest(250);
  assert.equal(await rows(), 2, 'only logins with a code');
  assert.ok(!types().includes('code'));
  session['recent:1'] = { vault: 0, id: 'b', at: Date.now(), next: null };
  await page.keyboard.press('Escape');
  await page.click('#c');
  await rest(250);
  assert.match(await page.locator('lockwell-ui .row').first().textContent(), /Fill the one-time code.*b@x/);
  await page.locator('lockwell-ui .row').first().click();
  await rest(250);
  assert.equal(await value('#c'), '492118');
});

it('FR-LW-136 no code in a frame inside another site, by itself or by a click', async () => {
  pages['https://example.com/step2'] = CODE;
  session['recent:1'] = { vault: 0, id: 'a', at: Date.now(), next: 'code', code: true, url: 'https://example.com' };
  await open('https://evil.test/', '<iframe src="https://example.com/step2" width=400 height=300></iframe>');
  await rest();
  const frame = page.frames()[1];
  assert.equal(await value('#c', frame), '');
  await frame.click('#c');
  await rest(250);
  await frame.locator('lockwell-ui .row').first().click();
  await rest(250);
  assert.equal(await value('#c', frame), '');
  assert.ok(!types().includes('code'), 'the app is not even asked');
});

it('FR-LW-136 a frame of the same site gets it', async () => {
  pages['https://id.example.com/step2'] = CODE;
  session['recent:1'] = { vault: 0, id: 'a', at: Date.now(), next: 'code', code: true, url: 'https://example.com' };
  await open('https://example.com/', '<iframe src="https://id.example.com/step2" width=400 height=300></iframe>');
  await rest();
  assert.equal(await value('#c', page.frames()[1]), '492118');
  assert.deepEqual(asked.find((m) => m.type === 'code').ancestors, ['https://example.com']);
});

it('FR-LW-136 another site in the same tab, too late, or a card or coupon code: nothing', async () => {
  const entry = { vault: 0, id: 'a', at: Date.now(), next: 'code', code: true, url: 'https://example.com' };
  session['recent:1'] = { ...entry };
  await open('https://other.test/', CODE);
  await rest();
  assert.equal(await value('#c'), '');
  session['recent:1'] = { ...entry, at: Date.now() - 121000 };
  await open('https://example.com/late', CODE);
  await rest();
  assert.equal(await value('#c'), '');
  for (const name of ['couponCode', 'cvc', 'postalCode', 'backupCode', 'verificationCodeCard']) {
    session['recent:1'] = { ...entry, at: Date.now() };
    await open(`https://example.com/${name}`, `<input id=c name=${name}>`);
    await rest(500);
    assert.equal(await value('#c'), '', name);
  }
});

it('FR-LW-137 username first: the password follows on the next page, then the code', async () => {
  app.logins = [login('a'), login('b')];
  await open('https://example.com/login', EMAIL);
  await page.click('#u');
  await page.locator('lockwell-ui .row').nth(1).click();
  await rest(250);
  assert.equal(await value('#u'), 'b@x');
  await open('https://example.com/password', PASS);
  await rest();
  assert.equal(await value('#p'), 'pw-b');
  assert.equal(await page.evaluate(() => sent), 0);
  await open('https://example.com/code', CODE);
  await rest();
  assert.equal(await value('#c'), '492118');
});

it('FR-LW-137 an older app: username, then password, and no code is asked for', async () => {
  app.old = true;
  await open('https://example.com/login', EMAIL);
  await pickFirst('#u');
  await open('https://example.com/password', PASS);
  await rest();
  assert.equal(await value('#p'), 'pw-a');
  await open('https://example.com/code', CODE);
  await page.click('#c');
  await rest();
  assert.equal(await value('#c'), '');
  assert.ok(!types().includes('code'));
});

it('FR-LW-137 never a field the person cannot see', async () => {
  const hide = ['opacity:0', 'position:absolute;left:-9999px', 'position:absolute;top:3000px', 'width:1px;height:1px;border:0;padding:0', 'visibility:hidden'];
  for (const [n, style] of hide.entries()) {
    session['recent:1'] = { vault: 0, id: 'a', at: Date.now(), next: 'password', url: 'https://example.com' };
    await open(`https://example.com/h${n}`, `<input id=p type=password style="${style}">`);
    await rest(600);
    assert.equal(await value('#p'), '', style);
  }
  session['recent:1'] = { vault: 0, id: 'a', at: Date.now(), next: 'password', url: 'https://example.com' };
  await open('https://example.com/cut', '<div style="height:0;overflow:hidden"><input id=p type=password></div>');
  await rest(600);
  assert.equal(await value('#p'), '', 'cut off');
  assert.ok(!types().includes('fill'));
});

it('FR-LW-137 not into a new password, a frame inside another site, or after another name was typed', async () => {
  const entry = { vault: 0, id: 'a', at: Date.now(), next: 'password', url: 'https://example.com' };
  session['recent:1'] = { ...entry };
  await open('https://example.com/new', '<input id=p type=password autocomplete=new-password>');
  await rest();
  assert.equal(await value('#p'), '');
  pages['https://example.com/framed'] = PASS;
  session['recent:1'] = { ...entry };
  await open('https://evil.test/', '<iframe src="https://example.com/framed" width=400 height=300></iframe>');
  await rest();
  assert.equal(await value('#p', page.frames()[1]), '');
  session = {};
  await open('https://example.com/login', EMAIL);
  await pickFirst('#u');
  await page.fill('#u', '');
  await page.locator('#u').pressSequentially('zoe@x');
  await open('https://example.com/password', PASS);
  await rest();
  assert.equal(await value('#p'), '');
});

it('FR-LW-137 a newsletter or search box gets no menu', async () => {
  app.unlocked = false;
  await open('https://example.com/news', '<form action="/subscribe"><input id=u type=email name=email></form>');
  await page.click('#u');
  await rest(250);
  assert.equal(await rows(), 0);
  await open('https://example.com/', '<form><input id=u type=text name=q></form>');
  await page.click('#u');
  await rest(250);
  assert.equal(await rows(), 0);
});

it('FR-LW-138 arrows mark, Return fills, and the page never sees those keys', async () => {
  app.logins = [login('a'), login('b')];
  await open('https://example.com/login', LOGIN);
  await page.click('#u');
  await rest(250);
  const on = () => page.evaluate(() => [...shadow.querySelectorAll('[role=option]')].map((r) => r.getAttribute('aria-selected')));
  const said = () => page.evaluate(() => shadow.querySelector('[role=status]').textContent);
  assert.match(await said(), /choices: 2/);
  assert.equal(await page.evaluate(() => shadow.querySelectorAll('[role=listbox] > [role=option]').length), 2);
  await page.keyboard.press('ArrowUp');
  assert.deepEqual(await on(), ['false', 'true']);
  await page.keyboard.press('ArrowDown');
  assert.deepEqual(await on(), ['true', 'false']);
  await page.keyboard.press('ArrowDown');
  await rest(150);
  assert.match(await said(), /b@x.*2\/2/);
  await page.keyboard.press('Enter');
  await rest(250);
  assert.equal(await value('#p'), 'pw-b');
  assert.deepEqual(await page.evaluate(() => [keys, sent]), [[], 0]);
});

it('FR-LW-138 the page keeps its keys: menu closed, nothing marked, or a made-up key', async () => {
  await open('https://example.com/login', LOGIN);
  await page.click('#u');
  await rest(250);
  await page.evaluate(() => {
    const press = (key) => document.querySelector('#u').dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    press('ArrowDown');
    press('Enter');
  });
  await rest(200);
  assert.equal(await value('#p'), '', 'a page cannot press Return');
  await page.evaluate(() => (keys.length = 0));
  await page.keyboard.press('Escape');
  assert.equal(await rows(), 0);
  assert.deepEqual(await page.evaluate(() => keys), []);
  for (const k of ['ArrowDown', 'Escape', 'Enter']) await page.keyboard.press(k);
  assert.deepEqual(await page.evaluate(() => [keys, sent]), [['ArrowDown', 'Escape', 'Enter'], 1]);
  await page.click('#u');
  await rest(250);
  assert.equal(await rows(), 1);
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => sent), 2, 'Return with nothing marked sends the form');
});

it('FR-LW-133 locked: Unlock from the menu by keyboard goes on and fills', async () => {
  app.unlocked = false;
  await open('https://example.com/login', LOGIN);
  await page.click('#u');
  await rest(250);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await rest();
  assert.equal(await value('#p'), 'pw-a');
  assert.equal(await rows(), 0);
});

it('FR-LW-135 the shortcut fills the code step, and lists when there are several logins', async () => {
  await open('https://example.com/code', CODE);
  await page.evaluate(() => tell({ type: 'fillHere' }));
  await rest(300);
  assert.equal(await value('#c'), '492118');
  app.logins = [login('a'), login('b')];
  await open('https://example.com/login', LOGIN);
  await page.evaluate(() => tell({ type: 'fillHere' }));
  await rest(300);
  assert.equal(await rows(), 2);
  assert.equal(await value('#p'), '');
});

it('FR-LW-122 the popup fills the form, and only the code on a code page', async () => {
  await open('https://example.com/login', LOGIN);
  const own = { type: 'fillNow', vault: 0, id: 'a', code: true, username: 'a@x', password: 'pw-a' };
  await page.evaluate((m) => tell(m), own);
  await rest(300);
  assert.equal(await value('#p'), 'pw-a');
  session = {};
  await open('https://example.com/code', CODE);
  await page.evaluate((m) => tell(m), own);
  await rest(300);
  assert.equal(await value('#c'), '492118');
});

it('FR-LW-122 the save card names the username of the first step', async () => {
  app.logins = [];
  session['recent:1'] = { vault: 0, id: 'a', username: 'a@x', at: Date.now(), next: null, url: 'https://example.com' };
  await open('https://example.com/password', PASS);
  await page.fill('#p', 'typed');
  await page.press('#p', 'Enter');
  await open('https://example.com/home', '<p>in</p>');
  await rest(300);
  assert.match(await page.evaluate(() => shadow.textContent), /a@x/);
});
