const { z } = require('zod');
const { uuid } = require('./common');

const optionalText = (max = 255) => z.string().trim().max(max).optional();
// * Multipart forms send empty strings for unselected fields
const optionalUuid = z.preprocess((value) => value || undefined, uuid.optional());

const isJsonStringArray = (value) => {
  if (!value) return true;
  try {
    const tags = JSON.parse(value);
    return Array.isArray(tags) && tags.every((tag) => typeof tag === 'string');
  } catch {
    return false;
  }
};

exports.uploadDocumentSchema = z.object({
  title: optionalText(200),
  description: optionalText(),
  type: z.string().trim().min(1).max(50).default('document'),
  format: optionalText(20),
  category_id: optionalUuid,
  resource_type_id: optionalUuid,
  tags: z
    .string()
    .max(255, 'tags are too long')
    .refine(isJsonStringArray, 'must be a JSON array of strings')
    .optional(),
  // * Multipart forms only carry text
  restricted: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
});

exports.updateDocumentSchema = z.object({ restricted: z.boolean() });
