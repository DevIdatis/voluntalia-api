const { Op } = require('sequelize');
const { sequelize, WorkLog, Activity, User } = require('../models/');
const { ConflictError, NotFoundError, ForbiddenError } = require('../errors/errorTypes');
const { COORDINATOR } = require('../constants/roles');
const { weekStartOf, weekEndOf } = require('../utils/week');
const { currentMonth } = require('../utils/localDate');
const { findPage } = require('../utils/pagination');
const contains = require('../utils/contains');

const MAX_WEEKLY_HOURS = 40;

// ! An approved entry is a validated record: only a coordinator can change it
const ensureCanModify = (entry, requestingUser, action) => {
    if (requestingUser.role === COORDINATOR) return;
    if (entry.user_id !== requestingUser.sub) {
        throw new ForbiddenError(`You can only ${action} your own worklog entries`);
    }
    if (entry.status === 'approved') {
        throw new ConflictError(`You cannot ${action} an approved worklog entry`);
    }
};

const ensureAssigned = async (activity_id, user_id, transaction) => {
    if (!activity_id) return;
    const activity = await Activity.findByPk(activity_id, { attributes: ['id'], transaction });
    if (!activity) throw new NotFoundError('Activity not found');
    if (!(await activity.hasVolunteer(user_id, { transaction }))) {
        throw new ForbiddenError('Hours can only be logged for activities the person is assigned to');
    }
};

// * Hours of the person in the week of that date. Rejected entries do not count
const sumWeekHours = async (user_id, date, { exceptId, transaction } = {}) => {
    const hours = await WorkLog.sum('hours', {
        where: {
            user_id,
            status: { [Op.ne]: 'rejected' },
            week_start: { [Op.between]: [weekStartOf(date), weekEndOf(date)] },
            ...(exceptId && { id: { [Op.ne]: exceptId } }),
        },
        transaction,
    });
    return Number(hours || 0);
};

const ensureWithinWeeklyLimit = async ({ user_id, week_start, hours, current }, transaction) => {
    // ! Two simultaneous requests must not exceed the limit together: one at a time per person
    await User.findByPk(user_id, { attributes: ['id'], transaction, lock: transaction.LOCK.NO_KEY_UPDATE });

    // * An entry that does not grow is accepted, so that older weeks over the limit can be corrected
    const sameWeek = current && weekStartOf(current.week_start) === weekStartOf(week_start);
    if (sameWeek && current.status !== 'rejected' && hours <= current.hours) return;

    const others = await sumWeekHours(user_id, week_start, { exceptId: current?.id, transaction });
    const left = Math.max(0, Math.round((MAX_WEEKLY_HOURS - others) * 100) / 100);
    if (hours > left) {
        throw new ConflictError(`The limit is ${MAX_WEEKLY_HOURS} hours per week: ${left} left in the week of ${weekStartOf(week_start)}`);
    }
};

const findForUpdate = async (id, transaction) => {
    const entry = await WorkLog.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!entry) throw new NotFoundError('Worklog entry not found');
    return entry;
};

// * Create a new worklog entry linked to a user (and optional activity)
exports.create = async (user_id, activity_id, week_start, hours, notes) => {
    return await sequelize.transaction(async (transaction) => {
        await ensureAssigned(activity_id, user_id, transaction);
        await ensureWithinWeeklyLimit({ user_id, week_start, hours }, transaction);
        return await WorkLog.create({ user_id, activity_id, week_start, hours, notes }, { transaction });
    });
};

// ? Update an existing worklog by ID (own entry only, unless COORDINATOR)
exports.update = async (id, requestingUser, activity_id, week_start, hours, notes) => {
    await sequelize.transaction(async (transaction) => {
        const entry = await findForUpdate(id, transaction);
        ensureCanModify(entry, requestingUser, 'modify');
        // * An entry keeps its activity even if the person is no longer assigned
        if (activity_id !== entry.activity_id) await ensureAssigned(activity_id, entry.user_id, transaction);

        const changes = { activity_id, week_start, hours, notes, updated_at: new Date() };
        // * Correcting a rejected entry sends it back for review
        if (entry.status === 'rejected' && entry.user_id === requestingUser.sub) changes.status = 'pending';

        if ((changes.status ?? entry.status) !== 'rejected') {
            await ensureWithinWeeklyLimit({
                user_id: entry.user_id,
                week_start: week_start ?? entry.week_start,
                hours: hours ?? entry.hours,
                current: entry,
            }, transaction);
        }

        await entry.update(changes, { transaction });
    });
};

