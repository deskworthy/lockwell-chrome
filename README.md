# Lockwell for Chrome

Lockwell for Chrome fills your logins, saves new ones and generates strong passwords in
Chrome, using the passwords kept in [Lockwell](https://deskworthy.app/apps/password-manager?ref=github),
a password manager for the Mac from Deskworthy.

The extension does not store any passwords. It works only while the Lockwell app is running on
the same Mac, and it asks the app for each login when you use it.

The code is public under the MIT licence, so you can read everything that runs in your
browser before you install it.

> **Not on the Chrome Web Store yet.** For now you install it from this repository as an
> unpacked extension (steps below). It will be published on the Chrome Web Store later; when
> it is, this page will link to it, and the store version will update itself.

## What it does

Click a username or password field and Lockwell lists the logins saved for that site. Pick
one and it fills both fields. The list also works from the keyboard: arrow keys to move, Return to
fill, Escape to close.

Some sites ask for your username first and your password on the next page. Pick the login once,
and Lockwell fills the password when its field comes up. If the login has a one-time code, it
fills that too. This works for two minutes in the same tab, and you still press the site's own
button on each page. You can also click a code field and pick the login. One-time codes need
Lockwell 1.8.0.

The toolbar button lists the same logins and can search all
your vaults.

Shift-Command-L fills the login for the page you are on. If the site has several logins, it
opens the list. You can change the shortcut from the toolbar popup.

When Lockwell is locked, click **Unlock in Lockwell**. With Touch ID turned on in Lockwell, the
prompt comes up over Chrome. When the master password is due, Lockwell opens a small box for it.
After you unlock, the extension goes on with the fill, save or passkey you asked for. This
needs Lockwell 1.8.0; older versions open the Lockwell window.

After you sign in or sign up with a password Lockwell doesn't have, it asks whether to save
it and into which vault. If you changed the password of a login it already has, it offers to
update that login instead, and the earlier password stays in the item's history.

On a sign-up or change-password form, the new-password field offers a generated password:
20 characters with digits and symbols, or five words. When you send the form, Lockwell asks
to save the new login.

When a site offers to create a passkey, Lockwell saves it in your vault, on that site's login.
Next time, click Lockwell's card and Chrome signs in with it. Passkeys are stored the way
KeePassXC stores them. "Use another device or Chrome" hands the request back to Chrome.

On a two-factor setup page that shows a QR code, open the toolbar button: it offers to add the
one-time code to that site's login and shows the code to type into the site's confirm box. The
picture of the page is read inside the extension and never sent anywhere.

## Requirements

- A Mac with [Lockwell](https://deskworthy.app/apps/password-manager?ref=github) 1.5.2 or later.
- Google Chrome 116 or later.
- Windows is not supported yet. It will come with the Windows version of Lockwell.

## Install it (developer mode)

1. Download `lockwell-chrome-<version>.zip` from the
   [latest release](https://github.com/deskworthy/lockwell-chrome/releases/latest) and
   double-click it to unzip. Or clone the repository:
   `git clone https://github.com/deskworthy/lockwell-chrome.git`
2. In Chrome, open `chrome://extensions`.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and choose the `lockwell-chrome` folder (the one with
   `manifest.json` in it).
5. Pin it: click the puzzle piece in Chrome's toolbar, then the pin next to Lockwell.

Keep the folder where it is. Chrome loads the extension from it each time it starts.

To update later, download the new release and replace the folder's contents with it (or
`git pull`), then
click the reload arrow on the extension's card in `chrome://extensions`.

## Connect it to Lockwell

1. In Lockwell, open **Settings**, then **General**, and turn on
   **Fill passwords in Chrome**. It is off until you turn it on.
2. Click the Lockwell button in Chrome's toolbar, then **Pair with Lockwell**.
3. Lockwell shows a dialog with three words, and the popup shows the same three. If they
   match, click **Allow**.

You pair once per Chrome profile. To unpair every browser, use **Forget paired browsers** in
the same setting. Turning the setting off disconnects Chrome completely.

## How it works

Chrome extensions can't open files or talk to apps directly. The one supported way is
[native messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging):
Chrome starts a program named in a small manifest file and exchanges messages with it over
standard input and output.

```
Chrome extension  <-- native messaging -->  Lockwell (host mode)  <-- private socket -->  Lockwell app
```

- When you turn on **Fill passwords in Chrome**, Lockwell writes that manifest to
  `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/app.deskworthy.lockwell.json`.
  It names the Lockwell app itself as the program and allows only this extension's ID to start
  it. Turning the setting off deletes the file.
- When the extension sends a message, Chrome starts Lockwell in a small relay mode. The relay
  passes the message to the running app over a private socket that only your user account can
  open, and passes the answer back. The relay keeps nothing.
- The running app answers once it is unlocked. You unlock it with Touch ID or your master
  password, always in Lockwell's own window or prompt. The extension never sees or asks for your
  master password.
- **Unlock with your Mac**, off by default in Lockwell's settings, lets a paired Chrome fill
  whenever your Mac is unlocked. Anyone using your unlocked Mac can then fill your logins.

### What the extension can and cannot get

- A page can only ask for logins that belong to its own site. The extension takes the
  address from Chrome, not from the page, and `accounts.example.com` counts as the same site
  as `example.com`.
- A login's password is sent only for a login you picked, and only on `https` pages (or
  `localhost`).
- After you pick a login, the extension remembers for two minutes which one it was, in that tab
  and in memory only. The next page of the same site can then get its password and its one-time
  code, once each. It gets them only when an empty field for them is on screen.
- For one-time codes the extension gets the current code, never the secret that makes them.
- The next step is never filled in a frame placed inside another site. Codes are never sent to one.
- Lockwell never sends a form for you.
- Lists show titles and usernames, never passwords.
- Every request carries the token from pairing. Lockwell stores only a hash of that token
  and refuses any request without a known one, so another program on your Mac can't ask
  quietly.
- Nothing is sent over the network. The extension makes no web requests, and the Lockwell
  app adds none for this.

### Permissions

| Permission | Why |
|---|---|
| `nativeMessaging` | To talk to the Lockwell app on your Mac. |
| `storage` | To keep the pairing token and your "Never for this site" list. |
| `activeTab` | So the toolbar popup can fill the tab you are looking at, and read a two-factor QR code on it when you open the popup. |
| Content script on `https` pages and `localhost` | To show Lockwell's menu in login fields and the save prompt after you sign in. It reads login forms only. A second, small script in the page's own world (top frame only) answers the page's passkey requests through Lockwell and hands anything it cannot handle back to Chrome. |

Because of the content script, Chrome warns that the extension can "read and change your
data on websites". Password manager extensions carry this warning since they have to see a
login form to fill it.

## The code

| File | What it does |
|---|---|
| `manifest.json` | The extension's permissions and files. |
| `src/lockwell.js` | Sends messages to the Lockwell app, adds the pairing token, and waits for an unlock. |
| `src/background.js` | Answers the page script, and holds a sent login, in memory only, until you save or dismiss it. |
| `src/recent.js` | Remembers which login was just filled in a tab, for the password or code that comes next. |
| `src/popup.*` | The toolbar popup. |
| `src/popup-qr.js` | Reads a two-factor QR code on the tab with Chrome's built-in barcode reader and adds its code to that site's login. |
| `src/passkeys.js` | Builds a passkey request's client data from the tab's real address and asks Lockwell to create or sign. |
| `src/page/` | The page script: finding login and code fields, the fill menu, the next step of a sign-in (`carry.js`), the save prompt and the passkey cards. `webauthn.js` runs in the page's world and stands in for `navigator.credentials`. |
| `_locales/` | The extension's text. |
| `test/` | Tests, run with `node --test`. The page tests need Playwright and a browser; the top of `page.test.mjs` says how. |

There is no build step and there are no dependencies: what you load is what is in this
repository.

The `key` in `manifest.json` is a public key. Its only job is to give the unpacked extension
the fixed ID that Lockwell's manifest allows (`daghagdpifnaobmnlfkcjgikdhnjdbll`). If you
change it, Lockwell won't answer.

## Problems

- "Turn on Chrome filling in Lockwell": the setting **Fill passwords in Chrome** is off, or
  Lockwell is not installed. Turn it on in Lockwell's Settings, General, then click
  **Try again** in the popup.
- Nothing appears in a login field: the extension runs only on `https` pages and
  `localhost`. Pages that were already open when you installed it need a reload.
- Report problems at support@deskworthy.app or open an issue here.

## Licence

MIT. See [LICENSE](LICENSE).
