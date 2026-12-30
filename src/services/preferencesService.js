const { UserPreference } = require('../models');

const FIELDS = ['email_notifications', 'language', 'date_format'];

const toPublic = (preferences) =>
  Object.fromEntries(FIELDS.map((field) => [field, preferences[field]]));

const findOrCreate = async (userId) => {
  const [preferences] = await UserPreference.findOrCreate({ where: { user_id: userId } });
  return preferences;
};

// * Fetch a user's preferences, creating a default row on first access
exports.getByUserId = async (userId) => toPublic(await findOrCreate(userId));

// * Update a user's preferences (creates the row if it doesn't exist yet)
exports.updateByUserId = async (userId, data) => {
  const preferences = await findOrCreate(userId);

  const updates = {};
  for (const field of FIELDS) {
    if (data[field] !== undefined) updates[field] = data[field];
  }

  return toPublic(await preferences.update(updates));
};
