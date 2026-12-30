const { z } = require('zod');

// * All fields optional: PUT accepts a partial update. "auto" follows the browser.
exports.updatePreferencesSchema = z.object({
  email_notifications: z.boolean().optional(),
  language: z.enum(['auto', 'en', 'es']).optional(),
  date_format: z.enum(['auto', 'DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD']).optional(),
});
