const { after, afterEach, before, beforeEach, describe, it, mock } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');
const emailService = require('../src/services/emailService');
const resendClient = require('../src/services/resendClient');

const RESEND_URL = 'https://api.resend.com/emails';
const VARIABLES = { EMAIL_ENABLED: 'true', RESEND_API_KEY: 're_fake', EMAIL_FROM: 'noreply@example.test', FRONTEND_URL: 'https://app.example.test/' };
const realFetch = globalThis.fetch;
const saved = { NODE_ENV: process.env.NODE_ENV };
let replies; // What the simulated provider answers, in order
let sent;

const reply = (status, body, headers) => new Response(JSON.stringify(body), { status, headers });
const OK = () => reply(200, { id: 'email-1' });

before(h.start);
after(h.stop);

beforeEach(() => {
  for (const name of Object.keys(VARIABLES)) saved[name] = process.env[name];
  Object.assign(process.env, VARIABLES);
  replies = [];
  sent = [];
  // ! Nothing leaves the machine: only requests to the test server are real
  mock.method(globalThis, 'fetch', async (url, options) => {
    if (String(url).startsWith('http://127.0.0.1:')) return realFetch(url, options);
    assert.equal(url, RESEND_URL);
    sent.push({ headers: options.headers, body: JSON.parse(options.body) });
    return (replies.shift() ?? OK)();
  });
});

