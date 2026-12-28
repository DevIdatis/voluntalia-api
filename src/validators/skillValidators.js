const { z } = require('zod');

exports.skillSchema = z.object({
  name: z.string().trim().min(1, 'name is required').max(255),
});
