const { after, before, it } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');

// In its own file: the counters are per process and these tests use them up
before(h.start);
after(h.stop);

it('stops failed logins spread over many accounts from the same IP', async () => {
  const user = await h.createSession();
  const attempts = await Promise.all(Array.from({ length: 50 }, () => h.login(h.uniqueEmail(), 'wrong')));
  assert.ok(attempts.every(({ status }) => status === 401));
  assert.equal((await h.login(user.email)).status, 429);
});

it('stops password reset requests for many emails from the same IP', async () => {
  const ask = () => h.request('POST', '/auth/forgot-password', { body: { email: h.uniqueEmail() } });
  for (let i = 0; i < 20; i += 1) assert.equal((await ask()).status, 503);
  assert.equal((await ask()).status, 429);
});
