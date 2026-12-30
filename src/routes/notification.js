const express = require('express');
const { requireAuth, authorizeRoles } = require('../middleware/auth');
const { send, get, read } = require('../controllers/notificationController');
const validate = require('../middleware/validate');
const validateQuery = require('../middleware/validateQuery');
const { pageSchema } = require('../validators/listValidators');
const uuidParam = require('../middleware/uuidParam');
const { sendNotificationSchema } = require('../validators/notificationValidators');
const roles = require('../constants/roles');

const router = express.Router();
router.param('id', uuidParam);

/**
 * Ability to send notifications within the application
 */
router.post('/send', requireAuth, authorizeRoles(roles.COORDINATOR), validate(sendNotificationSchema), send); // ! Coordinator-only: send notification
router.get('/', requireAuth, validateQuery(pageSchema), get); // * Get notifications
router.patch('/:id/read', requireAuth, read);   // * Check notification as read

module.exports = router;