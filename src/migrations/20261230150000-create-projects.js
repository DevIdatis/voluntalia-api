'use strict';

// * Activities may belong to a project, but do not have to: the existing ones stay as they are
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.sequelize.transaction(async (transaction) => {
      const userReference = {
        type: Sequelize.UUID,
        allowNull: true,
        references: { model: 'users', key: 'id' },
        onDelete: 'SET NULL',
      };

      await queryInterface.createTable('projects', {
        id: { type: Sequelize.UUID, primaryKey: true, defaultValue: Sequelize.literal('gen_random_uuid()') },
        name: { type: Sequelize.STRING, allowNull: false },
        description: { type: Sequelize.TEXT },
        status: {
          type: Sequelize.ENUM('planned', 'active', 'completed', 'cancelled'),
          allowNull: false,
          defaultValue: 'planned',
        },
        start_date: { type: Sequelize.DATEONLY },
        end_date: { type: Sequelize.DATEONLY },
        manager_id: userReference,
        created_by: userReference,
        created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
      }, { transaction });
      await queryInterface.addIndex('projects', {
        name: 'projects_name_unique',
        unique: true,
        fields: [Sequelize.fn('lower', Sequelize.col('name'))],
        transaction,
      });
      await queryInterface.addIndex('projects', ['manager_id'], { transaction });

      await queryInterface.createTable('project_volunteers', {
        project_id: {
          type: Sequelize.UUID,
          primaryKey: true,
          references: { model: 'projects', key: 'id' },
          onDelete: 'CASCADE',
        },
        volunteer_id: {
          type: Sequelize.UUID,
          primaryKey: true,
          references: { model: 'users', key: 'id' },
          onDelete: 'CASCADE',
        },
        assigned_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
      }, { transaction });
      await queryInterface.addIndex('project_volunteers', ['volunteer_id'], { transaction });

      // * Deleting a project keeps its activities and their hours
      await queryInterface.addColumn('activities', 'project_id', {
        type: Sequelize.UUID,
        allowNull: true,
        references: { model: 'projects', key: 'id' },
        onDelete: 'SET NULL',
      }, { transaction });
      await queryInterface.addIndex('activities', ['project_id'], { transaction });
    });
  },

  // ! Deletes the projects and their participants, not the activities
  down: async (queryInterface) => {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.removeColumn('activities', 'project_id', { transaction });
      await queryInterface.dropTable('project_volunteers', { transaction });
      await queryInterface.dropTable('projects', { transaction });
      await queryInterface.sequelize.query('DROP TYPE IF EXISTS enum_projects_status', { transaction });
    });
  },
};
