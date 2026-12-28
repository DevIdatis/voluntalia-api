const { Op } = require('sequelize');
const { User, Activity, Skill, WorkLog, RefreshToken, sequelize } = require('../models');
const { BadRequestError, ConflictError, NotFoundError } = require('../errors/errorTypes');

const EDITABLE_FIELDS = ['name', 'phone', 'country', 'city'];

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
exports.updateUser = async (id, updateData) => {
  const user = await findUser(id);

  const dataToUpdate = {};
  EDITABLE_FIELDS.forEach((field) => {
    if (updateData[field] !== undefined) dataToUpdate[field] = updateData[field];
  });

  if (updateData.skills) await exports.ensureSkillsExist(updateData.skills);

  await sequelize.transaction(async (transaction) => {
    await user.update(dataToUpdate, { transaction });
    if (updateData.skills) await user.setSkills(updateData.skills, { transaction });
  });

  return user;
};

// * Toggle user active status
exports.toggleUserStatus = async (id, requestingUserId) => {
  if (id === requestingUserId) {
    throw new ConflictError('You cannot change the status of your own account');
  }
  const user = await findUser(id);

  await sequelize.transaction(async (transaction) => {
    await user.update({ is_active: !user.is_active }, { transaction });
    // ! A deactivated user must log in again if reactivated
    if (!user.is_active) {
      await RefreshToken.update({ revoked: true }, { where: { user_id: id }, transaction });
    }
  });

  return user;
};
