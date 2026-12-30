// What every page part shares: one shadow root, so a page's styles never reach Lockwell's menu
// or prompt and Lockwell's never reach the page; its styles; and a small element builder.
/* exported LW */

// eslint-disable-next-line no-var
var LW = {};

LW.t = (key, ...subs) => chrome.i18n.getMessage(key, subs) || key;

LW.ask = (message) =>
  new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(message, (answer) => {
        resolve(chrome.runtime.lastError ? null : answer);
      });
    } catch {
      // The extension was updated or removed while the page stayed open.
      resolve(null);
    }
  });

/** Unlocks Lockwell. True once it is unlocked, false when that did not happen in a minute. */
LW.unlock = async () => {
  const answer = await LW.ask({ type: 'unlock' });
  return !!answer && answer.unlocked === true;
};

LW.STYLE = `
:host { all: initial; }
* { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
.card { position: fixed; z-index: 2147483647; background: #fff; color: #1c2024;
  border: 1px solid #d9dde3; border-radius: 10px; box-shadow: 0 8px 28px rgba(15, 23, 42, .18);
  font-size: 13px; line-height: 1.35; overflow: hidden; }
.head { display: flex; align-items: center; gap: 6px; padding: 8px 10px; font-weight: 600;
  font-size: 12px; color: #2f5bea; border-bottom: 1px solid #eef0f3; }
.head .x { margin-left: auto; color: #6b7480; cursor: pointer; border: 0; background: none; font-size: 14px; }
.mark { width: 16px; height: 16px; display: inline-block; }
.row { display: flex; align-items: center; gap: 8px; width: 100%; padding: 8px 10px; border: 0;
  background: none; text-align: left; cursor: pointer; color: inherit; font-size: 13px; }
.row:hover, .row.on { background: #e8eefd; }
.tile { width: 26px; height: 26px; border-radius: 7px; background: #e8eefd; color: #2f5bea;
  display: grid; place-items: center; font-weight: 700; flex: none; }
.lines { display: flex; flex-direction: column; min-width: 0; }
.main { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sub { color: #6b7480; font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mono { font-family: ui-monospace, Menlo, monospace; font-size: 12px; }
.note { padding: 6px 10px 8px; color: #6b7480; font-size: 12px; }
.list { max-height: 320px; overflow-y: auto; }
.link.on { text-decoration: underline; }
.say { position: fixed; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.link { border: 0; background: none; color: #2f5bea; cursor: pointer; font-size: 12px; padding: 6px 10px 10px; }
.grid { display: grid; grid-template-columns: 72px 1fr; gap: 6px 10px; padding: 10px; align-items: center; }
.grid .k { color: #6b7480; font-size: 12px; }
.grid select { font-size: 13px; padding: 3px 4px; border-radius: 6px; border: 1px solid #d9dde3; }
.buttons { display: flex; gap: 6px; justify-content: flex-end; padding: 0 10px 10px; }
.btn { border: 1px solid #d9dde3; background: #fff; color: #1c2024; border-radius: 6px;
  padding: 5px 10px; font-size: 12px; cursor: pointer; }
.btn.go { background: #2f5bea; border-color: #2f5bea; color: #fff; font-weight: 600; }
.btn.quiet { border-color: transparent; color: #6b7480; margin-right: auto; }
.way { display: block; width: 100%; text-align: left; border-top: 1px solid #eef0f3; padding: 8px 12px 10px; }
.note.error { color: #c0362c; }
@media (prefers-color-scheme: dark) {
  .card { background: #1f2329; color: #e8eaed; border-color: #3a3f47; }
  .head { border-bottom-color: #2c3138; color: #7d9bff; }
  .row:hover, .row.on { background: #263254; }
  .tile { background: #263254; color: #9db3ff; }
  .btn { background: #2a2f36; color: #e8eaed; border-color: #3a3f47; }
  .grid select { background: #2a2f36; color: #e8eaed; border-color: #3a3f47; }
  .way { border-top-color: #2c3138; }
  .note.error { color: #f07a7a; }
}
`;

/** The shadow root every Lockwell part on this page draws into. */
LW.root = () => {
  if (LW.shadow) return LW.shadow;
  const host = document.createElement('lockwell-ui');
  document.documentElement.appendChild(host);
  LW.shadow = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = LW.STYLE;
  LW.shadow.appendChild(style);
  return LW.shadow;
};

/** Has a screen reader say something, without moving the focus. */
LW.say = (words) => {
  if (!LW.saying) {
    LW.saying = LW.el('div', { class: 'say', role: 'status' });
    LW.root().appendChild(LW.saying);
  }
  // A region is read when it changes, not when it appears.
  setTimeout(() => {
    LW.saying.textContent = words;
  }, 50);
};

