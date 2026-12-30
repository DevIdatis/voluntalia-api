const { randomUUID } = require('crypto');

const API_URL = 'https://api.resend.com/emails';
const TIMEOUT_MS = 10 * 1000;
const RETRY_DELAYS_MS = [1000, 5000];
const MAX_RETRY_AFTER_MS = 30 * 1000;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// * Temporary problems. An exhausted quota is also a 429, but waiting does not help
const isTemporary = (status, name) =>
  status >= 500 ||
  (status === 429 && !/quota/.test(name)) ||
  ['concurrent_idempotent_requests', 'resource_locked'].includes(name);

// ! Provider messages may quote addresses: they must not reach the logs
const hideEmails = (text) => String(text ?? '').replace(/[^\s@<>()"']+@[^\s@<>()"']+/g, '***').slice(0, 300);

const attempt = async (message, idempotencyKey) => {
  let response;
  try {
    response = await fetch(API_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
        'User-Agent': 'voluntalia-api/1.0', // Required by Resend
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify(message),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    return { temporary: true, reason: `no response (${err.name})` };
  }

  const body = await response.json().catch(() => ({}));
  if (response.ok) return { id: body.id };

  const name = String(body.name ?? 'unknown_error');
  return {
    temporary: isTemporary(response.status, name),
    reason: `${response.status} ${name}: ${hideEmails(body.message)}`,
    retryAfter: Number(response.headers.get('retry-after')) * 1000 || 0,
  };
};

/**
 * Sends one email and returns its id. Temporary problems are retried with the
 * same idempotency key, so the recipient never gets it twice.
 */
exports.send = async (message, { delays = RETRY_DELAYS_MS } = {}) => {
  const idempotencyKey = randomUUID();

  for (let i = 0; ; i += 1) {
    const result = await attempt(message, idempotencyKey);
    if (!result.reason) return result.id;
    if (!result.temporary || i === delays.length) throw new Error(`Resend: ${result.reason}`);
    await wait(Math.max(delays[i], Math.min(result.retryAfter ?? 0, MAX_RETRY_AFTER_MS)));
  }
};
