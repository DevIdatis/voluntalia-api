const { WorkLog, Activity, User } = require('../models/');
const { ConflictError, NotFoundError, ForbiddenError } = require('../errors/errorTypes');
const { COORDINATOR } = require('../constants/roles');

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

const ensureActivityExists = async (activity_id) => {
    if (!activity_id) return;
    const activity = await Activity.findByPk(activity_id, { attributes: ['id'] });
    if (!activity) throw new NotFoundError('Activity not found');
};

// * Create a new worklog entry linked to a user (and optional activity)
exports.create = async (user_id, activity_id, week_start, hours, notes) => {
    await ensureActivityExists(activity_id);
    return await WorkLog.create({ user_id, activity_id, week_start, hours, notes });
};

// ? Update an existing worklog by ID (own entry only, unless COORDINATOR)
exports.update = async (id, requestingUser, activity_id, week_start, hours, notes) => {
    const entry = await WorkLog.findByPk(id);
    if (!entry) throw new NotFoundError('Worklog entry not found');

    ensureCanModify(entry, requestingUser, 'modify');
    await ensureActivityExists(activity_id);

    const changes = { activity_id, week_start, hours, notes, updated_at: new Date() };
    // * Correcting a rejected entry sends it back for review
    if (entry.status === 'rejected' && entry.user_id === requestingUser.sub) changes.status = 'pending';

    await entry.update(changes);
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
exports.getPending = async () => {
    const entries = await WorkLog.findAll({
        where: { status: 'pending' },
        attributes: ['id', 'week_start', 'hours', 'notes', 'status'],
        include: [ACTIVITY_INCLUDE, { model: User, attributes: ['id', 'name'] }],
        order: [['week_start', 'ASC'], ['created_at', 'ASC']],
    });

    return entries.map((n) => ({ ...toPayload(n), user: { id: n.User.id, name: n.User.name } }));
};

// * Fetch all worklogs for a given user, newest first
exports.getWorkById = async (user_id) => {
    const activities = await WorkLog.findAll({
        where: { user_id },
        attributes: ['id', 'week_start', 'hours', 'notes', 'status'],
        include: ACTIVITY_INCLUDE,
        order: [['created_at', 'DESC']],
    });

    return activities.map(toPayload);
};

// ! Permanently delete a worklog entry by ID (own entry only, unless COORDINATOR)
exports.deleteWorklog = async (id, requestingUser) => {
    const entry = await WorkLog.findByPk(id);
    if (!entry) throw new NotFoundError('Worklog entry not found');

    ensureCanModify(entry, requestingUser, 'delete');

    await entry.destroy();
};

// * COORDINATOR only: approve or reject a worklog entry
exports.updateStatus = async (id, status) => {
    const [affectedRows] = await WorkLog.update({ status, updated_at: new Date() }, { where: { id } });
    return affectedRows > 0;
};
