const { z } = require('zod');
const { uuid, calendarDate } = require('./common');

const title = z.string().trim().min(1, 'title is required');
const description = z.string().trim().nullable().optional();

exports.createActivitySchema = z.object({ title, description, date: calendarDate });

exports.updateActivitySchema = z.object({
  title: title.optional(),
  description,
  date: calendarDate.optional(),
});

// * Shared by activities and skills
exports.volunteerSchema = z.object({ volunteer_id: uuid });
