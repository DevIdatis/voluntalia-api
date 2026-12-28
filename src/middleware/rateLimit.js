const { rateLimit, ipKeyGenerator } = require('express-rate-limit');

const WINDOW_MS = 15 * 60 * 1000;

// * Keyed by IP + email: behind a proxy every client may share one IP, and
// limiting by IP alone would lock everybody out.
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
