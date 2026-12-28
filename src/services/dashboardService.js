const { User, Activity, WorkLog } = require('../models');
const { Op } = require('sequelize');
const { VOLUNTEER } = require('../constants/roles');

// * Dates are stored without time, so compare them as local YYYY-MM-DD strings
const toDateOnly = (date) =>
    [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, '0'),
        String(date.getDate()).padStart(2, '0'),
    ].join('-');

// * Get aggregated stats for the dashboard
exports.getStats = async () => {
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const startOfNextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);

    const [totalVolunteers, activeActivities, hoursThisMonth] = await Promise.all([
        User.count({ where: { role: VOLUNTEER, is_active: true } }),
        // Today or later
        Activity.count({ where: { date: { [Op.gte]: toDateOnly(now) } } }),
        WorkLog.sum('hours', {
            where: {
                status: { [Op.ne]: 'rejected' },
                week_start: {
                    [Op.gte]: toDateOnly(startOfMonth),
                    [Op.lt]: toDateOnly(startOfNextMonth),
                },
            },
        }),
    ]);

    return {
        totalVolunteers,
        activeActivities,
        hoursThisMonth: Math.round(Number(hoursThisMonth || 0) * 10) / 10, // Round to 1 decimal
    };
};