afterEach(() => {
  mock.restoreAll();
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

describe('email switch', () => {
  it('needs EMAIL_ENABLED=true and every variable, and is always off in tests', () => {
    assert.equal(emailService.isConfigured(), false);
    process.env.NODE_ENV = 'production';
    assert.equal(emailService.isConfigured(), true);

    for (const value of ['', 'false', '1', 'TRUE']) {
      process.env.EMAIL_ENABLED = value;
      assert.equal(emailService.isConfigured(), false, `EMAIL_ENABLED=${value}`);
    }
    process.env.EMAIL_ENABLED = 'true';
    for (const name of ['RESEND_API_KEY', 'EMAIL_FROM', 'FRONTEND_URL']) {
      const value = process.env[name];
      delete process.env[name];
      assert.equal(emailService.isConfigured(), false, `without ${name}`);
      process.env[name] = value;
    }
  });

  it('does not contact the provider when it is off', async () => {
    await assert.rejects(emailService.sendPasswordResetEmail(h.uniqueEmail(), 'Ana', 'token'), /not configured/);
    assert.equal(sent.length, 0);
  });
});

describe('Resend client', () => {
  const message = { to: 'a@example.test' };
  const send = () => resendClient.send(message, { delays: [0, 0] });

  it('sends the headers Resend requires', async () => {
    assert.equal(await send(), 'email-1');
    const [{ headers, body }] = sent;
    assert.equal(headers.Authorization, 'Bearer re_fake');
    assert.ok(headers['User-Agent']);
    assert.deepEqual(body, message);
  });

  it('retries temporary problems with the same idempotency key', async () => {
    replies = [
      () => { throw new TypeError('fetch failed'); },
      () => reply(429, { name: 'rate_limit_exceeded' }),
    ];
    assert.equal(await send(), 'email-1');
    assert.equal(sent.length, 3);
    assert.equal(new Set(sent.map(({ headers }) => headers['Idempotency-Key'])).size, 1);

    await send();
    assert.notEqual(sent[3].headers['Idempotency-Key'], sent[0].headers['Idempotency-Key']);
  });

  it('gives up after two retries', async () => {
    replies = Array(5).fill(() => new Response('<html>', { status: 503 }));
    await assert.rejects(send(), /503 unknown_error/);
    assert.equal(sent.length, 3);
  });

  it('does not retry permanent problems nor reveal addresses', async () => {
    replies = [
      () => reply(403, { name: 'validation_error', message: 'You can only send to owner@example.test' }),
      () => reply(429, { name: 'daily_quota_exceeded', message: 'Quota' }),
    ];
    await assert.rejects(send(), (err) => /403 validation_error/.test(err.message) && !err.message.includes('owner@'));
    await assert.rejects(send(), /daily_quota_exceeded/);
    assert.equal(sent.length, 2);
  });
});

describe('emails from the API', () => {
  const until = async (condition) => {
    for (let i = 0; i < 100 && !condition(); i += 1) await new Promise((resolve) => setTimeout(resolve, 20));
    assert.ok(condition(), 'timed out');
  };

  beforeEach(() => mock.method(emailService, 'isConfigured', () => true));

  it('sends a reset link that works', async () => {
    const user = await h.createSession();
    await h.request('POST', '/auth/forgot-password', { body: { email: user.email } });
    await until(() => sent.length);

    const { body } = sent[0];
    assert.deepEqual([body.to, body.from, body.reply_to], [user.email, 'Voluntalia <noreply@example.test>', 'noreply@example.test']);
    const [, token] = body.text.match(/https:\/\/app\.example\.test\/reset-password\?token=(\w+)/);
    assert.ok(body.html.includes(token));
    const reset = await h.request('POST', '/auth/reset-password', { body: { token, new_password: 'N3w-password' } });
    assert.equal(reset.status, 200);
  });

  it('emails a notification to active volunteers who have not turned it off', async () => {
    const { token } = await h.createSession('COORDINATOR');
    const [byDefault, spanish, off, inactive, legal] = [
      await h.createSession(), await h.createSession(), await h.createSession(), await h.createSession(), await h.createSession('LEGAL'),
    ];
    const prefer = (user, body) => h.request('PUT', '/users/me/preferences', { token: user.token, body });
    await prefer(spanish, { language: 'es' });
    await prefer(off, { email_notifications: false });
    await h.request('PATCH', `/users/${inactive.id}/toggle-status`, { token });

    // Other volunteers in the database receive it too: without pauses
    const { sendNotificationEmails } = emailService;
    let finished = false;
    mock.method(emailService, 'sendNotificationEmails', async (...args) => {
      await sendNotificationEmails.call(emailService, ...args, 0);
      finished = true;
    });
    const log = mock.method(console, 'error', () => {});
    replies = [() => reply(422, { name: 'validation_error', message: 'Bad address' })];
    const message = 'Mañana a las 9\n<img src=x>';
    assert.equal((await h.request('POST', '/notification/send', { token, body: { message } })).status, 201);
    await until(() => finished);

    assert.equal(log.mock.callCount(), 1, 'a failure does not stop the rest');
    const to = (user) => sent.filter(({ body }) => body.to === user.email);
    assert.deepEqual([byDefault, spanish, off, inactive, legal].map((user) => to(user).length), [1, 1, 0, 0, 0]);
    const [{ body }] = to(spanish);
    assert.match(body.subject, /^Nuevo mensaje de Test COORDINATOR/);
    assert.match(to(byDefault)[0].body.subject, /^New message from/);
    assert.ok(body.html.includes('&lt;img') && !body.html.includes('<img'));
    assert.ok(body.text.includes(message) && body.text.includes('https://app.example.test/settings'));
  });

  it('keeps password resets available after many notifications', async () => {
    const { token } = await h.createSession('COORDINATOR');
    const user = await h.createSession();
    const log = mock.method(console, 'error', () => {});
    for (let i = 0; i < 6; i += 1) {
      await h.request('POST', '/notification/send', { token, body: { message: `n${i}`, receiver_id: user.id } });
    }
    await until(() => sent.length === 5 && log.mock.callCount() === 1);
    await h.request('POST', '/auth/forgot-password', { body: { email: user.email } });
    await until(() => sent.length === 6);
    assert.match(sent[5].body.subject, /^Reset/);
  });

  it('welcomes new users, and a provider failure does not affect the sign-up', async () => {
    const { token } = await h.createSession('COORDINATOR');
    const log = mock.method(console, 'error', () => {});
    replies = [() => reply(401, { name: 'validation_error', message: 'API key is invalid' })];
    const body = { name: 'Ana', email: h.uniqueEmail(), password: h.PASSWORD, country: 'Spain', city: 'Madrid' };
    assert.equal((await h.request('POST', '/auth/register', { token, body })).status, 201);
    await until(() => log.mock.callCount());

    assert.equal(sent[0].body.to, body.email);
    assert.match(sent[0].body.subject, /^Welcome/);
    const logged = JSON.stringify(log.mock.calls[0].arguments);
    assert.ok(logged.includes('401 validation_error') && !logged.includes(body.email) && !logged.includes('re_fake'));
  });
});
