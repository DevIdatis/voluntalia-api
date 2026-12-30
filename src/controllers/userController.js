const userService = require("../services/userService");

// * Fetch a page of the list of users
exports.getAllUsers = async (req, res, next) => {
  try {
    return res.status(200).json(await userService.getAllUsers(req.filters));
  } catch (err) {
    next(err);
  }
};

// * Fetch the figures of all the users
exports.getSummary = async (_req, res, next) => {
  try {
    return res.status(200).json({ summary: await userService.getSummary() });
  } catch (err) {
    next(err);
  }
};

// * Update user by ID
exports.updateUser = async (req, res, next) => {
  try {
    const user = await userService.updateUser(req.params.id, req.body, req.user.sub);
    return res.status(200).json({ user });
  } catch (err) {
    next(err);
  }
};

// * Update the authenticated user's own profile
exports.updateMe = async (req, res, next) => {
  try {
    const user = await userService.updateUser(req.user.sub, req.body, req.user.sub);
    return res.status(200).json({ user });
  } catch (err) {
    next(err);
  }
};

// * Toggle user active status
exports.toggleUserStatus = async (req, res, next) => {
  try {
    const user = await userService.toggleUserStatus(req.params.id, req.user.sub);
    return res.status(200).json({ user });
  } catch (err) {
    next(err);
  }
};
