const express = require('express');
const { requireAuth, requireAuthAnyPassword, authorizeRoles } = require('../middleware/auth');
const roles = require('../constants/roles');
const validate = require('../middleware/validate');
const {
  loginLimiter,
  loginIpLimiter,
  forgotPasswordLimiter,
  forgotPasswordIpLimiter,
  changePasswordLimiter,
} = require('../middleware/rateLimit');
const {
  registerSchema,
  loginSchema,
  forgotPasswordSchema,
  changePasswordSchema,
  refreshTokenSchema,
} = require('../validators/authValidators');
const {
  register,
  login,
  refresh,
  logout,
  me,
  changePassword,
  forgotPassword,
  resetPassword,
} = require('../controllers/authController');

const router = express.Router();

// Public routes (no authentication required)
router.post('/login', loginIpLimiter, loginLimiter, validate(loginSchema), login); // * Inicio de sesión con credenciales
router.post('/refresh', validate(refreshTokenSchema), refresh); // ? Renueva los tokens; cada refresh token sirve una vez
// Reset password: request the link and use it
router.post('/forgot-password', forgotPasswordIpLimiter, forgotPasswordLimiter, validate(forgotPasswordSchema), forgotPassword);
router.post('/reset-password', resetPassword);
// Protected routes (authentication         required)
router.post('/logout', validate(refreshTokenSchema), logout); // * Log out and invalidate tokens
router.post('/register', requireAuth, authorizeRoles(roles.COORDINATOR), validate(registerSchema), register); // * Registration of new users
router.put('/password', requireAuthAnyPassword, changePasswordLimiter, validate(changePasswordSchema), changePassword); // * Change your own password
router.get('/me', requireAuthAnyPassword, me); // ? Obtains information about the authenticated user

module.exports = router;
