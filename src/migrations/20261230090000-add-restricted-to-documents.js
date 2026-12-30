'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('documents', 'restricted', {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    });
  },

  down: async (queryInterface) => {
    await queryInterface.sequelize.transaction(async (transaction) => {
      // ! Without the column every document is visible to every user
      await queryInterface.sequelize.query('LOCK TABLE documents IN ACCESS EXCLUSIVE MODE', { transaction });
      const [[{ total }]] = await queryInterface.sequelize.query(
        'SELECT count(*)::int AS total FROM documents WHERE restricted',
        { transaction }
      );
      if (total > 0) {
        throw new Error(`${total} restricted documents would become visible to every user. Delete them or remove the restriction first`);
      }
      await queryInterface.removeColumn('documents', 'restricted', { transaction });
    });
  },
};
