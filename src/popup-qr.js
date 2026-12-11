// The popup's one-time code offer: when the page shows a two-factor
// QR code, a button adds it to the login saved for this site. The picture of the tab is read
// here with Chrome's own barcode reader and never leaves the popup; only the otpauth link
// goes to Lockwell, which refuses any login not saved for this exact site.

import { ask, text as t } from './lockwell.js';

/** The first time-based code link in the visible part of the tab, or null. */
export async function codeLinkOnPage() {
  if (typeof BarcodeDetector === 'undefined') return null;
  try {
    const shot = await chrome.tabs.captureVisibleTab({ format: 'png' });
    const bitmap = await createImageBitmap(await (await fetch(shot)).blob());
    const codes = await new BarcodeDetector({ formats: ['qr_code'] }).detect(bitmap);
    const hit = codes.find((c) => c.rawValue.toLowerCase().startsWith('otpauth://totp/'));
    return hit ? hit.rawValue : null;
  } catch {
    // A page Chrome will not capture, such as the Web Store or a settings page.
    return null;
  }
}

function spaced(code) {
  const half = Math.ceil(code.length / 2);
  return `${code.slice(0, half)} ${code.slice(half)}`;
}

/**
 * One row per login for this site: "Add the one-time code from this page's QR to GitHub".
 * After a click the row shows the code the site's confirm box asks for.
 */
export function codeRows(el, logins, link, url) {
  return logins.map((login) => {
    const row = el('button', { class: 'row wide' }, el('span', { class: 'tile' }, '▦'), t('qrAdd', login.title));
    row.addEventListener('click', async () => {
      row.disabled = true;
      const answer = await ask({ type: 'setCode', vault: login.vault, id: login.id, url, link });
      const words = answer.ok
        ? [el('span', { class: 'main' }, t('qrAdded', login.title)), el('span', { class: 'sub' }, t('qrConfirm'))]
        : [el('span', { class: 'sub' }, answer.message || t('noAnswer'))];
      const shown = el('div', { class: 'row' }, el('span', { class: 'lines' }, ...words));
      if (answer.ok) shown.append(el('span', { class: 'mono' }, spaced(answer.value.code)));
      row.replaceWith(shown);
    });
    return row;
  });
}
