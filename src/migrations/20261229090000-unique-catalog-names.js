'use strict';

// * The models declared these names as required and unique, but the tables did
// not enforce it. Case is ignored, as skillService already does.
const TABLES = ['skills', 'categories_documents', 'resource_types_documents'];
const indexName = (table) => `${table}_name_unique`;

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.sequelize.transaction(async (transaction) => {
      for (const table of TABLES) {
        // ! Existing rows are never modified: they have to be fixed by hand
        const [invalid] = await queryInterface.sequelize.query(
          `SELECT lower(name) AS name, count(*) AS total FROM ${table}
           GROUP BY lower(name) HAVING count(*) > 1 OR lower(name) IS NULL`,
          { transaction }
        );
        if (invalid.length) {
          const names = invalid.map(({ name, total }) => `${name ?? '(empty)'} x${total}`).join(', ');
          throw new Error(`${table} has repeated or empty names: ${names}. Fix them and migrate again`);
        }

        await queryInterface.changeColumn(table, 'name', { type: Sequelize.STRING, allowNull: false }, { transaction });
        await queryInterface.addIndex(table, {
          name: indexName(table),
          unique: true,
          fields: [Sequelize.fn('lower', Sequelize.col('name'))],
          transaction,
        });
      }
    });
  },

  down: async (queryInterface, Sequelize) => {
    await queryInterface.sequelize.transaction(async (transaction) => {
      for (const table of TABLES) {
        await queryInterface.removeIndex(table, indexName(table), { transaction });
        await queryInterface.changeColumn(table, 'name', { type: Sequelize.STRING, allowNull: true }, { transaction });
      }
    });
  },
};
