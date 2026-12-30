// * Dates are stored without time, so they are compared as local YYYY-MM-DD strings
const toDateOnly = (date) =>
  [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');

exports.today = () => toDateOnly(new Date());

// * First day of the current month, and of the next one
exports.currentMonth = () => {
  const now = new Date();
  return {
    start: toDateOnly(new Date(now.getFullYear(), now.getMonth(), 1)),
    end: toDateOnly(new Date(now.getFullYear(), now.getMonth() + 1, 1)),
  };
};
