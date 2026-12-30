const worklogService = require('../services/worklogService');

// * Create a new worklog entry for the authenticated user
exports.create = async (req, res, next) => {
    try {
        const { activity, week_start, hours, notes } = req.body;

        const sub = req.user.sub;
        // * undefined keeps the current activity, null removes it
        const activityId = activity === null ? null : activity?.id;

        const worklog = await worklogService.create(sub, activityId, week_start, hours, notes);
        res.status(201).json({ worklog });
    } catch (err) {
        next(err);
    }
};

// ? Update an existing worklog entry (own entry only, unless COORDINATOR)
exports.update = async (req, res, next) => {
    try {
        const { id } = req.params;
        const { activity, week_start, hours, notes } = req.body;

        // * undefined keeps the current activity, null removes it
        const activityId = activity === null ? null : activity?.id;

        await worklogService.update(id, req.user, activityId, week_start, hours, notes);
        res.status(200).json({ ok: true });
    } catch (err) {
        next(err);
    }
};

// * Fetch a page of the worklogs of the authenticated user
exports.me = async (req, res, next) => {
    try {
        res.status(200).json(await worklogService.getWorkById(req.user.sub, req.filters));
    } catch (err) {
        next(err);
    }
};

// * Fetch the figures of the authenticated user
exports.mySummary = async (req, res, next) => {
    try {
        res.status(200).json({ summary: await worklogService.getSummary(req.user.sub) });
    } catch (err) {
        next(err);
    }
};

// * Fetch the hours the authenticated user has in a week
exports.myWeek = async (req, res, next) => {
    try {
        res.status(200).json({ week: await worklogService.getWeek(req.user.sub, req.filters.date) });
    } catch (err) {
        next(err);
    }
};

// ! Coordinator-only: fetch the entries of every user waiting for review
exports.getPending = async (req, res, next) => {
    try {
        res.status(200).json(await worklogService.getPending(req.filters));
    } catch (err) {
        next(err);
    }
};

// ! Coordinator-only: fetch worklogs for a specific user
exports.getWorkByUser = async (req, res, next) => {
    try {
        res.status(200).json(await worklogService.getWorkById(req.params.id, req.filters));
    } catch (err) {
        next(err);
    }
};

// ! Coordinator-only: fetch the figures of a specific user
exports.getSummaryByUser = async (req, res, next) => {
    try {
        res.status(200).json({ summary: await worklogService.getSummary(req.params.id) });
    } catch (err) {
        next(err);
    }
};

// ! Delete a worklog entry by ID (own entry only, unless COORDINATOR)
exports.deleteWorklog = async (req, res, next) => {
    try {
        const { id } = req.params;
        await worklogService.deleteWorklog(id, req.user);
        res.status(200).json({ ok: true });
    } catch (err) {
        next(err);
    }
};

// ! Coordinator-only: approve or reject a worklog entry
exports.updateStatus = async (req, res, next) => {
    try {
        const { id } = req.params;
        const { status } = req.body;

        await worklogService.updateStatus(id, status);

        res.json({ ok: true });
    } catch (err) {
        next(err);
    }
};