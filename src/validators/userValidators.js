const { z } = require('zod');
const { uuid } = require('./common');

// * All fields optional: PUT accepts a partial update.
exports.updateUserSchema = z.object({
  name: z.string().trim().min(1, 'name is required').optional(),
  phone: z.string().trim().max(255).optional(),
  country: z.string().trim().min(1, 'country is required').max(255).optional(),
  city: z.string().trim().min(1, 'city is required').max(255).optional(),
  skills: z.array(uuid).optional(), // * Replaces the whole list
});
