const { after, describe, it } = require('node:test');
const assert = require('node:assert/strict');
require('./helpers');
const { Category, ResourceType, User, sequelize } = require('../src/models');
const catalogs = require('../src/seeders/20251011205447-document-catalogs');
const demo = require('../src/seeders-demo/20250830114939-demo-data');

after(() => sequelize.close());

describe('seeders', () => {
  it('loads the catalogs as many times as needed without repeating them', async () => {
    await catalogs.up();
    await catalogs.up();
    assert.equal(await Category.count({ where: { name: 'Legal' } }), 1);
    assert.equal(await ResourceType.count({ where: { name: 'document' } }), 1);
  });

  it('does not accept names that differ only in case', async () => {
    await catalogs.up();
    await assert.rejects(Category.create({ name: 'LEGAL' }), { name: 'SequelizeUniqueConstraintError' });
  });

  it('refuses to load demo accounts in production', async (t) => {
    const { NODE_ENV } = process.env;
    t.after(() => { process.env.NODE_ENV = NODE_ENV; });
    process.env.NODE_ENV = 'production';
    await assert.rejects(demo.up(), /production/);
    assert.equal(await User.count({ where: { email: 'ana@voluntalia.com' } }), 0);
  });
});
