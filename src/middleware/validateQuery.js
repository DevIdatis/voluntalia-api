// * Same as validate(), for the query string. The parsed values are left in
// req.filters: in Express 5 req.query is read-only.
module.exports = (schema) => (req, res, next) => {
  const result = schema.safeParse(req.query);

  if (!result.success) {
    const messages = result.error.issues.map(
      (issue) => `${issue.path.join('.') || 'query'}: ${issue.message}`
    );
    return res.status(400).json({ error: messages });
  }

  req.filters = result.data;
  next();
};
