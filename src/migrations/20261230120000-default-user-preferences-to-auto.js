'use strict';

// * "auto" follows the browser. The previous defaults never had any effect, so
// nobody chose them: any other value is kept.
const DEFAULTS = [
  { column: 'language', size: 10, previous: 'en' },
  { column: 'date_format', size: 20, previous: 'MM/DD/YYYY' },
];

const replaceDefault = async (queryInterface, Sequelize, { column, size }, from, to, transaction) => {
  await queryInterface.changeColumn(
    'user_preferences',
    column,
    { type: Sequelize.STRING(size), allowNull: false, defaultValue: to },
    { transaction }
  );
  await queryInterface.bulkUpdate('user_preferences', { [column]: to }, { [column]: from }, { transaction });
};

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.sequelize.transaction(async (transaction) => {
      for (const item of DEFAULTS) {
        await replaceDefault(queryInterface, Sequelize, item, item.previous, 'auto', transaction);
      }
      // * French and German were offered, but the application was never translated
      await queryInterface.bulkUpdate(
        'user_preferences',
        { language: 'auto' },
        { language: { [Sequelize.Op.notIn]: ['auto', 'en', 'es'] } },
        { transaction }
      );
    });
  },

  down: async (queryInterface, Sequelize) => {
    await queryInterface.sequelize.transaction(async (transaction) => {
      for (const item of DEFAULTS) {
        await replaceDefault(queryInterface, Sequelize, item, 'auto', item.previous, transaction);
      }
    });
  },
};
