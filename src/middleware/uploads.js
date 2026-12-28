const multer = require('multer');
const path   = require('path');
const fs = require('fs');
require('dotenv').config();
const { BadRequestError } = require('../errors/errorTypes');


// * Only accept common document/image types used for volunteer resources
const EXTENSION_BY_MIME_TYPE = {
  'application/pdf': '.pdf',
  'application/msword': '.doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/vnd.ms-excel': '.xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'application/vnd.ms-powerpoint': '.ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx',
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'text/plain': '.txt',
};

// Configuring Multer for local file storage
// -- Export ready-to-use middleware for Express routes
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadPath = process.env.PIVOT;
    if (!uploadPath) {
      return cb(new Error('PIVOT not defined in .env'));
    }
    // ! A single folder name: anything else could write outside PIVOT
    const sub = req.query.folder || 'misc';
    if (typeof sub !== 'string' || !/^[\w-]{1,64}$/.test(sub)) {
      return cb(new BadRequestError('Invalid folder name'));
    }
    const fullPath = path.join(uploadPath, sub);
    fs.mkdirSync(fullPath, {recursive: true}); // * Automatically create the `uploads` folder if it does not exist
    cb(null, fullPath);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9); // * Rename each file with a unique suffix to avoid collisions.
    // * The extension comes from the accepted type, never from the client's file name
    cb(null, uniqueSuffix + EXTENSION_BY_MIME_TYPE[file.mimetype]);
  }
});

const MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024; // 20 MB

const fileFilter = (req, file, cb) => {
  if (!Object.hasOwn(EXTENSION_BY_MIME_TYPE, file.mimetype)) {
    return cb(new BadRequestError(`Unsupported file type: ${file.mimetype}`));
  }
  cb(null, true);
};

module.exports = multer({
  storage,
  fileFilter,
  limits: { fileSize: MAX_FILE_SIZE_BYTES },
});