// `node --test`: unlocking against a pretend Lockwell, new and old (no Chrome needed).
import assert from 'node:assert/strict';
import { test, mock } from 'node:test';

let app;
const asked = [];
globalThis.chrome = {
  storage: { local: { get: async () => ({ token: 't' }) } },
  runtime: {
    sendNativeMessage: (_host, message, reply) => {
      asked.push(message.type);
      const answer = app(message);
      if (answer) reply(answer);
    },
  },
};
const { unlock } = await import('../src/lockwell.js');

const hello = (unlocked) => ({ ok: true, value: { paired: true, unlocked } });
const none = { ok: true, value: {} };

/** Runs an unlock with the clock moved on, so a minute passes at once. */
async function run(pretend) {
  asked.length = 0;
  app = pretend;
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  let done = false;
  const going = unlock().finally(() => (done = true));
  while (!done) {
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
    mock.timers.tick(500);
  }
  mock.timers.reset();
  return going;
}

test('Touch ID answers: one request, no waiting', async () => {
  assert.equal(await run((m) => m.type === 'unlock' && { ok: true, value: { unlocked: true } }), true);
  assert.deepEqual(asked, ['unlock']);
});

test('the password box: asks how things stand until it is unlocked, and asks to unlock once', async () => {
  let polls = 0;
  const pretend = (m) => (m.type === 'hello' ? hello((polls += 1) > 3) : { ok: true, value: { unlocked: false } });
  assert.equal(await run(pretend), true);
  assert.equal(asked.filter((a) => a === 'unlock').length, 1);
});

test('an older app says nothing about being unlocked, and still works', async () => {
  let polls = 0;
  assert.equal(await run((m) => (m.type === 'hello' ? hello((polls += 1) > 2) : none)), true);
});

test('Touch ID never answered while the person types the password instead', async () => {
  let polls = 0;
  assert.equal(await run((m) => m.type === 'hello' && hello((polls += 1) > 2)), true);
});

test('a closed app is opened, then asked once more', async () => {
  let open = false;
  let unlocked = false;
  const pretend = (m) => {
    if (m.type === 'openApp') return (open = true) && none;
    if (!open) return { ok: false, problem: 'notOpen' };
    if (m.type === 'unlock') return { ok: true, value: { unlocked: (unlocked = true) } };
    return hello(unlocked);
  };
  assert.equal(await run(pretend), true);
  assert.deepEqual(asked, ['unlock', 'openApp', 'hello', 'unlock']);
});

test('nobody unlocks: gives up after a minute', async () => {
  assert.equal(await run((m) => (m.type === 'hello' ? hello(false) : none)), false);
});

test('an unpaired browser stops at once', async () => {
  const pretend = (m) => (m.type === 'hello' ? { ok: true, value: { paired: false, unlocked: false } } : none);
  assert.equal(await run(pretend), false);
  assert.equal(asked.length, 2);
});
