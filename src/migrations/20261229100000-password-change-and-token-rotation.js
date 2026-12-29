'use strict';

// * users.must_change_password: the initial password is known by whoever created
//   the account, so its owner has to replace it. Existing users are not affected.
// * refresh_tokens: only the SHA-256 is kept, and each token is used once.
//   `family_id` groups the tokens of one session. Open sessions stay valid.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.sequelize.transaction(async (transaction) => {
      const options = { transaction };
      await queryInterface.addColumn(
        'users',
        'must_change_password',
        { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
        options
      );

      await queryInterface.addColumn('refresh_tokens', 'family_id', { type: Sequelize.UUID }, options);
      await queryInterface.addColumn('refresh_tokens', 'expires_at', { type: Sequelize.DATE }, options);
      await queryInterface.addColumn('refresh_tokens', 'rotated_at', { type: Sequelize.DATE }, options);
      // * 30 days is the default lifetime; the JWT itself still carries the exact one
      await queryInterface.sequelize.query(
        `UPDATE refresh_tokens
         SET token = encode(sha256(convert_to(token, 'UTF8')), 'hex'),
             family_id = uuid_generate_v4(),
             expires_at = created_at + INTERVAL '30 days'`,
        options
      );
      await queryInterface.changeColumn('refresh_tokens', 'family_id', { type: Sequelize.UUID, allowNull: false }, options);
      await queryInterface.changeColumn('refresh_tokens', 'expires_at', { type: Sequelize.DATE, allowNull: false }, options);

      for (const field of ['user_id', 'family_id', 'expires_at']) {
        await queryInterface.addIndex('refresh_tokens', [field], options);
      }
    });
  },

  // ! The hashes cannot be reverted: every user will have to log in again
  down: async (queryInterface) => {
    await queryInterface.sequelize.transaction(async (transaction) => {
      const options = { transaction };
      await queryInterface.removeIndex('refresh_tokens', ['user_id'], options);
      for (const column of ['family_id', 'expires_at', 'rotated_at']) {
        await queryInterface.removeColumn('refresh_tokens', column, options);
      }
      await queryInterface.removeColumn('users', 'must_change_password', options);
    });
  },
};
