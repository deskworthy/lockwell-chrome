// Wires the page parts together: the menu opens when a login field is clicked or focused, a
// sent login is handed to the service worker, and the save prompt shows on the next page (or
// on this one, for sites that sign in without loading a new page).
/* global LW */

function openFor(target) {
  if (LW.isLoginField(target) && (!LW.menu || LW.menu.field !== target)) void LW.openMenu(target);
}

document.addEventListener('focusin', (e) => openFor(e.target), true);
document.addEventListener('click', (e) => openFor(e.target), true);

LW.watchSends((login) => {
  LW.closeMenu();
  void LW.ask({ type: 'captured', username: login.username, password: login.password }).then(() => {
    setTimeout(() => void LW.offerSave(), 1500);
  });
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
