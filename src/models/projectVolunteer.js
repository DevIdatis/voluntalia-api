'use strict';
const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class ProjectVolunteer extends Model {}

  ProjectVolunteer.init(
    {
      project_id: { type: DataTypes.UUID, primaryKey: true },
      volunteer_id: { type: DataTypes.UUID, primaryKey: true },
    },
    {
      sequelize,
      modelName: 'ProjectVolunteer',
      tableName: 'project_volunteers',
      underscored: true,
      timestamps: false,
    }
  );

  return ProjectVolunteer;
};
