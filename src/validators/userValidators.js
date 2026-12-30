const { z } = require('zod');
const roles = require('../constants/roles');
const { uuid, email } = require('./common');

// * All fields optional: PUT accepts a partial update.
const updateUserSchema = z.object({
  name: z.string().trim().min(1, 'name is required').optional(),
  phone: z.string().trim().max(255).optional(),
  country: z.string().trim().min(1, 'country is required').max(255).optional(),
  city: z.string().trim().min(1, 'city is required').max(255).optional(),
  skills: z.array(uuid).optional(), // * Replaces the whole list
});

exports.updateUserSchema = updateUserSchema;

// ! Coordinator-only: these two fields decide who gets in and what they can do
exports.updateAccountSchema = updateUserSchema.extend({
  email: email.optional(),
  role: z.enum(Object.values(roles)).optional(),
});
