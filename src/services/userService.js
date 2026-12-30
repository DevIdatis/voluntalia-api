const { col, fn, Op, where: compare } = require('sequelize');
const { User, Activity, Skill, WorkLog, PasswordResetToken, sequelize } = require('../models');
const { BadRequestError, ConflictError, NotFoundError } = require('../errors/errorTypes');
const sessionService = require('./sessionService');
const { VOLUNTEER } = require('../constants/roles');
const { findPage } = require('../utils/pagination');
const contains = require('../utils/contains');

const EDITABLE_FIELDS = ['name', 'phone', 'country', 'city'];
const ACCOUNT_FIELDS = ['email', 'role'];

const findUser = async (id) => {
  const user = await User.findByPk(id, { attributes: { exclude: ['password_hash'] } });
  if (!user) throw new NotFoundError('User not found');
  return user;
};

// ! Rejects ids that do not match an existing skill
exports.ensureSkillsExist = async (skillIds) => {
  const ids = [...new Set(skillIds)];
  const count = await Skill.count({ where: { id: ids } });
  if (count !== ids.length) throw new BadRequestError('One or more skills do not exist');
};

const NOT_REJECTED = { status: { [Op.ne]: 'rejected' } };

// * Ids of the users with more hours, or more activities, than an amount
const idsWithHoursOver = async (amount) => {
  const rows = await WorkLog.findAll({
    attributes: ['user_id'],
    where: NOT_REJECTED,
    group: ['user_id'],
    having: compare(fn('sum', col('hours')), { [Op.gt]: amount }),
    raw: true,
  });
  return rows.map((row) => row.user_id);
};
const idsWithEventsOver = async (amount) => {
  const rows = await sequelize.models.activity_volunteers.findAll({
    attributes: ['volunteer_id'],
    group: ['volunteer_id'],
    having: compare(fn('count', col('activity_id')), { [Op.gt]: amount }),
    raw: true,
  });
  return rows.map((row) => row.volunteer_id);
};

const idsWithSkill = async (text) => {
  const skills = await Skill.findAll({
    attributes: ['id'],
    where: { name: contains(text) },
    include: { model: User, as: 'volunteers', attributes: ['id'], through: { attributes: [] } },
  });
  return skills.flatMap((skill) => skill.volunteers.map((user) => user.id));
};

const buildWhere = async (filters) => {
  const conditions = [];
  const { search, name, status, role, joined_from, joined_before } = filters;

  if (search) {
    conditions.push({
      [Op.or]: [
        { name: contains(search) },
        { email: contains(search) },
        { id: await idsWithSkill(search) },
      ],
    });
  }
  if (name) conditions.push({ name: contains(name) });
  if (status) conditions.push({ is_active: status === 'active' });
  if (role) conditions.push({ role });
  if (joined_from) conditions.push({ created_at: { [Op.gte]: joined_from } });
  if (joined_before) conditions.push({ created_at: { [Op.lt]: joined_before } });

  // * "Up to" is "not over", which also includes those who have none
  for (const [field, idsOver] of [['hours', idsWithHoursOver], ['events', idsWithEventsOver]]) {
    const over = filters[`${field}_over`];
    const upTo = filters[`${field}_up_to`];
    if (over !== undefined) conditions.push({ id: await idsOver(over) });
    if (upTo !== undefined) conditions.push({ id: { [Op.notIn]: await idsOver(upTo) } });
  }
  return { [Op.and]: conditions };
};

// * Retrieve the users with their activities, skills and total hours
exports.getAllUsers = async ({ page, page_size, ...filters }) => {
  const { rows, pagination } = await findPage(User, { page, page_size }, {
    where: await buildWhere(filters),
    // ? Only expose safe, necessary fields
    attributes: [
      'id',
      'name',
      'email',
      'role',
      'is_active',
      'created_at',
      'phone',
      'country',
      'city',
    ],
    // ! Order by newest first to keep recent sign-ups on top
    order: [['created_at', 'DESC'], ['id', 'ASC']],

    include: [
      {
        model: Activity,
        as: 'volunteerActivities',
        attributes: ['id', 'title', 'description', 'date'],
        through: { attributes: [] }, // * Exclude junction table fields
      },
      {
        model: Skill,
        as: 'skills',
        attributes: ['id', 'name'],
        through: { attributes: [] },
      },
    ],
  });

  const totals = await WorkLog.findAll({
    attributes: ['user_id', [sequelize.fn('sum', sequelize.col('hours')), 'total']],
    where: { ...NOT_REJECTED, user_id: rows.map((user) => user.id) },
    group: ['user_id'],
    raw: true,
  });
  const hoursByUser = new Map(totals.map((row) => [row.user_id, Number(row.total)]));

  const users = rows.map((user) => ({
    ...user.toJSON(),
    totalWorkHours: hoursByUser.get(user.id) ?? 0,
  }));
  return { users, pagination };
};

// * Figures of the volunteers, and the years in which any user joined
exports.getSummary = async () => {
  const now = new Date();
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const year = fn('date_part', 'year', col('created_at'));

  const [total, active, new_this_month, years] = await Promise.all([
    User.count({ where: { role: VOLUNTEER } }),
    User.count({ where: { role: VOLUNTEER, is_active: true } }),
    User.count({ where: { role: VOLUNTEER, created_at: { [Op.gte]: startOfMonth } } }),
    User.findAll({ attributes: [[year, 'year']], group: [year], raw: true }),
  ]);
  const join_years = years.map((row) => Number(row.year)).sort((a, b) => b - a);
  return { total, active, new_this_month, join_years };
};

// * Update user by ID. `skills`, when present, replaces the whole list.
exports.updateUser = async (id, updateData, requestingUserId) => {
  const user = await findUser(id);

  const accountChanges = ACCOUNT_FIELDS.filter(
    (field) => updateData[field] !== undefined && updateData[field] !== user[field]
  );
  // ! Also guarantees that at least one coordinator is left
  if (accountChanges.length && user.id === requestingUserId) {
    throw new ConflictError('You cannot change the email or role of your own account');
  }
  const changesEmail = accountChanges.includes('email');
  if (changesEmail && (await User.count({ where: { email: updateData.email } }))) {
    throw new ConflictError('Email already registered');
  }

  const dataToUpdate = {};
  [...EDITABLE_FIELDS, ...accountChanges].forEach((field) => {
    if (updateData[field] !== undefined) dataToUpdate[field] = updateData[field];
  });

  if (updateData.skills) await exports.ensureSkillsExist(updateData.skills);

  await sequelize.transaction(async (transaction) => {
    await user.update(dataToUpdate, { transaction });
    if (updateData.skills) await user.setSkills(updateData.skills, { transaction });
    // ! Reset links sent to the previous address must stop working
    if (changesEmail) {
      await PasswordResetToken.update({ used: true }, { where: { user_id: user.id }, transaction });
    }
    // * They sign in again, and the web shows what the new role allows
    if (accountChanges.length) await sessionService.closeAll(user.id, transaction);
  });

  return user;
};

// * Toggle user active status
exports.toggleUserStatus = async (id, requestingUserId) => {
  const user = await findUser(id);
  // ! Compared with the stored id: the one in the URL may be in upper case
  if (user.id === requestingUserId) {
    throw new ConflictError('You cannot change the status of your own account');
  }

  await sequelize.transaction(async (transaction) => {
    await user.update({ is_active: !user.is_active }, { transaction });
    // ! A deactivated user must log in again if reactivated
    if (!user.is_active) {
      await sessionService.closeAll(id, transaction);
    }
  });

  return user;
};
