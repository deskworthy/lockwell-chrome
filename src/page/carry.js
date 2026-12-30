// Going on with a sign-in: after Lockwell filled the username, the same login's password when
// that step shows; after the password, its one-time code. Same tab, two minutes, each once. It
// never sends a form, and fills only an empty field the person can see.
/* global LW */

const LOOK_MS = 400;
let turn = 0;

/** The pages around this frame, as Chrome reports them; none in the page itself. */
LW.ancestors = () => [...(location.ancestorOrigins || [])];

/** Whether a field is really on screen now: not scrolled away, cut off or see-through. */
function onScreen(field) {
  return new Promise((resolve) => {
    const look = new IntersectionObserver(([entry]) => {
      look.disconnect();
      resolve(entry.intersectionRatio > 0.5 && LW.visible(field));
    });
    look.observe(field);
  });
}

/** Whether the person is in another form's field, which must not lose the focus. */
function busy(field) {
  const at = document.activeElement;
  return !!at && at !== field && at.form !== field.form && at.matches('input, textarea, select, [contenteditable]');
}

const STEPS = {
  password: () => LW.passwords().find((p) => !p.value && !LW.wantsNew(p)),
  code: () => LW.emptyCode(),
};

async function goOn(step, field) {
  const got = await LW.ask({ type: 'carry', step, ancestors: LW.ancestors() });
  if (!got || field.value || !field.isConnected) return;
  // A menu still being asked for would open over the filled field.
  LW.menuTurn += 1;
  LW.closeMenu();
  if (step === 'code') {
    LW.fillCode(field, got.code);
    return;
  }
  // The page names another account than the one that was filled.
  const user = LW.usernameFor(field);
  if (user && user.value.trim() && user.value.trim() !== got.username) return;
  LW.fill(field, '', got.password);
  await LW.carryOn();
}

/** Watches for the next step while there is one. A page that follows no fill stops at once. */
LW.carryOn = async () => {
  const mine = ++turn;
  const next = await LW.ask({ type: 'waiting' });
  if (!next) return;
  const end = Date.now() + next.left;
  while (Date.now() < end && mine === turn) {
    const field = document.hidden ? null : STEPS[next.step]();
    if (field && !busy(field) && (await onScreen(field)) && mine === turn) {
      await goOn(next.step, field);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, LOOK_MS));
  }
};

/** Fills a login the person chose, and notes which one for the step after. */
LW.fillLogin = async (field, login, value) => {
  const kind = LW.fill(field, value.username, value.password);
  if (!kind) return;
  const code = login.code === true;
  const after = code ? 'code' : null;
  const next = kind === 'username' ? 'password' : after;
  const { vault, id } = login;
  await LW.ask({ type: 'filled', vault, id, username: value.username, code, next });
  // Typed over by hand: it is another account now.
  if (kind === 'username') {
    field.addEventListener('input', (e) => e.isTrusted && void LW.ask({ type: 'forget' }));
  }
  void LW.carryOn();
};
