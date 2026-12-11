// Wires the page parts together: the menu opens when a login field is clicked or focused, a
// sent login is handed to the service worker, and the save prompt shows on the next page (or
// on this one, for sites that sign in without loading a new page).
/* global LW */

function openFor(target) {
  if (LW.isLoginField(target) && (!LW.menu || LW.menu.field !== target)) void LW.openMenu(target);
}

document.addEventListener('focusin', (e) => openFor(e.target), true);
document.addEventListener('click', (e) => openFor(e.target), true);

// A sent login is stashed at once, but the prompt waits until the sent password field has
// gone, which is how a sign-in that stays on this page looks. If it is still there after
// 20 seconds the sign-in most likely failed, so no prompt; a new page offers on its own.
function offerWhenGone(field) {
  let waited = 0;
  const timer = setInterval(() => {
    waited += 500;
    if (LW.gone(field)) {
      clearInterval(timer);
      void LW.offerSave();
    } else if (waited >= 20000) {
      clearInterval(timer);
    }
  }, 500);
}

LW.watchSends((login) => {
  LW.closeMenu();
  void LW.ask({ type: 'captured', username: login.username, password: login.password }).then(() =>
    offerWhenGone(login.field),
  );
});

// Back on the tab, for example after unlocking Lockwell: a login that waited while the app
// was locked or closed is offered now, and a "locked" card refreshes.
window.addEventListener('focus', () => void LW.offerSave());
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void LW.offerSave();
});

// The popup's Fill: the service worker checked the site; this fills the focused form, or the
// page's first login form.
chrome.runtime.onMessage.addListener((message, sender) => {
  if (sender.id !== chrome.runtime.id || !message || message.type !== 'fillNow') return;
  const focused = document.activeElement;
  const field = LW.isLoginField(focused) ? focused : LW.passwords()[0];
  if (field) LW.fill(field, message.username, message.password);
});

void LW.offerSave();
