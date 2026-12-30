const { col, fn, Op } = require("sequelize");
const { ForbiddenError, NotFoundError } = require("../errors/errorTypes");
const { COORDINATOR, LEGAL } = require("../constants/roles");
const path = require("path");
require('dotenv').config();
const fs = require("fs").promises;
const { Document } = require("../models");
const { Category } = require("../models");
const { ResourceType } = require("../models");
const { findPage } = require("../utils/pagination");
const contains = require("../utils/contains");

// * Build the URL under which the file server exposes an uploaded file.
// Always forward slashes: it is a URL, not an OS path.
exports.changePath = (filePath) => {
  const filesPath = process.env.FILES_PATH;
  if (!filesPath) {
    throw new Error("FILES_PATH not defined in .env");
  }

  const relative = path.relative(process.env.PIVOT, filePath).replace(/\\/g, '/');
  return `${filesPath.replace(/\/+$/, '')}/${relative}`;
};

// * Path on disk of a stored document, or null if it is outside PIVOT
exports.getLocalPath = (document) => {
  if (!process.env.PIVOT) return null;

  // Normalize first: old records may contain backslashes
  const relative = document.storage_path.replace(/\\/g, '/').split('/files/')[1];
  if (!relative) return null;

  const root = path.resolve(process.env.PIVOT);
  const absolute = path.resolve(root, relative);
  return absolute.startsWith(root + path.sep) ? absolute : null;
};

const canSeeRestricted = (user) => user.role === COORDINATOR || user.role === LEGAL;

// ! Restricted documents are always left out for those who cannot see them,
// whatever they ask for: both conditions have to be met
const buildWhere = ({ search, category_id, resource_type_id, restricted }, requestingUser) => ({
  [Op.and]: [
    canSeeRestricted(requestingUser) ? {} : { restricted: false },
    restricted === undefined ? {} : { restricted },
    category_id ? { category_id } : {},
    resource_type_id ? { resource_type_id } : {},
    search
      ? { [Op.or]: ['filename', 'description', 'tags'].map((field) => ({ [field]: contains(search) })) }
      : {},
  ],
});

// * Newest first
exports.getAllDocuments = async ({ page, page_size, ...filters }, requestingUser) => {
  const { rows, pagination } = await findPage(Document, { page, page_size }, {
    where: buildWhere(filters, requestingUser),
    // ! storage_path is an internal address: clients download through the API
    attributes: { exclude: ['storage_path'] },
    order: [['created_at', 'DESC'], ['id', 'ASC']],
  });
  return { documents: rows, pagination };
};

// * Figures of the documents that match, by type
exports.getSummary = async (filters, requestingUser) => {
  const where = buildWhere(filters, requestingUser);
  const [restricted, downloads, groups] = await Promise.all([
    Document.count({ where: { [Op.and]: [where, { restricted: true }] } }),
    Document.sum('downloads', { where }),
    Document.findAll({
      attributes: ['resource_type_id', [fn('count', col('id')), 'total']],
      where,
      group: ['resource_type_id'],
      raw: true,
    }),
  ]);
  const by_type = groups.map((group) => ({ ...group, total: Number(group.total) }));
  return {
    total: by_type.reduce((sum, group) => sum + group.total, 0),
    restricted,
    downloads: Number(downloads || 0),
    by_type,
  };
};

// * LEGAL only uploads restricted documents, so it cannot publish one by mistake
const resolveRestricted = (restricted, requestingUser) => {
  if (requestingUser.role !== LEGAL) return restricted ?? false;
  if (restricted === false) throw new ForbiddenError('You can only upload restricted documents');
  return true;
};

// * Persist document metadata in the database
exports.saveDocument = async (fileToSave, requestingUser) => {
  return await Document.create({
    user_id: requestingUser.sub,
    filename: fileToSave.filename,
    mimetype: fileToSave.mimetype,
    storage_path: fileToSave.storage_path,
    category_id: fileToSave.category_id,
    type: fileToSave.type,
    resource_type_id: fileToSave.resource_type_id,
    size: fileToSave.size,
    description: fileToSave.description,
    format: fileToSave.format,
    tags: fileToSave.tags,
    restricted: resolveRestricted(fileToSave.restricted, requestingUser),
  });
};

// ? Retrieve document record by ID (file existence not checked here)
exports.downloadDocument = async (id, requestingUser) => {
  const doc = await Document.findByPk(id);
  // ! Same answer in both cases, so as not to reveal that a restricted document exists
  if (!doc || (doc.restricted && !canSeeRestricted(requestingUser))) {
    throw new NotFoundError('Document not found');
  }

  return doc;
};

// * COORDINATOR only: restrict a document or make it visible to every user
exports.setRestricted = async (id, restricted) => {
  const document = await Document.findByPk(id);
  if (!document) throw new NotFoundError('Document not found');
  return await document.update({ restricted });
};

// * Only called once the file has actually been served successfully
exports.incrementDownloads = async (id) => {
  await Document.increment('downloads', { where: { id } });
};

// * Fetch all document categories
exports.getCategories = async () => {
  const categories = await Category.findAll({
    attributes: ['id', 'name'],
    order: [['name', 'ASC']],
  });
  return categories;
};
// * Fetch all document types (distinct values from documents table)
exports.getTypes = async () => {
  const types = await ResourceType.findAll({
    attributes: ['id', 'name'],
    order: [['name', 'ASC']],
  });
  return types;
}

// * Delete document by ID (LEGAL: only the restricted ones it uploaded)
exports.deleteDocument = async (id, requestingUser) => {
  const document = await Document.findByPk(id);
  if (!document) {
    throw new NotFoundError("Document not found");
  }
  const isOwnRestricted = document.restricted && document.user_id === requestingUser.sub;
  if (requestingUser.role !== COORDINATOR && !isOwnRestricted) {
    throw new ForbiddenError("You can only delete restricted documents you uploaded");
  }
  const localPath = exports.getLocalPath(document);

  try {
    if (localPath) await fs.unlink(localPath);
  } catch (err) {
    // * If the file is already gone, still let the DB record be cleaned up
    if (err.code !== 'ENOENT') throw err;
  }

  await document.destroy();
};