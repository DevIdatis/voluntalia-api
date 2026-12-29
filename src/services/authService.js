const {
  User,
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
  BadRequestError,
  ConflictError,
  CredentialError,
  InvalidCurrentPasswordError,
  ResetTokenError,
} = require('../errors/errorTypes');
const hashToken = require('../utils/hashToken');
const sessionService = require('./sessionService');
const { ensureSkillsExist } = require('./userService');

const SALT_ROUNDS = 10;
const RESET_TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

// * Compared when the account does not exist, so that both cases take the same time
const UNKNOWN_USER_HASH = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), SALT_ROUNDS);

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
  must_change_password = false,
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
      { name, email, password_hash, role, country, city, phone, must_change_password },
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

  // ! Compare provided password with stored hash
  const ok = await bcrypt.compare(password, user?.password_hash ?? UNKNOWN_USER_HASH);
  if (!user || !ok) throw new CredentialError('Invalid credentials');
  return user;
};

// * Replace the password of a logged-in user. Closes their other sessions and
// returns the tokens of a new one.
exports.changePassword = async (userId, currentPassword, newPassword) => {
  const user = await User.findByPk(userId);
  if (!(await bcrypt.compare(currentPassword, user.password_hash))) throw new InvalidCurrentPasswordError();
  if (currentPassword === newPassword) {
    throw new BadRequestError('The new password must be different from the current one');
  }

  const password_hash = await bcrypt.hash(newPassword, SALT_ROUNDS);

  return sequelize.transaction(async (transaction) => {
    await user.update({ password_hash, must_change_password: false }, { transaction });
    // ! Reset links already sent must not undo the change
    await PasswordResetToken.update({ used: true }, { where: { user_id: userId }, transaction });
    await sessionService.closeAll(userId, transaction);
    return sessionService.open(user, transaction);
  });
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
      { password_hash, must_change_password: false },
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
    await sessionService.closeAll(resetToken.user_id, transaction);
  });
};