const ACTIVITY_INCLUDE = {
    model: Activity,
    as: 'activity',
    attributes: ['id', 'title', 'description', 'date'],
};

// ? Map to clean payload (activity can be null)
const toPayload = (n) => ({
    id: n.id,
    week_start: n.week_start,
    hours: n.hours,
    notes: n.notes,
    status: n.status,
    activity: n.activity ?? null,
});

// * Fetch the entries of every user waiting for review, oldest first
exports.getPending = async (filters) => {
    const { rows, pagination } = await findPage(WorkLog, filters, {
        where: { status: 'pending' },
        attributes: ['id', 'week_start', 'hours', 'notes', 'status'],
        include: [ACTIVITY_INCLUDE, { model: User, attributes: ['id', 'name'] }],
        order: [['week_start', 'ASC'], ['created_at', 'ASC'], ['id', 'ASC']],
    });

    const worklog = rows.map((n) => ({ ...toPayload(n), user: { id: n.User.id, name: n.User.name } }));
    return { worklog, pagination };
};

// * Fetch the worklogs of a given user, by default the last ones logged first
exports.getWorkById = async (user_id, { search, status, sort, ...paging }) => {
    const { rows, pagination } = await findPage(WorkLog, paging, {
        where: {
            user_id,
            ...(status && { status }),
            ...(search && {
                [Op.or]: ['notes', '$activity.title$', '$activity.description$'].map((field) => ({
                    [field]: contains(search),
                })),
            }),
        },
        attributes: ['id', 'week_start', 'hours', 'notes', 'status'],
        include: ACTIVITY_INCLUDE,
        countInclude: ACTIVITY_INCLUDE,
        order: [...(sort === 'week' ? [['week_start', 'DESC']] : []), ['created_at', 'DESC'], ['id', 'ASC']],
    });

    return { worklog: rows.map(toPayload), pagination };
};

// * Figures of all the entries of a user. The total and the month leave out the rejected ones
exports.getSummary = async (user_id) => {
    const month = currentMonth();
    const accepted = { user_id, status: { [Op.ne]: 'rejected' } };
    const sum = async (where) => Number((await WorkLog.sum('hours', { where })) || 0);

    const [entries, total_hours, approved_hours, pending_hours, hours_this_month] = await Promise.all([
        WorkLog.count({ where: { user_id } }),
        sum(accepted),
        sum({ user_id, status: 'approved' }),
        sum({ user_id, status: 'pending' }),
        sum({ ...accepted, week_start: { [Op.gte]: month.start, [Op.lt]: month.end } }),
    ]);
    return { entries, total_hours, approved_hours, pending_hours, hours_this_month };
};

// * Hours already used of the weekly limit, in the week of that date
exports.getWeek = async (user_id, date) => ({
    week_start: weekStartOf(date),
    hours: await sumWeekHours(user_id, date),
});

// ! Permanently delete a worklog entry by ID (own entry only, unless COORDINATOR)
exports.deleteWorklog = async (id, requestingUser) => {
    const entry = await WorkLog.findByPk(id);
    if (!entry) throw new NotFoundError('Worklog entry not found');

    ensureCanModify(entry, requestingUser, 'delete');

    await entry.destroy();
};

// * COORDINATOR only: approve or reject a worklog entry
exports.updateStatus = async (id, status) => {
    await sequelize.transaction(async (transaction) => {
        const entry = await findForUpdate(id, transaction);
        // * A rejected entry counts again when it is recovered
        if (status !== 'rejected') {
            const { user_id, week_start, hours } = entry;
            await ensureWithinWeeklyLimit({ user_id, week_start, hours, current: entry }, transaction);
        }
        await entry.update({ status, updated_at: new Date() }, { transaction });
    });
};
