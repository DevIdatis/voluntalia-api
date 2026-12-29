const { verifyAccessToken } = require('../utils/jwt');
const { User } = require('../models');

/**
 * JWT-based authentication and authorization middleware.
 *
 * * requireAuth      – Validate the Bearer token and attach the user to req.user
 * * requireAuthAnyPassword – Same as requireAuth, but also lets in users who still have to
 * *                    replace their initial password. Only for the routes they need to do it
 * * authorizeRoles   – Allows you to restrict routes to specific roles (e.g., ‘COORDINATOR’, ‘VOLUNTEER’)
 * *                    Use after requireAuth to ensure that req.user exists
 */

const authenticate = ({ allowInitialPassword = false } = {}) => async (req, res, next) => {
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
    attributes: ['id', 'role', 'email', 'name', 'is_active', 'must_change_password'],
  });
  if (!user || !user.is_active) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }

  // ! Enforced here and not only in the interface
  if (user.must_change_password && !allowInitialPassword) {
    return res.status(403).json({
      error: 'You must change your initial password first',
      code: 'PASSWORD_CHANGE_REQUIRED',
    });
  }

  req.user = { sub: user.id, role: user.role, email: user.email, name: user.name };
  return next();
};

const requireAuth = authenticate();
const requireAuthAnyPassword = authenticate({ allowInitialPassword: true });

function authorizeRoles(...allowed) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
    if (!allowed.includes(req.user.role)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    return next();
  };
}

module.exports = { requireAuth, requireAuthAnyPassword, authorizeRoles };
