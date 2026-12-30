// Wires the page parts together: the menu opens when a login field is clicked or focused, a
// sent login is handed to the service worker, and the save prompt shows on the next page (or
// on this one, for sites that sign in without loading a new page).
/* global LW */

function openFor(target) {
  if (LW.filling) return;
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
// page's first login form. The keyboard shortcut (`fillHere`) looks for the same field, and says
// whether there is a form here or the focus is in a frame, which then looks for itself.
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !message) return;
  const focused = document.activeElement;
  const field = LW.isLoginField(focused)
    ? focused
    : LW.passwords()[0] || [...document.querySelectorAll('input')].find(LW.isLoginField);
  if (message.type === 'fillNow' && field) {
    void (LW.isCodeField(field) ? LW.pick(field, message) : LW.fillLogin(field, message, message));
  }
  if (message.type !== 'fillHere' || document.hidden) return;
  const top = window.top === window;
  const frame = top && !!focused && focused.localName === 'iframe';
  if (top) reply({ frame, form: !!field });
  if (!frame && field && (top || field === focused)) void LW.fillOrList(field);
});

void LW.offerSave();
void LW.carryOn();
