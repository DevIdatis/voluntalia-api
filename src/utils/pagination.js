// * Runs a query one page at a time. A page past the end (e.g. after deleting its
// last entry) returns the last one, so the client never gets stuck on an empty page.
// `where` may only refer to `countInclude` associations.
exports.findPage = async (model, { page, page_size }, { countInclude, ...options }) => {
  const total = await model.count({ where: options.where, include: countInclude });
  const total_pages = Math.max(1, Math.ceil(total / page_size));
  const current = Math.min(page, total_pages);

  const rows = await model.findAll({
    ...options,
    limit: page_size,
    offset: (current - 1) * page_size,
  });

  return { rows, pagination: { page: current, page_size, total, total_pages } };
};
