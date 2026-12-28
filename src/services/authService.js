const {
  User,
  RefreshToken,
  Activity,
  Skill,
  PasswordResetToken,
  sequelize,
} = require('../models');
const crypto = require('crypto');
const bcrypt = require('bcrypt');
const { Op } = require('sequelize');
const { VOLUNTEER } = require('../constants/roles');
const {
  ConflictError,
  CredentialError,
  ResetTokenError,
} = require('../errors/errorTypes');
const {
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} = require('../utils/jwt');
const { ensureSkillsExist } = require('./userService');

const SALT_ROUNDS = 10;
const RESET_TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

// * Only the hash is stored: a leaked table cannot be used to reset passwords
const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

// * Register a new user with hashed password
exports.register = async ({
  name,
  email,
  password,
  role = VOLUNTEER,
  country,
  city,
  skills,
  phone,
}) => {
  // ! Check for duplicate email
  const existing = await User.findOne({ where: { email } });
  if (existing) throw new ConflictError('Email already registered');

  if (skills?.length) await ensureSkillsExist(skills);

  // * Hash password before storage
  const password_hash = await bcrypt.hash(password, SALT_ROUNDS);

  // * User creation and initial skill assignment must succeed or fail together
  const user = await sequelize.transaction(async (t) => {
    const createdUser = await User.create(
      { name, email, password_hash, role, country, city, phone },
      { transaction: t }
    );

    if (skills && skills.length) {
      await createdUser.addSkills(skills, { transaction: t });
    }

    return createdUser;
  });

  // ? Return only safe fields
  const { id, created_at } = user;
  return { id, name, email, role, created_at };
};

// * Validate email/password and return user
exports.checkCredentials = async (email, password) => {
  // ? Fetch active user only
  const user = await User.findOne({ where: { email, is_active: true } });
  if (!user) throw new CredentialError('Invalid credentials');

  // ! Compare provided password with stored hash
  const ok = await bcrypt.compare(password, user.password_hash);
  if (!ok) throw new CredentialError('Invalid credentials');
  return user;
};

// * Issue new access & refresh tokens for user
exports.createToken = async (user) => {
  const accessToken = signAccessToken({
    sub: user.id,
    role: user.role,
    email: user.email,
    name: user.name,
  });
  const refreshToken = signRefreshToken({ sub: user.id });

  // ! Persist refresh token in DB
  await RefreshToken.create({
    token: refreshToken,
    user_id: user.id,
  });

  return { accessToken, refreshToken };
};

// * Exchange refresh token for new access token
exports.refresh = async (refreshToken) => {
  // ! Verify token exists and is not revoked
  const token = await RefreshToken.findOne({
    where: { token: refreshToken },
  });
  if (!token || token.revoked)
    throw new CredentialError('Invalid or revoked refresh token');

  // ? Decode and validate refresh token payload
  let payload;
  try {
    payload = verifyRefreshToken(refreshToken);
  } catch {
    throw new CredentialError('Invalid or revoked refresh token');
  }
  const user = await User.findOne({
    where: { id: payload.sub, is_active: true },
  });
  if (!user) throw new CredentialError('Invalid or revoked refresh token');

  // * Return fresh access token
  return signAccessToken({
    sub: user.id,
    role: user.role,
    email: user.email,
    name: user.name,
  });
};

// * Revoke refresh token on logout
exports.logout = async (refreshToken) => {
  await RefreshToken.update(
    { revoked: true },
    { where: { token: refreshToken } }
  );
};

// * Fetch current user profile with volunteer activities
exports.getCurrentUser = async (id) => {
  return await User.findOne({
    where: { id },
    attributes: { exclude: ['password_hash'] },
    include: [
      {
        model: Activity,
        as: 'volunteerActivities',
        attributes: ['id', 'title', 'description', 'date'],
        through: { attributes: [] }, // * Exclude junction table fields
      },
      {
        model: Skill,
        as: 'skills',
        attributes: ['id', 'name'],
        through: { attributes: [] },
      },
    ],
  });
};

// * Create a password reset token and return it in clear, to be sent by email
exports.createPasswordResetToken = async (userId) => {
  const token = crypto.randomBytes(32).toString('hex');

  await PasswordResetToken.create({
    user_id: userId,
    token: hashToken(token),
    expires_at: new Date(Date.now() + RESET_TOKEN_TTL_MS),
  });

  return token;
};

// * Find the active user that asks for a password reset
exports.findActiveUserByEmail = async (email) =>
  User.findOne({ where: { email, is_active: true }, attributes: ['id', 'name', 'email'] });

// * Reset password using token
exports.resetPasswordWithToken = async (token, newPassword) => {
  const resetToken = await PasswordResetToken.findOne({
    where: { token: hashToken(token) },
  });

  if (!resetToken || new Date() > resetToken.expires_at) {
    throw new ResetTokenError('INVALID_TOKEN');
  }
  if (resetToken.used) throw new ResetTokenError('TOKEN_ALREADY_USED');

  const password_hash = await bcrypt.hash(newPassword, SALT_ROUNDS);

  // * These writes must succeed or fail together: a crash between them could
  // otherwise leave the password unchanged but the token already marked used.
  await sequelize.transaction(async (transaction) => {
    // ! Conditional update: two simultaneous requests cannot use the same token
    const [claimed] = await PasswordResetToken.update(
      { used: true },
      { where: { id: resetToken.id, used: false }, transaction }
    );
    if (!claimed) throw new ResetTokenError('TOKEN_ALREADY_USED');

    await User.update(
      { password_hash },
      { where: { id: resetToken.user_id }, transaction }
    );

    // Invalidate all other reset tokens for this user
    await PasswordResetToken.update(
      { used: true },
      {
        where: { user_id: resetToken.user_id, id: { [Op.ne]: resetToken.id } },
        transaction,
      }
    );

    // ! Close every open session: whoever knew the old password must log in again
    await RefreshToken.update(
      { revoked: true },
      { where: { user_id: resetToken.user_id }, transaction }
    );
  });
};
