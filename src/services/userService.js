const { Op } = require('sequelize');
const { User, Activity, Skill, WorkLog, PasswordResetToken, sequelize } = require('../models');
const { BadRequestError, ConflictError, NotFoundError } = require('../errors/errorTypes');
const sessionService = require('./sessionService');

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

// * Retrieve all users with their activities, skills and total hours
exports.getAllUsers = async () => {
  const users = await User.findAll({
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
    order: [['created_at', 'DESC']],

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
    where: { status: { [Op.ne]: 'rejected' } },
    group: ['user_id'],
    raw: true,
  });
  const hoursByUser = new Map(totals.map((row) => [row.user_id, Number(row.total)]));

  return users.map((user) => ({
    ...user.toJSON(),
    totalWorkHours: hoursByUser.get(user.id) ?? 0,
  }));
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
