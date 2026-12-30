const userService = require("../services/userService");

// * Fetch list of all users
exports.getAllUsers = async (req, res, next) => {
  try {
    const users = await userService.getAllUsers();
    return res.status(200).json({ users });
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
