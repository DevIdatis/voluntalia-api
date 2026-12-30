const { Op, col, fn, where } = require('sequelize');
const { COORDINATOR, VOLUNTEER } = require('../constants/roles');
const { BadRequestError, ConflictError, ForbiddenError, NotFoundError } = require('../errors/errorTypes');
const { Activity, Project, ProjectVolunteer, User, WorkLog } = require('../models');
const { findPage } = require('../utils/pagination');
const contains = require('../utils/contains');

const MANAGER_INCLUDE = { model: User, as: 'manager', attributes: ['id', 'name'] };
// * Who can take part in a project or be in charge of it: legal has no access to them
const ELIGIBLE = { is_active: true, role: [COORDINATOR, VOLUNTEER] };

// * Coordinators manage every project; the person in charge, only that one
const canManage = (project, user) => user.role === COORDINATOR || project.manager_id === user.sub;

const getVolunteerIds = async (project_id) => {
  const rows = await ProjectVolunteer.findAll({ where: { project_id }, attributes: ['volunteer_id'] });
  return rows.map((row) => row.volunteer_id);
};

// ! A project the person has no part in answers the same as one that does not exist
const findVisible = async (id, user) => {
  const project = await Project.findByPk(id, { include: MANAGER_INCLUDE });
  const visible =
    project &&
    (canManage(project, user) ||
      (await ProjectVolunteer.count({ where: { project_id: id, volunteer_id: user.sub } })) > 0);
  if (!visible) throw new NotFoundError('Project not found');
  return project;
};

const findManaged = async (id, user) => {
  const project = await findVisible(id, user);
  if (!canManage(project, user)) throw new ForbiddenError('Forbidden');
  return project;
};

const findEligible = async (id, message) => {
  const user = await User.findOne({ where: { id, ...ELIGIBLE }, attributes: ['id'] });
  if (!user) throw new NotFoundError(message);
  return user;
};

const ensureNameIsFree = async (name, exceptId) => {
  const existing = await Project.findOne({
    where: {
      [Op.and]: [where(fn('lower', col('name')), name.toLowerCase())],
      ...(exceptId && { id: { [Op.ne]: exceptId } }),
    },
    attributes: ['id'],
  });
  if (existing) throw new ConflictError('A project with this name already exists');
};

const ensureDatesInOrder = ({ start_date, end_date }) => {
  if (start_date && end_date && end_date < start_date) {
    throw new BadRequestError('The end date cannot be before the start date');
  }
};

const countByProject = async (model, ids) => {
  const rows = await model.count({ where: { project_id: ids }, group: ['project_id'] });
  return new Map(rows.map((row) => [row.project_id, row.count]));
};

const toPayloads = async (projects, user) => {
  const ids = projects.map((project) => project.id);
  const [volunteers, activities] = await Promise.all([
    countByProject(ProjectVolunteer, ids),
    countByProject(Activity, ids),
  ]);
  return projects.map((project) => ({
    id: project.id,
    name: project.name,
    description: project.description,
    status: project.status,
    start_date: project.start_date,
    end_date: project.end_date,
    manager: project.manager ? { id: project.manager.id, name: project.manager.name } : null,
    total_volunteers: volunteers.get(project.id) ?? 0,
    total_activities: activities.get(project.id) ?? 0,
    can_manage: canManage(project, user),
  }));
};

// * Hours logged in the activities of the project. Rejected entries do not count
const getHours = async (project_id) => {
  const rows = await WorkLog.findAll({
    attributes: ['status', [fn('sum', col('WorkLog.hours')), 'total']],
    where: { status: ['approved', 'pending'] },
    include: { model: Activity, as: 'activity', attributes: [], required: true, where: { project_id } },
    group: ['WorkLog.status'],
    raw: true,
  });
  const totalOf = (status) => Number(rows.find((row) => row.status === status)?.total ?? 0);
  return { approved_hours: totalOf('approved'), pending_hours: totalOf('pending') };
};

// * The last ones created first. Volunteers only see those they take part in or are in charge of
exports.getAll = async ({ search, status, ...paging }, user) => {
  const conditions = [];
  if (search) conditions.push({ [Op.or]: [{ name: contains(search) }, { description: contains(search) }] });
  if (status) conditions.push({ status });
  if (user.role !== COORDINATOR) {
    const own = await ProjectVolunteer.findAll({ where: { volunteer_id: user.sub }, attributes: ['project_id'] });
    conditions.push({ [Op.or]: [{ manager_id: user.sub }, { id: own.map((row) => row.project_id) }] });
  }

  const { rows, pagination } = await findPage(Project, paging, {
    where: { [Op.and]: conditions },
    include: MANAGER_INCLUDE,
    order: [['created_at', 'DESC'], ['id', 'ASC']],
  });
  return { projects: await toPayloads(rows, user), pagination };
};

