const express = require('express');
const { requireAuth, authorizeRoles } = require('../middleware/auth');
const upload = require('../middleware/uploads');
const { saveDocument, downloadDocument, getCategories, getTypes, getAllDocuments, getSummary, updateDocument, deleteDocument } = require('../controllers/documentController');
const roles = require('../constants/roles');
const uuidParam = require('../middleware/uuidParam');
const validate = require('../middleware/validate');
const validateQuery = require('../middleware/validateQuery');
const { documentsSchema, documentsSummarySchema } = require('../validators/listValidators');
const { updateDocumentSchema } = require('../validators/documentValidators');

const router = express.Router();
router.param('id', uuidParam);

// * Restricted documents are only listed for COORDINATOR and LEGAL
router.get('/', requireAuth, validateQuery(documentsSchema), getAllDocuments);
router.get('/summary', requireAuth, validateQuery(documentsSummarySchema), getSummary);
// * Upload and persist a single document (LEGAL: always restricted)
// * With query param `folder` to specify a subfolder within the uploads directory
router.post('/upload',
  requireAuth,
  authorizeRoles(roles.COORDINATOR, roles.LEGAL),
  upload.single('file'),
  saveDocument
);

// * Download an existing document by ID
router.get('/:id/download', requireAuth, downloadDocument);

// /* Fetch document categories and types (authenticated users only)
router.get('/categories', requireAuth, getCategories);
router.get('/types', requireAuth, getTypes);  

// ! Coordinator-only: change who can see a document
router.patch('/:id', requireAuth, authorizeRoles(roles.COORDINATOR), validate(updateDocumentSchema), updateDocument);

// ! Delete a document (LEGAL: only the restricted ones it uploaded)
router.delete('/:id', requireAuth, authorizeRoles(roles.COORDINATOR, roles.LEGAL), deleteDocument);

module.exports = router;