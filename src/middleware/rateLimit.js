const { rateLimit, ipKeyGenerator } = require('express-rate-limit');

const WINDOW_MS = 15 * 60 * 1000;

// * Strict limits are keyed by IP + email, so that a mistake in one account does
// not affect the rest of the people behind the same IP.
const keyGenerator = (req) =>
  `${ipKeyGenerator(req.ip)}|${String(req.body?.email ?? '').trim().toLowerCase()}`;

const createLimiter = (options) =>
  rateLimit({
    windowMs: WINDOW_MS,
    keyGenerator,
    standardHeaders: true,
    legacyHeaders: false,
    validate: { xForwardedForHeader: false },
    message: { error: 'Too many attempts. Please try again in 15 minutes.' },
    ...options,
  });

// * Only failed logins count
exports.loginLimiter = createLimiter({ limit: 10, skipSuccessfulRequests: true });
exports.forgotPasswordLimiter = createLimiter({ limit: 5 });

// * Looser limits by IP alone, against attempts spread over many accounts.
// ! Behind a proxy they need TRUST_PROXY: without it every client shares the
// proxy's IP. The library warns in the log when it detects that case.
const createIpLimiter = (options) =>
  createLimiter({
    keyGenerator: (req) => ipKeyGenerator(req.ip),
    validate: { xForwardedForHeader: true },
    ...options,
  });

exports.loginIpLimiter = createIpLimiter({ limit: 50, skipSuccessfulRequests: true });
exports.forgotPasswordIpLimiter = createIpLimiter({ limit: 20 });

// * By user: someone at an open session cannot guess its password
exports.changePasswordLimiter = createLimiter({
  limit: 10,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => req.user.sub,
});
