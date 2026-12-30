const express = require('express');
const { requireAuth, authorizeRoles } = require('../middleware/auth');
const {
  create,
  getAllActivities,
  getSummary,
  update,
  deleteActivity,
  assignActivity,
  getVolunteersByActivity,
  unassignActivity,
} = require('../controllers/activityController');
const roles = require('../constants/roles');
const validate = require('../middleware/validate');
const validateQuery = require('../middleware/validateQuery');
const { activitiesSchema } = require('../validators/listValidators');
const uuidParam = require('../middleware/uuidParam');
const {
  createActivitySchema,
  updateActivitySchema,
  volunteerSchema,
} = require('../validators/activityValidators');

const router = express.Router();
router.param('id', uuidParam);

// ! Coordinator-only: create a new activity
router.post('/create', requireAuth, authorizeRoles(roles.COORDINATOR), validate(createActivitySchema), create);

// * Fetch the activities, by pages and with filters, and their figures (any authenticated user)
router.get('/', requireAuth, validateQuery(activitiesSchema), getAllActivities);
router.get('/summary', requireAuth, getSummary);

// ! Coordinator-only: update an existing activity
router.put('/:id', requireAuth, authorizeRoles(roles.COORDINATOR), validate(updateActivitySchema), update);

// ! Coordinator-only: delete an activity
router.delete(
  '/:id',
  requireAuth,
  authorizeRoles(roles.COORDINATOR),
  deleteActivity
);

// ! Coordinator-only: assign a volunteer to an activity
router.post(
  '/:id/assign',
  requireAuth,
  authorizeRoles(roles.COORDINATOR),
  validate(volunteerSchema),
  assignActivity
);

// ! Coordinator-only: remove a volunteer from an activity
router.post(
  '/:id/unassign',
  requireAuth,
  authorizeRoles(roles.COORDINATOR),
  validate(volunteerSchema),
  unassignActivity
);

// ! Coordinator-only: list all volunteers for a specific activity
router.get('/:id/volunteers', requireAuth, authorizeRoles(roles.COORDINATOR), getVolunteersByActivity);

module.exports = router;
