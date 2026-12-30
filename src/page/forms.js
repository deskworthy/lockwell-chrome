// Login forms on the page: which fields are a username and a password, whether a password
// field wants a new password, filling them the way typing would, and reading what was sent.
/* global LW */

/** Whether a person can see a field. Pages keep decoys: see-through, tiny or left of the page. */
LW.visible = (input) => {
  const box = input.getBoundingClientRect();
  return (
    box.width > 2 &&
    box.height > 2 &&
    box.right + scrollX > 0 &&
    box.bottom + scrollY > 0 &&
    input.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
    !input.closest('[aria-hidden="true"]')
  );
};

const USERNAME_TYPES = new Set(['text', 'email', 'tel', '']);

/** Password fields that can be seen, in page order; one that takes a one-time code is not one. */
LW.passwords = (scope) =>
  [...(scope || document).querySelectorAll('input[type="password"]')].filter(
    (input) => LW.visible(input) && !LW.isCodeField(input),
  );

/** The username field that belongs to a password field: the closest visible text field before it. */
LW.usernameFor = (password) => {
  const scope = password.form || document;
  const inputs = [...scope.querySelectorAll('input')].filter(LW.visible);
  const at = inputs.indexOf(password);
  for (let i = at - 1; i >= 0; i -= 1) {
    const input = inputs[i];
    if (input.type === 'password') continue;
    if (USERNAME_TYPES.has(input.type)) return input;
  }
  return null;
};

/** Whether a password field asks for a new password: sign up, or a change of password. */
LW.wantsNew = (password) => {
  const auto = (password.getAttribute('autocomplete') || '').toLowerCase();
  if (auto.includes('new-password')) return true;
  if (auto.includes('current-password')) return false;
  return LW.passwords(password.form || document).length >= 2;
};

/** Whether a field is one Lockwell offers its menu in. */
LW.isLoginField = (input) => {
  if (!(input instanceof HTMLInputElement) || !LW.visible(input)) return false;
  if (input.type === 'password' || LW.isCodeField(input) || LW.isUsernameStep(input)) return true;
  if (!USERNAME_TYPES.has(input.type)) return false;
  const password = LW.passwords(input.form || document)[0];
  return !!password && LW.usernameFor(password) === input;
};

/** Sets a value as if typed, so the page's own scripts see it. */
LW.set = (input, value) => {
  if (!input) return;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  input.focus();
  setter.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
};

/** Fills the login form around a field: its username and its password. `filling` keeps the menu
 *  from opening again while the focus moves through the fields. Says what it filled: 'password',
 *  'username' on a page that asks for that alone, or null. */
LW.fill = (field, username, password) => {
  const pass = field && field.type === 'password' ? field : LW.passwords(field && field.form)[0];
  if (!pass) {
    if (!username || !LW.isUsernameStep(field)) return null;
    LW.filling = true;
    LW.set(field, username);
    LW.filling = false;
    return 'username';
  }
  LW.filling = true;
  if (username) LW.set(LW.usernameFor(pass), username);
  LW.set(pass, password);
  LW.filling = false;
  return 'password';
};

/** Fills every new-password field of the form, so "confirm password" matches too. */
LW.fillNew = (field, password) => {
  LW.filling = true;
  for (const p of LW.passwords(field.form || document)) {
    if (LW.wantsNew(p) || p === field) LW.set(p, password);
  }
  LW.filling = false;
};

/** The username and the newest password of a form being sent. */
LW.read = (scope) => {
  const passwords = LW.passwords(scope).filter((p) => p.value);
  if (passwords.length === 0) return null;
  const password = passwords[passwords.length - 1];
  const user = LW.usernameFor(passwords[0]);
  return { username: user ? user.value.trim() : '', password: password.value, field: password };
};

/** Whether a clicked button is a page control, not a sign-in: an icon with no words (the
 *  show-password eye), a toggle, or one that shows, hides, cancels or closes something. A
 *  submit button is always a sign-in. */
function isControl(button) {
  if (button.type === 'submit') return false;
  if (button.hasAttribute('aria-pressed')) return true;
  const words = `${button.textContent || ''} ${button.getAttribute('aria-label') || ''}`.trim();
  return !(button.textContent || '').trim() || /\b(show|hide|reveal|toggle|view|cancel|close|back|forgot)\b/i.test(words);
}

/** Whether the sent password field has gone: removed or hidden, as after a sign-in. */
LW.gone = (field) => !field || !field.isConnected || !LW.visible(field);

/** Notes a login when a form with a password is sent, by submit, a button or Return. */
LW.watchSends = (onSend) => {
  const send = (scope) => {
    const login = LW.read(scope);
    if (login) onSend(login);
  };
  document.addEventListener('submit', (e) => send(e.target), true);
  document.addEventListener(
    'click',
    (e) => {
      // Also `role="button"`: many single-page sites sign in from a styled div, with no form.
      const button =
        e.target instanceof Element && e.target.closest('button, input[type="submit"], [role="button"]');
      if (!button || isControl(button)) return;
      send(button.form || button.closest('form') || document);
    },
    true,
  );
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Enter' && e.target instanceof HTMLInputElement && e.target.type === 'password') {
        send(e.target.form || document);
      }
    },
    true,
  );
};
