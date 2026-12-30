const express = require('express');
const { requireAuth, authorizeRoles } = require('../middleware/auth');
const validate = require('../middleware/validate');
const validateQuery = require('../middleware/validateQuery');
const { pageSchema, weekSchema, worklogSchema } = require('../validators/listValidators');
const { createWorklogSchema, updateWorklogSchema, updateStatusSchema } = require('../validators/worklogValidators');
const { create, me, mySummary, myWeek, getPending, getWorkByUser, getSummaryByUser, deleteWorklog, update, updateStatus } = require('../controllers/worklogController');
const roles = require('../constants/roles');
const uuidParam = require('../middleware/uuidParam');

const router = express.Router();
router.param('id', uuidParam);

// * Log new work entry (own record)
router.post('/create', requireAuth, validate(createWorklogSchema), create);

// * Fetch current user's own worklogs
router.get('/me', requireAuth, validateQuery(worklogSchema), me);
router.get('/me/summary', requireAuth, mySummary);
router.get('/me/week', requireAuth, validateQuery(weekSchema), myWeek);

// ! Coordinator-only: entries of every user waiting for review
router.get('/pending', requireAuth, authorizeRoles(roles.COORDINATOR), validateQuery(pageSchema), getPending);

// ! Coordinator-only: view any user's worklogs
router.get('/user/:id', requireAuth, authorizeRoles(roles.COORDINATOR), validateQuery(worklogSchema), getWorkByUser);
router.get('/user/:id/summary', requireAuth, authorizeRoles(roles.COORDINATOR), getSummaryByUser);

// ? Delete own worklog entry
router.delete('/:id', requireAuth, deleteWorklog);

// ? Update own worklog entry
router.put('/:id', requireAuth, validate(updateWorklogSchema), update);

// ! Coordinator-only: approve or reject a worklog entry
router.patch('/:id/status', requireAuth, authorizeRoles(roles.COORDINATOR), validate(updateStatusSchema), updateStatus);

module.exports = router;