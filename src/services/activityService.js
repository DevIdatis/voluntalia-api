const { Op } = require('sequelize');
const { COORDINATOR } = require('../constants/roles');
const { ForbiddenError, NotFoundError } = require('../errors/errorTypes');
const { Activity, User } = require('../models');
const { today } = require('../utils/localDate');
const { findPage } = require('../utils/pagination');
const contains = require('../utils/contains');

const findActivity = async (id) => {
  const activity = await Activity.findByPk(id);
  if (!activity) throw new NotFoundError('Activity not found');
  return activity;
};

// * Create a new activity (coordinator only)
exports.create = async (title, description, date, sub) => {
  return await Activity.create({ title, description, date, created_by: sub });
};

const getAssignedIds = async (user_id) => {
  const assigned = await Activity.findAll({
    attributes: ['id'],
    include: { model: User, as: 'volunteers', attributes: [], through: { attributes: [] }, where: { id: user_id } },
  });
  return assigned.map((activity) => activity.id);
};

// * Fetch the activities with creator name: the last ones created first or, with
// `upcoming_from`, those on that date or later, nearest first.
// The volunteers' personal data is only returned to coordinators.
exports.getAll = async ({ search, upcoming_from, unassigned_to, ...paging }, requestingUser) => {
  const canSeeVolunteers = requestingUser.role === COORDINATOR;
  // ! It would reveal the activities of another person
  if (unassigned_to && !canSeeVolunteers) throw new ForbiddenError('Forbidden');

  const { rows, pagination } = await findPage(Activity, paging, {
    where: {
      ...(search && { [Op.or]: [{ title: contains(search) }, { description: contains(search) }] }),
      ...(upcoming_from && { date: { [Op.gte]: upcoming_from } }),
      ...(unassigned_to && { id: { [Op.notIn]: await getAssignedIds(unassigned_to) } }),
    },
    attributes: ['id', 'title', 'description', 'date', 'created_at'],
    include: [
      {
        model: User,
        as: 'creator',
        attributes: ['name'],
      },
      {
        model: User,
        as: 'volunteers',
        attributes: ['id', 'name', 'email'],
        through: { attributes: [] }, // exclude junction fields
      },
    ],
    order: [...(upcoming_from ? [['date', 'ASC']] : []), ['created_at', 'DESC'], ['id', 'ASC']],
  });

  const activities = rows.map((n) => ({
    id: n.id,
    title: n.title,
    description: n.description,
    date: n.date,
    created_name: n.creator?.name ?? null,
    total_volunteers: (n.volunteers || []).length,
    ...(canSeeVolunteers && {
      volunteers: (n.volunteers || []).map((v) => ({
        id: v.id,
        name: v.name,
        email: v.email,
      })),
    }),
  }));
  return { activities, pagination };
};

// * Figures of all the activities
exports.getSummary = async () => {
  const [total, upcoming] = await Promise.all([
    Activity.count(),
    Activity.count({ where: { date: { [Op.gte]: today() } } }),
  ]);
  return { total, upcoming };
};

// ? Update activity details by ID
exports.update = async (title, description, date, id) => {
  const activity = await findActivity(id);
  return await activity.update({ title, description, date });
};

// ! Delete an activity by ID
exports.deleteActivity = async (id) => {
  const activity = await findActivity(id);
  await activity.destroy();
};

// ! Add a volunteer to an activity (keeps any already assigned)
exports.assignActivity = async (id, volunteer_id) => {
  const activity = await findActivity(id);
  const volunteer = await User.findByPk(volunteer_id, { attributes: ['id'] });
  if (!volunteer) throw new NotFoundError('Volunteer not found');
  await activity.addVolunteer(volunteer);
};

// ! Remove a specific volunteer from an activity
exports.unassignActivity = async (id, volunteer_id) => {
  const activity = await findActivity(id);
  await activity.removeVolunteer(volunteer_id);
};

// * List all volunteers assigned to an activity
exports.getVolunteersByActivity = async (id) => {
  const activity = await Activity.findByPk(id, {
    include: {
      association: 'volunteers',
      attributes: ['id', 'name', 'email'],
      through: { attributes: [] },
    },
  });

  if (!activity) throw new NotFoundError('Activity not found');

  return activity.volunteers;
};
