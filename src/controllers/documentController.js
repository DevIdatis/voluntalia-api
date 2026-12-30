const documentService = require("../services/documentService");
const { uploadDocumentSchema } = require("../validators/documentValidators");
const { BadRequestError } = require("../errors/errorTypes");
const matchesFileType = require("../utils/matchesFileType");
const fs = require("fs");
const path = require("path");
const http = require("http");
const https = require("https");

exports.getAllDocuments = async (req, res, next) => {
  try {
    res.status(200).json(await documentService.getAllDocuments(req.filters, req.user));
  } catch (err) {
    next(err);
  }
};

exports.getSummary = async (req, res, next) => {
  try {
    res.status(200).json({ summary: await documentService.getSummary(req.filters, req.user) });
  } catch (err) {
    next(err);
  }
};

// * The title chosen by the user, keeping the extension of the uploaded file
const buildFilename = (title, file) => {
  // Multer decodes the name as latin1, which breaks accents
  const original = Buffer.from(file.originalname, "latin1").toString("utf8");
  if (!title) return original;

  const extension = path.extname(original);
  return title.toLowerCase().endsWith(extension.toLowerCase()) ? title : title + extension;
};

// ! storage_path is an internal address and never reaches the client
const toPublic = (document) => {
  const { storage_path: _internal, ...publicFields } = document.toJSON();
  return publicFields;
};

// * Save uploaded file metadata and return the new document record
exports.saveDocument = async (req, res, next) => {
  try {
    // ! Ensure a valid file was uploaded
    if (!req.file) throw new BadRequestError("No file or invalid type");

    // Validated here because Multer must parse the form first
    const parsed = uploadDocumentSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      throw new BadRequestError(
        parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join(", ")
      );
    }
    if (!(await matchesFileType(req.file.path, req.file.mimetype))) {
      throw new BadRequestError("The file content does not match its type");
    }
    const { title, ...metadata } = parsed.data;

    // * Persist document info in DB
    const document = await documentService.saveDocument({
      ...metadata,
      filename: buildFilename(title, req.file),
      mimetype: req.file.mimetype,
      storage_path: documentService.changePath(req.file.path),
      size: req.file.size,
    }, req.user);
    res.status(201).json({ document: toPublic(document) });
  } catch (err) {
    // ! Clean up leftover file on failure
    if (req.file) {
      await fs.promises.unlink(req.file.path).catch((unlinkErr) =>
        console.error("Error deleting file after failure:", unlinkErr.message)
      );
    }
    next(err);
  }
};

// * Open the file from the uploads folder or, if it is not there, from the file server
const openFile = async (doc) => {
  const localPath = documentService.getLocalPath(doc);
  const stats = localPath && (await fs.promises.stat(localPath).catch(() => null));
  if (stats?.isFile()) return { stream: fs.createReadStream(localPath), size: stats.size };

  const fileUrl = new URL(doc.storage_path.replace(/\\/g, "/"));
  const client = fileUrl.protocol === "https:" ? https : http;

  return new Promise((resolve) => {
    client
      .get(fileUrl, { timeout: 10000 }, (remote) => {
        if (remote.statusCode !== 200) {
          remote.resume();
          return resolve(null);
        }
        resolve({ stream: remote, size: remote.headers["content-length"] });
      })
      .on("timeout", function onTimeout() {
        this.destroy(new Error("File server timeout"));
      })
      .on("error", (err) => {
        console.error("Error reading from the file server:", err.message);
        resolve(null);
      });
  });
};

// * Stream file download for an existing document (?preview=true does not count as a download)
exports.downloadDocument = async (req, res, next) => {
  try {
    const { id } = req.params;
    const doc = await documentService.downloadDocument(id, req.user);
    const file = await openFile(doc);
    if (!file) {
      return res.status(502).json({ error: "The file could not be retrieved from storage." });
    }

    // * Only count the download once we know the file will actually be served
    if (req.query.preview !== "true") {
      documentService
        .incrementDownloads(id)
        .catch((err) => console.error("Failed to increment downloads:", err));
    }

    res.attachment(doc.filename);
    res.set("Content-Type", doc.mimetype);
    res.set("X-Content-Type-Options", "nosniff");
    res.set("Access-Control-Expose-Headers", "Content-Disposition");
    if (file.size) res.set("Content-Length", file.size);

    file.stream.on("error", (err) => {
      console.error("Error while sending a document:", err.message);
      res.destroy();
    });
    res.on("close", () => file.stream.destroy());
    file.stream.pipe(res);
  } catch (err) {
    next(err);
  }
};

// * Fetch all document categories
exports.getCategories = async (req, res, next) => {
  try {
    const categories = await documentService.getCategories();
    res.status(200).json({ categories });
  } catch (err) {
    next(err);
  }
};

// * Fetch all document types
exports.getTypes = async (req, res, next) => {
  try {
    const types = await documentService.getTypes();
    res.status(200).json({ types });
  } catch (err) {
    next(err);
  }
};

// * Restrict a document or make it visible to every user
exports.updateDocument = async (req, res, next) => {
  try {
    const document = await documentService.setRestricted(req.params.id, req.body.restricted);
    res.status(200).json({ document: toPublic(document) });
  } catch (err) {
    next(err);
  }
};

exports.deleteDocument = async (req, res, next) => {
  try {
    await documentService.deleteDocument(req.params.id, req.user);
    res.json({ message: "resource delete" });
  } catch (err) {
    next(err);
  }
};
