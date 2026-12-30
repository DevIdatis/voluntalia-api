const DAY_MS = 24 * 60 * 60 * 1000;

// * Weeks run from Monday to Sunday. Dates are YYYY-MM-DD, read as UTC so the server time zone does not matter
const addDays = (date, days) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

exports.weekStartOf = (date) => {
  const daysSinceMonday = (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
  return addDays(date, -daysSinceMonday);
};

exports.weekEndOf = (date) => addDays(exports.weekStartOf(date), 6);

// * The new week starts up to 14 hours earlier in other time zones: nobody is rejected on their Monday
exports.currentWeekStart = (now = Date.now()) =>
  exports.weekStartOf(new Date(now + 14 * 60 * 60 * 1000).toISOString().slice(0, 10));
