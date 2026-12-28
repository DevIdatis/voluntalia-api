const express = require('express');
const { requireAuth, optionalAuth } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { loginLimiter, forgotPasswordLimiter } = require('../middleware/rateLimit');
const { registerSchema, loginSchema, forgotPasswordSchema, refreshTokenSchema } = require('../validators/authValidators');
const {
  register,
  login,
  refresh,
  logout,
  me,
  forgotPassword,
  resetPassword,
} = require('../controllers/authController');

const router = express.Router();

// Public routes (no authentication required)
router.post('/register', optionalAuth, validate(registerSchema), register); // * Registration of new users
router.post('/login', loginLimiter, validate(loginSchema), login); // * Inicio de sesión con credenciales
router.post('/refresh', validate(refreshTokenSchema), refresh); // ? Renueva el token de acceso usando el refresh token
// Reset password: request the link and use it
router.post('/forgot-password', forgotPasswordLimiter, validate(forgotPasswordSchema), forgotPassword);
router.post('/reset-password', resetPassword);
// Protected routes (authentication         required)
router.post('/logout', validate(refreshTokenSchema), logout); // * Log out and invalidate tokens
router.get('/me', requireAuth, me); // ? Obtains information about the authenticated user

module.exports = router;
