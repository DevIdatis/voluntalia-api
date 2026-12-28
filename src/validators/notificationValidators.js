const { z } = require('zod');
const { uuid } = require('./common');

exports.sendNotificationSchema = z.object({
  message: z.string().trim().min(1, 'message is required').max(2000),
  receiver_id: uuid.nullish(), // * Without receiver it is sent to every active volunteer
});