/** `el('div', { class: 'row' }, child, 'text')`; text is always set as text, never as HTML. */
LW.el = (tag, attrs, ...children) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v);
  }
  for (const c of children) {
    if (c !== null && c !== undefined) node.append(c);
  }
  return node;
};

/** Lockwell's icon, inline so the page never learns the extension's address. */
LW.ICON = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAAXNSR0IArs4c6QAABSJJREFUWAntVr1vHEUUfzt7e3f+wHFsk4TIFIgCJCNFRkhpkHBCAShy4H+goLdCgWj4AxAICQREgsKIAgqKIAQFShxEQQpkRQREJBc2GEIBiZT4fHc7X/ze7Mzsjn2WXEGT0e3Om5n38Xu/eTO3RPfb/8xAdlD8Nz6046pNS0aZRaPVhM3IkiH+EVn3hhwm/Lzx88aStZQJkfcE5es73c7axVey3VGxRgK48L4828rzt0hkp4So4lkXGDIEftyQewyqrlqwPPYK3BktyRh9XZXlygevzV2uLOv3PgAr78kzIheXMhKTUg5HBsCkB+KDOhxBDkDYFDJ0Rd4BaXpHanX+49cfvFKHJ0oAXFi1E8Pbg2t50VlQ5cDpOSc+K5erkx0EfrkgIRD3lf7+9bzVJiWHP5uJ7PQnr57oBRCtIHDf+2e4lItiYdDvs+eYQeW4CuZcu8Sq9QQUbJydZyjI3EvZBxPFgr2jlxDqK47HLQGgpF2kQpBSmm3weIfcO6dphnt1ajCsx+59jwH7yqlNUstFLBwEQI5bYJLS1MF9YHRujoNYVHkJnSyrHBtNVPhUKraagBmHs8KZ0aSGcpyhhZYwgMA4YIYkGIgBvbFzwrI7YpqefWqMTj8x5vz88NMufXutBxMuqQpUpV+BDnPaatIaDhotAVBqhfw1GPAARjiTUtHLLz5ALy1NRzdPPj5GJ2YyuvjFHWq1hGNqFAABAArMNRtOed1UiewRgAEwC66HXPIYz2Co6KFZS+eenqqNvLT8zDSdnLPUH3j74KPhR5YAUKrENmFAKoX8DYoQKJlu/wR5CICzUwL7neB2Dnlu7khGN7cktVu4NmHrttGzyGNh4J99N1oCoESA3NHEW9AEwENLGlft9l8DB5CpbjYG/futHm6+nGQoWAaBFhIRqFYNhpst8aLAQKC92Ze8LXw0AeDmVkmff7NNxjtnZyx/9vVv9OvmENeuiVvGPkpQ7h74KLEFLDdbCkAz/UCJh3vOSmEOlevHmoQo6J1P/6CNrXvRz8bmPXp7dRvHsthjX/lhe6be+YTcbMkW4J8Pa6gCZBFo4z5uB1YNTlG33aXJ8SL6mYDcbneoP8S24W6I+rBt2mfOd8pACoCPqMvY1wBCBCDBKbNy9KigmSPtCGB2uk0zKM7NW4pycNoMylUQxhUAnqlbsgUWVYq/TscAs2A05D0P7+uxmZy6nTx6YfnYDN+gbA+75pPYY82xHE33/BdgUeAYctCQcTMDzkRKSfPHJ2sPXpo/zv92d6kl8phxYC/4OMQWoAYYcaMGIhBXC7ys6ZH57j4Ajz48hjVmoLoDAu0RBOwzHHE+Sc2W1IA2KqOs5RgIhg4ALOoxO9H09+1dXuIVVH+GwMxaxV7Q5T4mAM2M141OvkESAKjwXbg6kAH2xzfemx9t0LurvzRAEfXLFhX48uHtcwA86AiAGcj5dFHybZgAwE23TqasnUC7SrK+Fdm5Nh0alEUEwDpVWumxcwxgLTZsAWhYj2MIySkQE8WaloMb/E0QKxkZ8b4np8F9FXNY/2DM2xJ1fA01A2WiDR11Y1Bka8l8c8Dywrnvz5gsv4QbZdLoYcyS1xy1zAoevOpxtcjvkc0Ft2aHrDq/dfX5K02lpCDCwmMvXD1rLT7LiU7hPywN5oJ7MNUGBbPRPdNu7XUwtLL13XOX9yqNBMBKJ5e/HO8OppZQuYvWyglmmed5aw7T3NnIRA+Vty7v9tb+/HE5Kb7D+Liv858w8C/9zCcEFixqhAAAAABJRU5ErkJggg==';

LW.head = (title, onClose) =>
  LW.el(
    'div',
    { class: 'head' },
    LW.el('img', { class: 'mark', src: LW.ICON, alt: '' }),
    title,
    onClose ? LW.el('button', { class: 'x', 'aria-label': LW.t('close'), onclick: onClose }, '✕') : null,
  );
