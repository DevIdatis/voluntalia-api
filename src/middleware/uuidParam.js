const UUID_PATTERN = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// * For router.param(): rejects malformed ids before they reach PostgreSQL
module.exports = (_req, res, next, value, name) => {
  if (!UUID_PATTERN.test(value)) {
    return res.status(400).json({ error: `${name} must be a valid UUID` });
  }
  return next();
};

module.exports.UUID_PATTERN = UUID_PATTERN;
