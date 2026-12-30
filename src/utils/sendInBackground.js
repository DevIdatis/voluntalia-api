// * Emails are sent after responding: a slow or failing provider must not
// affect the request, nor reveal by its timing whether an account exists.
module.exports = (label, userId, send) => {
  setImmediate(async () => {
    try {
      await send();
    } catch (err) {
      console.error(`Failed to send ${label} email:`, { userId, error: err.message });
    }
  });
};
