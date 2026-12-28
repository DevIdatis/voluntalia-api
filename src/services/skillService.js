const { col, fn, Op, where } = require('sequelize');
const { Skill, User } = require('../models');
const { ConflictError, NotFoundError } = require('../errors/errorTypes');

const findSkill = async (id) => {
  const skill = await Skill.findByPk(id);
  if (!skill) throw new NotFoundError('Skill not found');
  return skill;
};

// ! Names are unique regardless of case; `exceptId` ignores the skill being renamed
const ensureNameIsFree = async (name, exceptId) => {
  const conditions = [where(fn('lower', col('name')), name.toLowerCase())];
  if (exceptId) conditions.push({ id: { [Op.ne]: exceptId } });

  const existing = await Skill.findOne({ where: { [Op.and]: conditions } });
  if (existing) throw new ConflictError('A skill with this name already exists');
};

// * Create a new skill (coordinator only)
exports.create = async (name, sub) => {
    await ensureNameIsFree(name);
    return await Skill.create({name, created_by: sub});
};

// * Fetch all skills
exports.getAll = async() => {
    return await Skill.findAll({
      attributes: ['id', 'name', 'created_by'],
      order: [['created_at', 'DESC']],
    });
};

// ? Update skill details by ID
exports.update = async (name, id) => {
  const skill = await findSkill(id);
  await ensureNameIsFree(name, id);
  return await skill.update({ name });
};

// ! Delete a skill by ID
exports.deleteSkill = async (id) => {
  const skill = await findSkill(id);
  await skill.destroy();
};

// ! Add a volunteer to a skill (keeps any already assigned)
exports.assignSkill = async (id, volunteer_id) => {
  const skill = await findSkill(id);
  const volunteer = await User.findByPk(volunteer_id, { attributes: ['id'] });
  if (!volunteer) throw new NotFoundError('Volunteer not found');
  await skill.addVolunteer(volunteer);
};

// ! Remove a specific volunteer from a skill
exports.unassignSkill = async (id, volunteer_id) => {
  const skill = await findSkill(id);
  await skill.removeVolunteer(volunteer_id);
};