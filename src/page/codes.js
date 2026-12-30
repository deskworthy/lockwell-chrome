// One-time code fields, and sign-ins that ask for the username on a page of its own: how they
// are told from other fields. When in doubt a field is neither, and nothing is offered.
/* global LW */

const CODE_TYPES = new Set(['text', 'tel', 'number', 'password', '']);
const CODE = /\b(otp|totp|mfa|2 ?fa|tfa|one ?time|(verification|auth|authentication|authenticator|login) code|two ?factor|passcode)\b/;
const NOT_CODE = /\b(backup|recovery|coupon|promo|voucher|gift|postal|zip|card|cvc|cvv)\b/;
const SIGN_IN = /\b(log ?[io]n|sign ?[io]n|auth|authenticate|sessions?|identifier|sso|accounts?|idp)\b/;
const NOT_SIGN_IN = /\b(sign ?up|register|registration|join|create|subscribe|newsletter|search|checkout)\b/;

/** Attribute words as a person reads them: "loginOtpCode" is "login otp code". */
const plain = (parts) =>
  parts
    .map((p) => p || '')
    .join(' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .toLowerCase();

const attributes = (node, names) => plain(names.map((n) => node.getAttribute(n)));
const autocomplete = (input) => (input.getAttribute('autocomplete') || '').toLowerCase();

/** The boxes of a code typed one digit to a box, else none. */
function boxes(input) {
  if (input.maxLength !== 1) return [];
  const all = [...(input.form || document).querySelectorAll('input')].filter(
    (i) => i.maxLength === 1 && CODE_TYPES.has(i.type) && LW.visible(i),
  );
  return all.length >= 6 && all.length <= 8 ? all : [];
}

LW.isCodeField = (input) => {
  if (!(input instanceof HTMLInputElement) || !CODE_TYPES.has(input.type) || !LW.visible(input)) return false;
  if (autocomplete(input).includes('one-time-code') || boxes(input).length > 0) return true;
  // A password field is only a code field when the page says so.
  if (input.type === 'password' || (input.maxLength >= 0 && input.maxLength < 6)) return false;
  const words = attributes(input, ['name', 'id', 'aria-label', 'placeholder']);
  return CODE.test(words) && !NOT_CODE.test(words);
};

/** The page's code field that is still empty. */
LW.emptyCode = () =>
  [...document.querySelectorAll('input')].find((i) => LW.isCodeField(i) && [i, ...boxes(i)].every((b) => !b.value));

LW.fillCode = (field, code) => {
  const each = boxes(field);
  LW.filling = true;
  if (each.length === code.length) each.forEach((box, i) => LW.set(box, code[i]));
  else if (each.length === 0) LW.set(field, code);
  LW.filling = false;
};

/** Whether a field is the username of a sign-in that asks for the password afterwards. */
LW.isUsernameStep = (input) => {
  if (!(input instanceof HTMLInputElement) || !['text', 'email', 'tel', ''].includes(input.type)) return false;
  if (!LW.visible(input) || LW.isCodeField(input) || LW.passwords(input.form || document).length > 0) return false;
  const form = input.form ? attributes(input.form, ['name', 'id', 'class', 'action', 'aria-label']) : '';
  const own = attributes(input, ['name', 'id', 'aria-label', 'placeholder']);
  const around = `${form} ${plain([location.hostname, location.pathname])}`;
  if (NOT_SIGN_IN.test(`${own} ${around}`)) return false;
  if (autocomplete(input).includes('username')) return true;
  const texts = [...(input.form || document).querySelectorAll('input')].filter(
    (i) => ['text', 'email', 'tel', ''].includes(i.type) && LW.visible(i),
  );
  return (
    texts.length === 1 &&
    (input.type === 'email' || /\b(user|username|userid|login|e ?mail|identifier)\b/.test(own)) &&
    SIGN_IN.test(around)
  );
};
