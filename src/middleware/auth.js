const { verifyAccessToken } = require('../utils/jwt');
const { User } = require('../models');

/**
 * JWT-based authentication and authorization middleware.
 *
 * * requireAuth      – Validate the Bearer token and attach the user to req.user
 * * optionalAuth     – Same as requireAuth, but lets anonymous requests through
 * * authorizeRoles   – Allows you to restrict routes to specific roles (e.g., ‘COORDINATOR’, ‘VOLUNTEER’)
 * *                    Use after requireAuth to ensure that req.user exists
 */

async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const [, token] = authHeader.split(' '); // "Bearer <token>"
  if (!token) return res.status(401).json({ error: 'Unauthorized' });

  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }

  // * Role and status come from the DB: a deactivated user loses access at once
  const user = await User.findByPk(payload.sub, {
    attributes: ['id', 'role', 'email', 'name', 'is_active'],
  });
  if (!user || !user.is_active) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }

  req.user = { sub: user.id, role: user.role, email: user.email, name: user.name };
  return next();
}

function optionalAuth(req, res, next) {
  if (!req.headers.authorization) return next();
  return requireAuth(req, res, next);
}

function authorizeRoles(...allowed) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
    if (!allowed.includes(req.user.role)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    return next();
  };
}

module.exports = { requireAuth, optionalAuth, authorizeRoles };
