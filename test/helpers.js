const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

// ! Tests write data: they only run against a database reserved for them, and
// never read the PG* variables of the developer's .env.
const database = process.env.TEST_PGDATABASE || 'voluntalia_autotest';
if (!database.endsWith('_autotest')) {
  throw new Error(`TEST_PGDATABASE must end in "_autotest" (got "${database}")`);
}

Object.assign(process.env, {
  NODE_ENV: 'test',
  PGHOST: process.env.TEST_PGHOST || '127.0.0.1',
  PGPORT: process.env.TEST_PGPORT || '55432',
  PGDATABASE: database,
  PGUSER: process.env.TEST_PGUSER || 'postgres',
  PGPASSWORD: process.env.TEST_PGPASSWORD || 'autotest',
  ACCESS_TOKEN_SECRET: 'test-access-secret',
  ACCESS_TOKEN_TTL: '1h',
  REFRESH_TOKEN_SECRET: 'test-refresh-secret',
  REFRESH_TOKEN_TTL: '1d',
  // Without trailing separator, as in .env.example
  PIVOT: fs.mkdtempSync(path.join(os.tmpdir(), 'voluntalia-files-')),
  FILES_PATH: 'http://127.0.0.1:1/files',
  CORS_ORIGINS: '',
});

const app = require('../src/app');
const { sequelize, User } = require('../src/models');
const bcrypt = require('bcrypt');

const PASSWORD = 'Passw0rd!';
const MISSING_ID = '00000000-0000-4000-8000-000000000000';
let server;

exports.PASSWORD = PASSWORD;
exports.MISSING_ID = MISSING_ID;

exports.start = () =>
  new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });

exports.stop = async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await sequelize.close();
  fs.rmSync(process.env.PIVOT, { recursive: true, force: true });
};

exports.request = async (method, url, { token, body, form } = {}) => {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body) headers['content-type'] = 'application/json';

  const response = await fetch(`http://127.0.0.1:${server.address().port}${url}`, {
    method,
    headers,
    body: form ?? (body ? JSON.stringify(body) : undefined),
  });
  const text = await response.text();
  let data = text;
  try {
    data = JSON.parse(text);
  } catch {
    // Not JSON: keep the text
  }
  return { status: response.status, headers: response.headers, data };
};

exports.login = (email, password = PASSWORD) =>
  exports.request('POST', '/auth/login', { body: { email, password } });

exports.uniqueEmail = () => `${randomUUID()}@example.test`;

// * Creates a user directly in the DB and returns it with an open session
exports.createSession = async (role = 'VOLUNTEER') => {
  const user = await User.create({
    name: `Test ${role}`,
    email: exports.uniqueEmail(),
    password_hash: await bcrypt.hash(PASSWORD, 4),
    role,
    country: 'ES',
    city: 'Madrid',
  });
  const { data } = await exports.login(user.email);
  return { id: user.id, email: user.email, token: data.accessToken, refreshToken: data.refreshToken };
};
