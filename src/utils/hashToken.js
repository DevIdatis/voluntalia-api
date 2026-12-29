const crypto = require('crypto');

// * Only the hash of a token is stored: a leaked table cannot be used to log in
// or to reset passwords
module.exports = (token) => crypto.createHash('sha256').update(token).digest('hex');
