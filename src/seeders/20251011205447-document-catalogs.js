'use strict';
const { Category, ResourceType, sequelize } = require('../models');

// * Reference data: uploading a resource needs a category and a type.
// Safe in any environment and can run again: it only adds what is missing.
const CATEGORIES = ['Legal', 'Health', 'Education', 'Logistics'];
const RESOURCE_TYPES = ['document', 'video', 'course', 'template'];

const toRows = (names) => names.map((name) => ({ name }));

module.exports = {
  async up() {
    await sequelize.transaction(async (transaction) => {
      const options = { transaction, ignoreDuplicates: true };
      await Category.bulkCreate(toRows(CATEGORIES), options);
      await ResourceType.bulkCreate(toRows(RESOURCE_TYPES), options);
    });
  },

  // ! Nothing to undo: removing them would leave existing documents uncategorised
  async down() {},
};
