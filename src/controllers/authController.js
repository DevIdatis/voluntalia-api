const authService = require('../services/authService');
const sessionService = require('../services/sessionService');
const emailService = require('../services/emailService');
const roles = require('../constants/roles');
const { password: passwordSchema } = require('../validators/common');
const { ResetTokenError } = require('../errors/errorTypes');

// * Emails are sent after responding: a slow or failing provider must not
// affect the request, nor reveal by its timing whether an account exists.
const sendInBackground = (label, userId, send) => {
  setImmediate(async () => {
    try {
      await send();
    } catch (err) {
      console.error(`Failed to send ${label} email:`, { userId, error: err.message });
    }
  });
};

// * Register a new user
exports.register = async (req, res, next) => {
  try {
    const {
      name,
      email,
      password,
      role = roles.VOLUNTEER,
      country,
      city,
      skills,
      phone,
    } = req.body;

    // * Create user via service layer
    const user = await authService.register({
      name,
      email,
      password,
      role,
      country,
      city,
      skills,
      phone,
      must_change_password: true, // * Whoever creates the account knows it
    });

    if (emailService.isConfigured()) {
      sendInBackground('welcome', user.id, async () => {
        const resetToken = await authService.createPasswordResetToken(user.id);
        await emailService.sendWelcomeEmail(user.email, user.name, resetToken);
      });
    }

    return res.status(201).json({ user });
  } catch (err) {
    next(err);
  }
};

// * Authenticate user and issue tokens
exports.login = async (req, res, next) => {
  try {
    const { email, password } = req.body;

    // ! Verify credentials
    const user = await authService.checkCredentials(email, password);

    // * Generate new access and refresh tokens
    const { accessToken, refreshToken } = await sessionService.open(user);

    return res.status(200).json({
      accessToken,
      refreshToken,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        must_change_password: user.must_change_password,
      },
    });
  } catch (err) {
    next(err);
  }
};

// * Exchange refresh token for a new pair of tokens
exports.refresh = async (req, res, next) => {
  try {
    const { refresh_token: refreshToken } = req.body;

    return res.status(200).json(await sessionService.renew(refreshToken));
  } catch (err) {
    next(err);
  }
};

// * Invalidate refresh token on logout
exports.logout = async (req, res, next) => {
  try {
    const { refresh_token: refreshToken } = req.body;

    await sessionService.close(refreshToken);
    return res.json({ ok: true });
  } catch (err) {
    next(err);
  }
};

// * Return current authenticated user info
exports.me = async (req, res, next) => {
  try {
    const { sub } = req.user;

    // ? Fetch user details by JWT subject
    const user = await authService.getCurrentUser(sub);
    return res.status(200).json({ user });
  } catch (err) {
    next(err);
  }
};

// * Change the password of the authenticated user
exports.changePassword = async (req, res, next) => {
  try {
    const { current_password: currentPassword, new_password: newPassword } = req.body;

    return res.status(200).json(await authService.changePassword(req.user.sub, currentPassword, newPassword));
  } catch (err) {
    next(err);
  }
};

// * Request a password reset link by email
exports.forgotPassword = async (req, res, next) => {
  try {
    if (!emailService.isConfigured()) {
      return res.status(503).json({
        error: 'Password reset by email is not available. Please contact your coordinator.',
        code: 'EMAIL_NOT_CONFIGURED',
      });
    }

    const { email } = req.body;
    const user = await authService.findActiveUserByEmail(email);
    if (user) {
      sendInBackground('password reset', user.id, async () => {
        const resetToken = await authService.createPasswordResetToken(user.id);
        await emailService.sendPasswordResetEmail(user.email, user.name, resetToken);
      });
    }

    // ! Same answer whether or not the account exists
    return res.status(200).json({ ok: true });
  } catch (err) {
    next(err);
  }
};

// * Reset password using token
exports.resetPassword = async (req, res, next) => {
  try {
    const { token, new_password: newPassword } = req.body ?? {};

    if (!token || typeof token !== 'string') {
      return res.status(400).json({
        error: 'Reset token is required',
        code: 'MISSING_TOKEN',
      });
    }

    const parsed = passwordSchema.safeParse(newPassword);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues.map((issue) => issue.message),
        code: 'INVALID_PASSWORD',
      });
    }

    await authService.resetPasswordWithToken(token, newPassword);

    return res.json({
      message: 'Password reset successfully',
      success: true,
    });
  } catch (err) {
    if (err instanceof ResetTokenError) {
      return res.status(err.status).json({
        error: err.message,
        code: err.code,
        action: 'REQUEST_NEW_RESET',
      });
    }
    next(err);
  }
};