exports.getById = async (id, user) => {
  const project = await findVisible(id, user);
  const [[payload], hours] = await Promise.all([toPayloads([project], user), getHours(id)]);
  return { ...payload, ...hours };
};

// ! Coordinator-only
exports.create = async ({ name, description, status, start_date, end_date, manager_id }, user) => {
  ensureDatesInOrder({ start_date, end_date });
  await ensureNameIsFree(name);
  if (manager_id) await findEligible(manager_id, 'Manager not found');

  const { id } = await Project.create({
    name, description, status, start_date, end_date, manager_id, created_by: user.sub,
  });
  return await exports.getById(id, user);
};

exports.update = async (id, { name, description, status, start_date, end_date, manager_id }, user) => {
  const project = await findManaged(id, user);
  const changesManager = manager_id !== undefined && manager_id !== project.manager_id;
  // ! The person in charge cannot hand the project over
  if (changesManager && user.role !== COORDINATOR) {
    throw new ForbiddenError('Only a coordinator can change who is in charge of a project');
  }
  if (changesManager && manager_id) await findEligible(manager_id, 'Manager not found');
  if (name) await ensureNameIsFree(name, id);
  ensureDatesInOrder({
    start_date: start_date === undefined ? project.start_date : start_date,
    end_date: end_date === undefined ? project.end_date : end_date,
  });

  await project.update({ name, description, status, start_date, end_date, manager_id });
  return await exports.getById(id, user);
};

// ! Coordinator-only. Its activities and their hours are kept, without a project
exports.deleteProject = async (id, user) => {
  const project = await findManaged(id, user);
  await project.destroy();
};

// * Only names: contact details are for coordinators, in /users
const getPeople = async ({ search, ...paging }, conditions) => {
  const { rows, pagination } = await findPage(User, paging, {
    where: { ...conditions, ...(search && { name: contains(search) }) },
    attributes: ['id', 'name'],
    order: [['name', 'ASC'], ['id', 'ASC']],
  });
  return { volunteers: rows, pagination };
};

exports.getVolunteers = async (id, filters, user) => {
  await findVisible(id, user);
  return await getPeople(filters, { id: await getVolunteerIds(id) });
};

// * People who can be added to the project
exports.getAvailableVolunteers = async (id, filters, user) => {
  await findManaged(id, user);
  return await getPeople(filters, { ...ELIGIBLE, id: { [Op.notIn]: await getVolunteerIds(id) } });
};

exports.addVolunteer = async (id, volunteer_id, user) => {
  const project = await findManaged(id, user);
  await project.addVolunteer(await findEligible(volunteer_id, 'Volunteer not found'));
};

exports.removeVolunteer = async (id, volunteer_id, user) => {
  await findManaged(id, user);
  await ProjectVolunteer.destroy({ where: { project_id: id, volunteer_id } });
};

const getActivitiesOf = async ({ search, ...paging }, project_id) => {
  const { rows, pagination } = await findPage(Activity, paging, {
    where: {
      project_id,
      ...(search && { [Op.or]: [{ title: contains(search) }, { description: contains(search) }] }),
    },
    attributes: ['id', 'title', 'description', 'date'],
    order: [['date', 'DESC'], ['id', 'ASC']],
  });
  return { activities: rows, pagination };
};

exports.getActivities = async (id, filters, user) => {
  await findVisible(id, user);
  return await getActivitiesOf(filters, id);
};

// * Activities that do not belong to any project
exports.getAvailableActivities = async (id, filters, user) => {
  await findManaged(id, user);
  return await getActivitiesOf(filters, null);
};

exports.addActivity = async (id, activity_id, user) => {
  await findManaged(id, user);
  // ! In a single statement, so that two projects cannot take the same activity at once
  const [updated] = await Activity.update({ project_id: id }, { where: { id: activity_id, project_id: null } });
  if (updated) return;

  const activity = await Activity.findByPk(activity_id, { attributes: ['project_id'] });
  if (!activity) throw new NotFoundError('Activity not found');
  if (activity.project_id !== id) throw new ConflictError('The activity already belongs to another project');
};

exports.removeActivity = async (id, activity_id, user) => {
  await findManaged(id, user);
  await Activity.update({ project_id: null }, { where: { id: activity_id, project_id: id } });
};
