'use strict';
const { Model } = require('sequelize');
const { STATUSES } = require('../constants/projects');

module.exports = (sequelize, DataTypes) => {
  class Project extends Model {
    static associate(models) {
      this.belongsTo(models.User, { as: 'manager', foreignKey: 'manager_id' });
      this.hasMany(models.Activity, { as: 'activities', foreignKey: 'project_id' });
      this.belongsToMany(models.User, {
        as: 'volunteers',
        through: models.ProjectVolunteer,
        foreignKey: 'project_id',
        otherKey: 'volunteer_id',
      });
    }
  }

  Project.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      name: { type: DataTypes.STRING, allowNull: false },
      description: { type: DataTypes.TEXT },
      status: { type: DataTypes.ENUM(...STATUSES), allowNull: false, defaultValue: 'planned' },
      start_date: { type: DataTypes.DATEONLY },
      end_date: { type: DataTypes.DATEONLY },
      manager_id: { type: DataTypes.UUID },
      created_by: { type: DataTypes.UUID },
      created_at: { type: DataTypes.DATE, allowNull: true },
    },
    {
      sequelize,
      modelName: 'Project',
      tableName: 'projects',
      underscored: true,
      timestamps: false,
    }
  );

  return Project;
};
