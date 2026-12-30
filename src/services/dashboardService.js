const { User, Activity, WorkLog } = require('../models');
const { Op } = require('sequelize');
const { VOLUNTEER } = require('../constants/roles');
const { today, currentMonth } = require('../utils/localDate');

// * Get aggregated stats for the dashboard
exports.getStats = async () => {
    const month = currentMonth();

    const [totalVolunteers, activeActivities, hoursThisMonth] = await Promise.all([
        User.count({ where: { role: VOLUNTEER, is_active: true } }),
        // Today or later
        Activity.count({ where: { date: { [Op.gte]: today() } } }),
        WorkLog.sum('hours', {
            where: {
                status: { [Op.ne]: 'rejected' },
                week_start: { [Op.gte]: month.start, [Op.lt]: month.end },
            },
        }),
    ]);

    return {
        totalVolunteers,
        activeActivities,
        hoursThisMonth: Math.round(Number(hoursThisMonth || 0) * 10) / 10, // Round to 1 decimal
    };
};
