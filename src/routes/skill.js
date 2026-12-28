const express = require('express');
const { requireAuth, authorizeRoles } = require('../middleware/auth');
const { create, getAllSkills, update, deleteSkill, assignSkill, unassignSkill } = require('../controllers/skillController');
const roles = require('../constants/roles');
const validate = require('../middleware/validate');
const uuidParam = require('../middleware/uuidParam');
const { skillSchema } = require('../validators/skillValidators');
const { volunteerSchema } = require('../validators/activityValidators');

const router = express.Router();
router.param('id', uuidParam);

router.post('/create', requireAuth, authorizeRoles(roles.COORDINATOR), validate(skillSchema), create);

router.get('/', requireAuth, getAllSkills);

router.put('/update/:id', requireAuth, authorizeRoles(roles.COORDINATOR), validate(skillSchema), update);

router.delete('/delete/:id', requireAuth, authorizeRoles(roles.COORDINATOR), deleteSkill);

router.post('/:id/assign', requireAuth, authorizeRoles(roles.COORDINATOR), validate(volunteerSchema), assignSkill);

router.post('/:id/unassign', requireAuth, authorizeRoles(roles.COORDINATOR), validate(volunteerSchema), unassignSkill);

module.exports = router;