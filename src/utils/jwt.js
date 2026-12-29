const crypto = require('crypto');
const jwt = require('jsonwebtoken');

// Config to sign access token
function signAccessToken(payload) {
  return jwt.sign(payload, process.env.ACCESS_TOKEN_SECRET, {
    expiresIn: process.env.ACCESS_TOKEN_TTL || '1h'
  });
}

// Config to sign refresh access token. `exp` (in seconds) sets a fixed expiration
function signRefreshToken(payload, exp) {
  return jwt.sign(exp ? { ...payload, exp } : payload, process.env.REFRESH_TOKEN_SECRET, {
    ...(!exp && { expiresIn: process.env.REFRESH_TOKEN_TTL || '30d' }),
    jwtid: crypto.randomUUID(), // * Keeps tokens issued in the same second distinct
  });
}

// Verify access token
function verifyAccessToken(token) {
  return jwt.verify(token, process.env.ACCESS_TOKEN_SECRET);
}

// Verify refresh access token
function verifyRefreshToken(token) {
  return jwt.verify(token, process.env.REFRESH_TOKEN_SECRET);
}

module.exports = {
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyRefreshToken
};
