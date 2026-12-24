'use strict';

const crypto = require('node:crypto');

// Signed table tokens: HMAC(secret, "table:<n>"). A guest who edits ?table=
// in the URL cannot produce a valid token for another table.
function makeTableSigner(secret) {
  if (!secret || secret.length < 16) {
    throw new Error('TABLE_TOKEN_SECRET must be at least 16 characters');
  }

  function sign(table) {
    return crypto
      .createHmac('sha256', secret)
      .update(`table:${table}`)
      .digest('base64url')
      .slice(0, 22);
  }

  function verify(table, token) {
    if (typeof token !== 'string' || token.length === 0) return false;
    const expected = Buffer.from(sign(table));
    const given = Buffer.from(token);
    return given.length === expected.length && crypto.timingSafeEqual(given, expected);
  }

  return { sign, verify };
}

// Constant-time string comparison for the reception PIN.
function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

module.exports = { makeTableSigner, safeEqual };
