const { z } = require('zod');
const { calendarDate, uuid } = require('./common');
const { COORDINATOR, VOLUNTEER, LEGAL } = require('../constants/roles');
const { STATUSES: PROJECT_STATUSES } = require('../constants/projects');

const page = {
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(20),
};
// * An empty text is the same as no text
const text = z.string().trim().max(100).transform((value) => value || undefined).optional();
const amount = z.coerce.number().min(0).optional();
const moment = z.iso.datetime({ offset: true }).transform((value) => new Date(value)).optional();

exports.pageSchema = z.object(page);

exports.usersSchema = z.object({
  ...page,
  search: text,
  name: text,
  status: z.enum(['active', 'inactive']).optional(),
  role: z.enum([COORDINATOR, VOLUNTEER, LEGAL]).optional(),
  // * Ranges leave out the lower end and include the upper one
  hours_over: amount,
  hours_up_to: amount,
  events_over: amount,
  events_up_to: amount,
  joined_from: moment,
  joined_before: moment,
});

exports.activitiesSchema = z.object({
  ...page,
  search: text,
  upcoming_from: calendarDate.optional(),
  unassigned_to: uuid.optional(),
});

exports.projectsSchema = z.object({
  ...page,
  search: text,
  status: z.enum(PROJECT_STATUSES).optional(),
});

// * People or activities of a project
exports.projectItemsSchema = z.object({ ...page, search: text });

exports.worklogSchema = z.object({
  ...page,
  search: text,
  status: z.enum(['pending', 'approved', 'rejected']).optional(),
  sort: z.enum(['created', 'week']).default('created'),
});

exports.weekSchema = z.object({ date: calendarDate });

const documentFilters = { search: text, category_id: uuid.optional() };

exports.documentsSchema = z.object({
  ...page,
  ...documentFilters,
  resource_type_id: uuid.optional(),
  restricted: z.enum(['true', 'false']).transform((value) => value === 'true').optional(),
});

exports.documentsSummarySchema = z.object(documentFilters);
