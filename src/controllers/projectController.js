const projectService = require('../services/projectService');

// * Runs the service call and answers with what it returns
const respond = (call, status = 200) => async (req, res, next) => {
  try {
    res.status(status).json((await call(req)) ?? { ok: true });
  } catch (err) {
    next(err);
  }
};

exports.getAll = respond((req) => projectService.getAll(req.filters, req.user));
exports.getById = respond(async (req) => ({ project: await projectService.getById(req.params.id, req.user) }));
exports.create = respond(async (req) => ({ project: await projectService.create(req.body, req.user) }), 201);
exports.update = respond(async (req) => ({ project: await projectService.update(req.params.id, req.body, req.user) }));
exports.deleteProject = respond((req) => projectService.deleteProject(req.params.id, req.user));

exports.getVolunteers = respond((req) => projectService.getVolunteers(req.params.id, req.filters, req.user));
exports.getAvailableVolunteers = respond((req) =>
  projectService.getAvailableVolunteers(req.params.id, req.filters, req.user));
exports.addVolunteer = respond((req) => projectService.addVolunteer(req.params.id, req.body.volunteer_id, req.user));
exports.removeVolunteer = respond((req) =>
  projectService.removeVolunteer(req.params.id, req.params.volunteerId, req.user));

exports.getActivities = respond((req) => projectService.getActivities(req.params.id, req.filters, req.user));
exports.getAvailableActivities = respond((req) =>
  projectService.getAvailableActivities(req.params.id, req.filters, req.user));
exports.addActivity = respond((req) => projectService.addActivity(req.params.id, req.body.activity_id, req.user));
exports.removeActivity = respond((req) =>
  projectService.removeActivity(req.params.id, req.params.activityId, req.user));
