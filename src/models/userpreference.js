'use strict';
const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class UserPreference extends Model {
    static associate(models) {
      this.belongsTo(models.User, { foreignKey: 'user_id', onDelete: 'CASCADE' });
      models.User.hasOne(this, { as: 'preferences', foreignKey: 'user_id' });
    }
  }

  UserPreference.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      user_id: { type: DataTypes.UUID, allowNull: false, unique: true },
      email_notifications: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      language: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'auto' },
      date_format: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'auto' },
      // * The table keeps other columns (push, SMS, time zone...) that nothing uses
    },
    {
      sequelize,
      modelName: 'UserPreference',
      tableName: 'user_preferences',
      underscored: true,
      timestamps: true,
      createdAt: 'created_at',
      updatedAt: 'updated_at',
    }
  );

  return UserPreference;
};
