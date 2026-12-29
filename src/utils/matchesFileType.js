const fs = require('fs').promises;

const startsWith = (...bytes) => (head) => head.subarray(0, bytes.length).equals(Buffer.from(bytes));
const isZip = startsWith(0x50, 0x4b, 0x03, 0x04);
const isOle = startsWith(0xd0, 0xcf, 0x11, 0xe0);
// Password-protected Office files use the old container
const isOffice = (head) => isZip(head) || isOle(head);
const isUtf16 = (head) => startsWith(0xff, 0xfe)(head) || startsWith(0xfe, 0xff)(head);

const CHECKS = {
  'application/pdf': (head) => head.includes('%PDF-'),
  'application/msword': isOle,
  'application/vnd.ms-excel': isOle,
  'application/vnd.ms-powerpoint': isOle,
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': isOffice,
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': isOffice,
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': isOffice,
  'image/png': startsWith(0x89, 0x50, 0x4e, 0x47),
  'image/jpeg': startsWith(0xff, 0xd8, 0xff),
  'image/webp': (head) => head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WEBP',
  'text/plain': (head) => isUtf16(head) || !head.includes(0),
};

// * The type sent by the client is only a claim: compare it with the first bytes
module.exports = async (filePath, mimetype) => {
  const file = await fs.open(filePath);
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(1024), 0, 1024, 0);
    return Boolean(CHECKS[mimetype]?.(buffer.subarray(0, bytesRead)));
  } finally {
    await file.close();
  }
};
