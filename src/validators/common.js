const { z } = require('zod');
const { UUID_PATTERN } = require('../middleware/uuidParam');

exports.uuid = z.string().regex(UUID_PATTERN, 'must be a valid UUID');

exports.email = z.string().trim().toLowerCase().email('must be a valid email').max(254);

// * Calendar date. Accepts YYYY-MM-DD or a full ISO timestamp, returns YYYY-MM-DD.
exports.calendarDate = z
  .string()
  .trim()
  .transform((value) => value.slice(0, 10))
  .pipe(z.iso.date('must be a valid date (YYYY-MM-DD)'));

// * Same rules the frontend shows on the reset password page
exports.password = z
  .string()
  .min(8, 'password must be at least 8 characters')
  .max(128, 'password must be at most 128 characters')
  .regex(/[a-z]/, 'password must contain a lowercase letter')
  .regex(/[A-Z]/, 'password must contain an uppercase letter')
  .regex(/\d/, 'password must contain a number')
  .regex(/[^A-Za-z0-9\s]/, 'password must contain a special character');
