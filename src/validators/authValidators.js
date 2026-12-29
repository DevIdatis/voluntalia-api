const { z } = require('zod');
const roles = require('../constants/roles');
const { uuid, password } = require('./common');

const email = z.string().trim().toLowerCase().email('must be a valid email').max(254);

const ALLOWED_REGISTER_ROLES = [roles.COORDINATOR, roles.VOLUNTEER, roles.LEGAL];

exports.registerSchema = z.object({
  name: z.string().trim().min(1, 'name is required'),
  email,
  password,
  role: z.enum(ALLOWED_REGISTER_ROLES).optional(),
  country: z.string().trim().min(1, 'country is required').max(255),
  city: z.string().trim().min(1, 'city is required').max(255),
  phone: z.string().trim().max(255).optional(),
  skills: z.array(uuid).optional(),
});

exports.loginSchema = z.object({
  email,
  password: z.string().min(1, 'password is required'),
});

exports.forgotPasswordSchema = z.object({ email });

exports.changePasswordSchema = z.object({
  current_password: z.string().min(1, 'current_password is required'),
  new_password: password,
});

exports.refreshTokenSchema = z.object({
  refresh_token: z.string().min(1, 'refresh_token is required'),
});
