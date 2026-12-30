const { z } = require('zod');
const { uuid, calendarDate } = require('./common');
const { STATUSES } = require('../constants/projects');

const name = z.string().trim().min(1, 'name is required').max(255);
const optional = {
  description: z.string().trim().nullable().optional(),
  status: z.enum(STATUSES).optional(),
  start_date: calendarDate.nullable().optional(),
  end_date: calendarDate.nullable().optional(),
  manager_id: uuid.nullable().optional(),
};

exports.createProjectSchema = z.object({ name, ...optional });
exports.updateProjectSchema = z.object({ name: name.optional(), ...optional });
exports.projectActivitySchema = z.object({ activity_id: uuid });
