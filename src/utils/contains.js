const { Op } = require('sequelize');

// * Condition for "contains this text", ignoring case. % and _ are searched literally
module.exports = (text) => ({ [Op.iLike]: `%${text.replace(/[\\%_]/g, '\\$&')}%` });
