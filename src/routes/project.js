const express = require('express');
const { requireAuth, authorizeRoles } = require('../middleware/auth');
const controller = require('../controllers/projectController');
const { COORDINATOR, VOLUNTEER } = require('../constants/roles');
const validate = require('../middleware/validate');
const validateQuery = require('../middleware/validateQuery');
const uuidParam = require('../middleware/uuidParam');
const { projectsSchema, projectItemsSchema } = require('../validators/listValidators');
const { volunteerSchema } = require('../validators/activityValidators');
const { createProjectSchema, updateProjectSchema, projectActivitySchema } = require('../validators/projectValidators');

const router = express.Router();
router.param('id', uuidParam);
router.param('volunteerId', uuidParam);
router.param('activityId', uuidParam);

// ! Volunteers only reach the projects they take part in, and only change those
// they are in charge of: projectService checks it
router.use(requireAuth, authorizeRoles(COORDINATOR, VOLUNTEER));

router.get('/', validateQuery(projectsSchema), controller.getAll);
router.get('/:id', controller.getById);

// ! Coordinator-only: create and delete projects
router.post('/create', authorizeRoles(COORDINATOR), validate(createProjectSchema), controller.create);
router.delete('/:id', authorizeRoles(COORDINATOR), controller.deleteProject);

router.put('/:id', validate(updateProjectSchema), controller.update);

// * People taking part in the project
router.get('/:id/volunteers', validateQuery(projectItemsSchema), controller.getVolunteers);
router.get('/:id/volunteers/available', validateQuery(projectItemsSchema), controller.getAvailableVolunteers);
router.post('/:id/volunteers', validate(volunteerSchema), controller.addVolunteer);
router.delete('/:id/volunteers/:volunteerId', controller.removeVolunteer);

// * Activities of the project
router.get('/:id/activities', validateQuery(projectItemsSchema), controller.getActivities);
router.get('/:id/activities/available', validateQuery(projectItemsSchema), controller.getAvailableActivities);
router.post('/:id/activities', validate(projectActivitySchema), controller.addActivity);
router.delete('/:id/activities/:activityId', controller.removeActivity);

module.exports = router;
