'use strict';
const { WorkLog } = require('../models');

module.exports = {
  async up () {
    const today = new Date();
    const monday = new Date(today);
    monday.setDate(today.getDate() - today.getDay() + 1); // lunes actual

    const demoLogs = [
      { user_id: '11111111-1111-1111-1111-111111111111', week_start: monday, hours: 2.5, notes: 'Lunes mañana' },
      { user_id: '11111111-1111-1111-1111-111111111111', week_start: monday, hours: 3.25, notes: 'Lunes tarde' },
      { user_id: '11111111-1111-1111-1111-111111111111', week_start: monday, hours: 1.75, notes: 'Martes' },
      { user_id: '22222222-2222-2222-2222-222222222222', week_start: monday, hours: 5, notes: 'Jornada completa' },
    ];

    await WorkLog.bulkCreate(demoLogs, { returning: false });
  },

  async down () {
    await WorkLog.destroy({ truncate: true, cascade: true });
  }
};