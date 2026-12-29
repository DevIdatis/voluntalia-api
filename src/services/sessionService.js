const crypto = require('crypto');
const { Op } = require('sequelize');
const { RefreshToken, User, sequelize } = require('../models');
const { CredentialError } = require('../errors/errorTypes');
const { signAccessToken, signRefreshToken, verifyRefreshToken } = require('../utils/jwt');
const hashToken = require('../utils/hashToken');

// * Two tabs may renew at once, or the answer may get lost: a token that has
// just been replaced is still accepted for a moment.
const REUSE_GRACE_MS = 30 * 1000;

// * Issues an access token and stores the hash of a new refresh token.
// `expiresAt` keeps the original end of the session when renewing.
const issueTokens = async (user, { familyId = crypto.randomUUID(), expiresAt, transaction } = {}) => {
  const accessToken = signAccessToken({
    sub: user.id,
    role: user.role,
    email: user.email,
    name: user.name,
  });
  const refreshToken = signRefreshToken({ sub: user.id }, expiresAt);

  await RefreshToken.create(
    {
      token: hashToken(refreshToken),
      user_id: user.id,
      family_id: familyId,
      expires_at: new Date(verifyRefreshToken(refreshToken).exp * 1000),
    },
    { transaction }
  );

  return { accessToken, refreshToken };
};

// ! Clearing rotated_at also closes the grace period
const revoke = (where, transaction) =>
  RefreshToken.update({ revoked: true, rotated_at: null }, { where, transaction });

// * Open a session, taking the chance to forget the expired ones
exports.open = async (user, transaction) => {
  await RefreshToken.destroy({ where: { expires_at: { [Op.lt]: new Date() } }, transaction });
  return issueTokens(user, { transaction });
};

// * Exchange a refresh token for a new pair. Each token works once.
exports.renew = async (refreshToken) => {
  let payload;
  try {
    payload = verifyRefreshToken(refreshToken);
  } catch {
    throw new CredentialError('Invalid or revoked refresh token');
  }

  const tokens = await sequelize.transaction(async (transaction) => {
    // ! Locking the user makes renewals wait for a password change or a
    // deactivation in progress, so no token survives them.
    const user = await User.findOne({ where: { id: payload.sub, is_active: true }, transaction, lock: true });
    if (!user) return null;

    const stored = await RefreshToken.findByPk(hashToken(refreshToken), { transaction });
    if (!stored) return null;

    if (stored.revoked) {
      const inGrace = stored.rotated_at && Date.now() - stored.rotated_at.getTime() < REUSE_GRACE_MS;
      if (!inGrace) {
        // ! A replaced token used again later may have been stolen: end that session
        if (stored.rotated_at) await revoke({ family_id: stored.family_id }, transaction);
        return null;
      }
    } else {
      await stored.update({ revoked: true, rotated_at: new Date() }, { transaction });
    }

    return issueTokens(user, { familyId: stored.family_id, expiresAt: payload.exp, transaction });
  });

  if (!tokens) throw new CredentialError('Invalid or revoked refresh token');
  return tokens;
};

// * Close the session a refresh token belongs to
exports.close = async (refreshToken) => {
  const stored = await RefreshToken.findByPk(hashToken(refreshToken));
  if (stored) await revoke({ family_id: stored.family_id });
};

// ! Close every session of a user. Update the user first, in the same transaction.
exports.closeAll = (userId, transaction) => revoke({ user_id: userId }, transaction);
