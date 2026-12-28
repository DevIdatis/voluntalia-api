const { after, before, describe, it, mock } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');
const emailService = require('../src/services/emailService');
const { PasswordResetToken } = require('../src/models');

const { request, login, createSession, uniqueEmail, PASSWORD } = h;
const newUser = (extra) => ({
  name: 'New user',
  email: uniqueEmail(),
  password: PASSWORD,
  country: 'ES',
  city: 'Madrid',
  ...extra,
});

let coordinator;
before(async () => {
  await h.start();
  coordinator = await createSession('COORDINATOR');
});
after(h.stop);

describe('register', () => {
  it('creates volunteers by default', async () => {
    const { status, data } = await request('POST', '/auth/register', { token: coordinator.token, body: newUser() });
    assert.equal(status, 201);
    assert.equal(data.user.role, 'VOLUNTEER');
    assert.equal(data.user.password_hash, undefined);
  });

  it('is closed to anonymous users, volunteers and legal, whatever the role', async () => {
    const volunteer = await createSession();
    const legal = await createSession('LEGAL');
    for (const role of [undefined, 'VOLUNTEER', 'COORDINATOR', 'LEGAL']) {
      for (const [token, expected] of [[undefined, 401], [volunteer.token, 403], [legal.token, 403]]) {
        const { status } = await request('POST', '/auth/register', { token, body: newUser({ role }) });
        assert.equal(status, expected);
      }
    }
  });

  it('lets a coordinator assign any role', async () => {
    const { status, data } = await request('POST', '/auth/register', {
      token: coordinator.token,
      body: newUser({ role: 'COORDINATOR' }),
    });
    assert.equal(status, 201);
    assert.equal(data.user.role, 'COORDINATOR');
  });

  it('rejects weak passwords, repeated emails and unknown skills', async () => {
    const { token } = coordinator;
    const weak = await request('POST', '/auth/register', { token, body: newUser({ password: 'aaa111' }) });
    assert.equal(weak.status, 400);

    const body = newUser();
    await request('POST', '/auth/register', { token, body });
    const repeated = await request('POST', '/auth/register', { token, body });
    assert.equal(repeated.status, 409);

    const unknown = await request('POST', '/auth/register', { token, body: newUser({ skills: [h.MISSING_ID] }) });
    assert.equal(unknown.status, 400);
  });
});

describe('session', () => {
  it('allows two logins in the same second', async () => {
    const { email } = await createSession();
    const results = await Promise.all([login(email), login(email), login(email)]);
    assert.deepEqual(results.map((r) => r.status), [200, 200, 200]);
  });

  it('renews the access token until logout', async () => {
    const user = await createSession();
    const body = { refresh_token: user.refreshToken };

    const renewed = await request('POST', '/auth/refresh', { body });
    assert.equal(renewed.status, 200);
    const me = await request('GET', '/auth/me', { token: renewed.data.accessToken });
    assert.equal(me.data.user.id, user.id);

    await request('POST', '/auth/logout', { body });
    assert.equal((await request('POST', '/auth/refresh', { body })).status, 401);
  });

  it('cuts access at once when a user is deactivated', async () => {
    const user = await createSession();
    const toggle = () =>
      request('PATCH', `/users/${user.id}/toggle-status`, { token: coordinator.token });

    assert.equal((await toggle()).status, 200);
    assert.equal((await request('GET', '/auth/me', { token: user.token })).status, 401);
    assert.equal((await login(user.email)).status, 401);

    await toggle();
    const refresh = await request('POST', '/auth/refresh', { body: { refresh_token: user.refreshToken } });
    assert.equal(refresh.status, 401);
  });

  it('does not let a coordinator deactivate their own account', async () => {
    const { status } = await request('PATCH', `/users/${coordinator.id}/toggle-status`, {
      token: coordinator.token,
    });
    assert.equal(status, 409);
  });

  it('blocks an account after ten failed logins without affecting others', async () => {
    const target = await createSession();
    const other = await createSession();
    for (let i = 0; i < 10; i += 1) {
      assert.equal((await login(target.email, 'wrong')).status, 401);
    }
    assert.equal((await login(target.email)).status, 429);
    assert.equal((await login(other.email)).status, 200);
  });
});

describe('password reset', () => {
  it('reports that it is unavailable when email is not configured', async () => {
    const { status, data } = await request('POST', '/auth/forgot-password', { body: { email: uniqueEmail() } });
    assert.equal(status, 503);
    assert.equal(data.code, 'EMAIL_NOT_CONFIGURED');
  });

  it('sends a single-use link, closes sessions and does not reveal accounts', async (t) => {
    t.after(() => mock.restoreAll());
    mock.method(emailService, 'isConfigured', () => true);
    let deliver;
    const delivered = new Promise((resolve) => { deliver = resolve; });
    const send = mock.method(emailService, 'sendPasswordResetEmail', async (...args) => deliver(args));

    const user = await createSession();
    const unknown = await request('POST', '/auth/forgot-password', { body: { email: uniqueEmail() } });
    const known = await request('POST', '/auth/forgot-password', { body: { email: user.email } });
    assert.deepEqual([unknown.status, unknown.data], [known.status, known.data]);

    const [to, , token] = await delivered;
    assert.equal(to, user.email);
    assert.equal(send.mock.callCount(), 1);
    assert.equal(await PasswordResetToken.count({ where: { token } }), 0, 'stored in clear');

    const reset = (new_password) =>
      request('POST', '/auth/reset-password', { body: { token, new_password } });
    assert.equal((await reset('short')).data.code, 'INVALID_PASSWORD');

    const attempts = await Promise.all([reset('N3w-password'), reset('N3w-password')]);
    assert.deepEqual(attempts.map((r) => r.status).sort(), [200, 400]);
    assert.equal((await reset('N3w-password')).data.code, 'TOKEN_ALREADY_USED');

    assert.equal((await login(user.email)).status, 401);
    assert.equal((await login(user.email, 'N3w-password')).status, 200);
    const refresh = await request('POST', '/auth/refresh', { body: { refresh_token: user.refreshToken } });
    assert.equal(refresh.status, 401);
  });

  it('rejects unknown tokens', async () => {
    const { status, data } = await request('POST', '/auth/reset-password', {
      body: { token: 'f'.repeat(64), new_password: PASSWORD },
    });
    assert.equal(status, 400);
    assert.equal(data.code, 'INVALID_TOKEN');
  });
});

describe('email content', () => {
  it('escapes the user name', async (t) => {
    t.after(() => mock.restoreAll());
    const send = mock.method(emailService, 'sendSecureEmail', async () => {});
    await emailService.sendPasswordResetEmail('a@example.test', '<img src=x>', 'token');
    await emailService.sendWelcomeEmail('a@example.test', '<img src=x>', 'token');
    for (const { arguments: [, , html] } of send.mock.calls) {
      assert.ok(html.includes('&lt;img src=x&gt;'));
      assert.ok(!html.includes('<img src=x>'));
    }
  });

  it('never sends real emails during tests', () => {
    assert.equal(emailService.isConfigured(), false);
  });
});
