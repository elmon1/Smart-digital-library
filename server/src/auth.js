'use strict';

/**
 * auth.js — simple admin authentication.
 *
 * Roles: `user` (no token, read-only public API) vs `admin` (valid token).
 * There are no user accounts yet — admin access is a single shared token
 * from the ADMIN_TOKEN env var, sent as the `x-admin-token` header.
 *
 * The comparison is timing-safe: both the presented token and the
 * configured token are SHA-256 hashed first (so tokens of different
 * lengths can still be compared in constant time), then compared with
 * crypto.timingSafeEqual. The token value is never logged.
 */
const crypto = require('crypto');

function getAdminToken() {
  return process.env.ADMIN_TOKEN || '';
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token), 'utf8').digest();
}

function tokensEqual(presented, expected) {
  if (!presented || !expected) return false;
  const a = hashToken(presented);
  const b = hashToken(expected);
  if (a.length !== b.length) return false; // SHA-256 digests are always equal length; defensive.
  return crypto.timingSafeEqual(a, b);
}

function isAdminRequest(req) {
  const presented = req.get('x-admin-token') || '';
  return tokensEqual(presented, getAdminToken());
}

/** Express middleware: reject with 401 unless a valid admin token is sent. */
function requireAdmin(req, res, next) {
  if (!getAdminToken()) {
    return res.status(503).json({
      error: 'Admin access is not configured on this server (ADMIN_TOKEN is missing).',
    });
  }
  if (!isAdminRequest(req)) {
    return res.status(401).json({ error: 'Admin token missing or invalid.' });
  }
  req.role = 'admin';
  return next();
}

module.exports = { requireAdmin, isAdminRequest, getAdminToken };
