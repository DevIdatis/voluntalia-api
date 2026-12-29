const {
  DatabaseError,
  ForeignKeyConstraintError,
  UniqueConstraintError,
  ValidationError,
} = require('sequelize');
const { MulterError } = require('multer');

// * PostgreSQL codes caused by the data the client sent
const INVALID_VALUE_CODES = new Set([
  '22001', // string too long
  '22003', // number out of range
  '22007', // invalid date format
  '22008', // date out of range
  '22P02', // invalid uuid, enum, number...
]);

module.exports = (err, _req, res, next) => {
  // The response already started (e.g. an interrupted download): let Express close it
  if (res.headersSent) return next(err);

  // Sequelize errors
  if (err instanceof UniqueConstraintError) {
    // Duplicated
    return res.status(409).json({ error: 'Duplicated entry' });
  }

  if (err instanceof ForeignKeyConstraintError) {
    return res.status(400).json({ error: 'A related record does not exist' });
  }

  if (err instanceof DatabaseError && INVALID_VALUE_CODES.has(err.original?.code)) {
    return res.status(400).json({ error: 'Invalid value' });
  }

  // Multer errors (e.g. file too large)
  if (err instanceof MulterError) {
    return res.status(400).json({ error: err.message });
  }

  if (err instanceof ValidationError) {
    // Collect messages from each field
    return res.status(400).json({ error: err.errors.map((e) => e.message) });
  }

  // Semantic errors
  if (err.status && err.status < 500) {
    return res.status(err.status).json({ error: err.message, ...(err.code && { code: err.code }) });
  }

  // Fallback
  console.error(`[Error ${err.status || 500}]`, err.message, err.stack);
  return res.status(500).json({ error: 'Internal error' });
};
