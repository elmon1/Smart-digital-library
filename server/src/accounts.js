'use strict';

/**
 * accounts.js — user accounts, invites, and admin approvals.
 *
 * Accounts:
 *   POST /api/auth/register — { name, email, password (min 6), inviteCode }.
 *     An invite code is required and single-use. The very first registered
 *     user becomes admin (role 'admin', status 'approved'); everyone else
 *     starts as status 'pending' until an admin approves them.
 *   POST /api/auth/login    — { email, password }. Returns a random Bearer
 *     token (only its SHA-256 hash is stored). Updates the daily login
 *     streak (+1 if yesterday, reset to 1 after a gap, unchanged if the
 *     user already logged in today) and marks today's "login" task done.
 *   GET  /api/auth/me       — the logged-in user's public profile.
 *   POST /api/auth/logout   — invalidates the current token.
 *
 * Invites (site admin only — a user with role 'admin', or a valid
 * x-admin-token):
 *   POST   /api/admin/invites          — create a code (8 chars, no expiry,
 *     unlimited: the admin can create as many as they want). Body
 *     { role: 'user' | 'assistant-admin' }: an 'assistant-admin' code
 *     registers an assistant admin who is approved immediately and can
 *     approve users + moderate the chat, but cannot create invites.
 *   GET    /api/admin/invites          — list codes + role + usedBy + createdAt.
 *   DELETE /api/admin/invites/:code    — delete a code.
 *
 * Approvals (moderators: admin + assistant admins):
 *   GET  /api/admin/users              — list users + status.
 *   POST /api/admin/users/:id/approve  — status -> approved.
 *   POST /api/admin/users/:id/reject   — status -> rejected.
 *
 * Passwords are bcrypt hashes; Bearer tokens are random 32-byte hex
 * strings, stored only as SHA-256 hashes. Public user objects never
 * include passwordHash or token hashes.
 */
const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const { readAppData, writeAppData, nextId, todayStr, yesterdayStr } = require('./appdata');
const { isAdminRequest } = require('./auth');

const router = express.Router();

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function publicUser(user) {
  if (!user) return null;
  const out = {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    status: user.status,
    createdAt: user.createdAt,
    streak: user.streak || 0,
    points: user.points || 0,
    lastLoginDate: user.lastLoginDate || null,
  };
  if (user.role === 'assistant-admin') out.permissions = effectivePermissions(user);
  return out;
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token), 'utf8').digest('hex');
}

function randomToken() {
  return crypto.randomBytes(32).toString('hex');
}

function newInviteCode(data) {
  let code;
  do {
    code = Array.from({ length: 8 }, () =>
      INVITE_ALPHABET[Math.floor(Math.random() * INVITE_ALPHABET.length)],
    ).join('');
  } while (data.invites.some((i) => i.code === code));
  return code;
}

function findUserByToken(data, token) {
  if (!token) return null;
  const digest = hashToken(token);
  const session = (data.sessions || []).find((s) => s.tokenHash === digest);
  if (!session) return null;
  return data.users.find((u) => u.id === session.userId) || null;
}

/** Attach req.user when a valid Bearer token is sent (any status). */
function requireUser(req, res, next) {
  const header = req.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  const data = readAppData();
  const user = findUserByToken(data, token);
  if (!user) return res.status(401).json({ error: 'Not signed in. Please log in first.' });
  req.user = user;
  req.appData = data;
  return next();
}

/** Like requireUser, but the account must be approved by an admin. */
function requireApprovedUser(req, res, next) {
  requireUser(req, res, () => {
    if (req.user.status !== 'approved') {
      return res.status(403).json({ error: 'Your account is waiting for admin approval.' });
    }
    return next();
  });
}

/**
 * Site admin: either a logged-in user with role 'admin', or a valid
 * x-admin-token (the shared ADMIN_TOKEN env var, see auth.js).
 * Sets req.user when a Bearer token is present.
 */
function requireSiteAdmin(req, res, next) {
  const header = req.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  const data = readAppData();
  const user = findUserByToken(data, token);
  if (user && user.role === 'admin' && user.status === 'approved') {
    req.user = user;
    req.appData = data;
    return next();
  }
  if (isAdminRequest(req)) {
    req.appData = data;
    return next();
  }
  return res.status(403).json({ error: 'Admin access required.' });
}

/**
 * Moderator: the main admin, an assistant admin (role 'assistant-admin'),
 * or a valid x-admin-token. Assistant admins can approve users and
 * moderate the chat, but cannot create invites or manage roles — only
 * the main admin can do that.
 */
function requireModerator(req, res, next) {
  const header = req.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  const data = readAppData();
  const user = findUserByToken(data, token);
  if (
    user &&
    (user.role === 'admin' || user.role === 'assistant-admin') &&
    user.status === 'approved'
  ) {
    req.user = user;
    req.appData = data;
    return next();
  }
  if (isAdminRequest(req)) {
    req.appData = data;
    return next();
  }
  return res.status(403).json({ error: 'Moderator access required.' });
}

/**
 * Permissions for assistant admins. The main admin gets every permission
 * implicitly. An assistant admin starts with ALL permissions on, and the
 * main admin can switch each one off/on per assistant (see the
 * /api/admin/users/:id/permissions endpoints below).
 *
 *   invites      — create/delete invite codes
 *   approveUsers — approve/reject new accounts
 *   moderateChat — delete chat messages, approve/reject uploaded images
 *   manageBooks  — run a Drive sync, edit book data (overrides)
 */
const PERMISSIONS = ['invites', 'approveUsers', 'moderateChat', 'manageBooks'];

function defaultPermissions() {
  const out = {};
  for (const p of PERMISSIONS) out[p] = true;
  return out;
}

/** Effective permissions of a user (main admin: everything on). */
function effectivePermissions(user) {
  if (!user) return {};
  if (user.role === 'admin') return defaultPermissions();
  const stored = user.permissions && typeof user.permissions === 'object' ? user.permissions : {};
  const out = {};
  for (const p of PERMISSIONS) out[p] = stored[p] !== false; // Missing = on (back-compat).
  return out;
}

function hasPermission(user, perm) {
  return Boolean(effectivePermissions(user)[perm]);
}

/**
 * Require one permission: passes for the main admin, a valid
 * x-admin-token, or an approved assistant admin whose permission is on.
 */
function requirePermission(perm) {
  return (req, res, next) => {
    const header = req.get('authorization') || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    const data = readAppData();
    const user = findUserByToken(data, token);
    if (user && user.status === 'approved' && user.role === 'admin') {
      req.user = user;
      req.appData = data;
      return next();
    }
    if (user && user.status === 'approved' && user.role === 'assistant-admin') {
      if (hasPermission(user, perm)) {
        req.user = user;
        req.appData = data;
        return next();
      }
      return res.status(403).json({ error: 'This permission is switched off for your account.' });
    }
    if (isAdminRequest(req)) {
      req.appData = data;
      return next();
    }
    return res.status(403).json({ error: 'Permission required.' });
  };
}

function markLoginTask(data, userId) {
  const today = todayStr();
  data.tasks[userId] = data.tasks[userId] || {};
  data.tasks[userId][today] = data.tasks[userId][today] || { progress: {} };
  data.tasks[userId][today].login = { completed: true, at: new Date().toISOString() };
}

// --- Auth -----------------------------------------------------------------

router.post('/api/auth/register', async (req, res, next) => {
  try {
    const { name, email, password, inviteCode } = req.body || {};
    const cleanName = String(name || '').trim().slice(0, 100);
    const cleanEmail = String(email || '').trim().toLowerCase();
    const code = String(inviteCode || '').trim().toUpperCase();
    if (!cleanName) return res.status(400).json({ error: 'Field "name" is required.' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'A valid email address is required.' });
    }
    if (!password || String(password).length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }
    const data = readAppData();
    const isFirstUser = data.users.length === 0;
    // The very first user bootstraps the library: no invite exists yet,
    // so they register without one and become the admin.
    let invite = null;
    if (!isFirstUser) {
      if (!code) return res.status(400).json({ error: 'An invite code is required to register.' });
      invite = data.invites.find((i) => i.code === code);
      if (!invite) return res.status(400).json({ error: 'Invite code not found.' });
      if (invite.usedBy) return res.status(400).json({ error: 'This invite code was already used.' });
    }
    if (data.users.some((u) => u.email === cleanEmail)) {
      return res.status(400).json({ error: 'An account with this email already exists.' });
    }

    const passwordHash = await bcrypt.hash(String(password), 10);
    // An assistant-admin invite is pre-trusted by the admin who made it:
    // the account is approved immediately. A normal invite still waits
    // for approval.
    const inviteRole = invite && invite.role === 'assistant-admin' ? 'assistant-admin' : 'user';
    const user = {
      id: nextId(data, 'user', 'u'),
      name: cleanName,
      email: cleanEmail,
      passwordHash,
      role: isFirstUser ? 'admin' : inviteRole,
      status: isFirstUser || inviteRole === 'assistant-admin' ? 'approved' : 'pending',
      createdAt: new Date().toISOString(),
      streak: 0,
      lastLoginDate: null,
      points: 0,
      permissions: inviteRole === 'assistant-admin' ? defaultPermissions() : undefined,
    };
    data.users.push(user);
    if (invite) {
      invite.usedBy = user.id;
      invite.usedAt = user.createdAt;
    }
    writeAppData(data);
    return res.status(201).json({
      user: publicUser(user),
      message: isFirstUser
        ? 'Welcome — you are the first user, so this account is the admin account.'
        : inviteRole === 'assistant-admin'
          ? 'Welcome — this is an assistant-admin account, approved immediately by the admin who invited you.'
          : 'Account created. It is waiting for admin approval before you can sign in.',
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/api/auth/login', async (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    const data = readAppData();
    const user = data.users.find((u) => u.email === cleanEmail);
    if (!user) return res.status(401).json({ error: 'Wrong email or password.' });
    const ok = await bcrypt.compare(String(password || ''), user.passwordHash);
    if (!ok) return res.status(401).json({ error: 'Wrong email or password.' });
    if (user.status === 'pending') {
      return res.status(403).json({ error: 'Your account is waiting for admin approval.' });
    }
    if (user.status === 'rejected') {
      return res.status(403).json({ error: 'This account was rejected by an admin.' });
    }

    // Daily login streak.
    const today = todayStr();
    if (user.lastLoginDate === today) {
      // Same day: streak unchanged.
    } else if (user.lastLoginDate === yesterdayStr()) {
      user.streak = (user.streak || 0) + 1;
    } else {
      user.streak = 1;
    }
    user.lastLoginDate = today;
    markLoginTask(data, user.id);

    const token = randomToken();
    data.sessions.push({ tokenHash: hashToken(token), userId: user.id, createdAt: new Date().toISOString() });
    writeAppData(data);
    return res.json({ token, user: publicUser(user) });
  } catch (err) {
    return next(err);
  }
});

router.get('/api/auth/me', requireUser, (req, res) => {
  res.json({ user: publicUser(req.user) });
});

router.post('/api/auth/logout', requireUser, (req, res) => {
  const header = req.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  const data = req.appData;
  data.sessions = (data.sessions || []).filter((s) => s.tokenHash !== hashToken(token));
  writeAppData(data);
  return res.json({ ok: true });
});

// --- Invites (site admin) ---------------------------------------------------

router.post('/api/admin/invites', requirePermission('invites'), (req, res) => {
  const data = req.appData;
  // role: 'user' (reader invite) or 'assistant-admin' (assistant admin
  // invite). Only the main admin can create invites.
  const role = req.body && req.body.role === 'assistant-admin' ? 'assistant-admin' : 'user';
  const invite = {
    code: newInviteCode(data),
    role,
    createdBy: (req.user && req.user.id) || 'admin-token',
    createdAt: new Date().toISOString(),
    usedBy: null,
    usedAt: null,
  };
  data.invites.push(invite);
  writeAppData(data);
  return res.status(201).json(invite);
});

router.get('/api/admin/invites', requirePermission('invites'), (req, res) => {
  const data = req.appData;
  return res.json([...(data.invites || [])].reverse());
});

router.delete('/api/admin/invites/:code', requirePermission('invites'), (req, res) => {
  const data = req.appData;
  const code = String(req.params.code || '').trim().toUpperCase();
  const before = (data.invites || []).length;
  data.invites = (data.invites || []).filter((i) => i.code !== code);
  if (data.invites.length === before) {
    return res.status(404).json({ error: 'Invite code not found.' });
  }
  writeAppData(data);
  return res.json({ ok: true, deleted: code });
});

// --- User approvals (moderators: admin + assistant admins with the permission) ---------------

router.get('/api/admin/users', requirePermission('approveUsers'), (req, res) => {
  return res.json((req.appData.users || []).map(publicUser));
});

router.post('/api/admin/users/:id/approve', requirePermission('approveUsers'), (req, res) => {
  const data = req.appData;
  const user = data.users.find((u) => String(u.id) === String(req.params.id));
  if (!user) return res.status(404).json({ error: 'User not found.' });
  user.status = 'approved';
  writeAppData(data);
  return res.json({ user: publicUser(user) });
});

router.post('/api/admin/users/:id/reject', requirePermission('approveUsers'), (req, res) => {
  const data = req.appData;
  const user = data.users.find((u) => String(u.id) === String(req.params.id));
  if (!user) return res.status(404).json({ error: 'User not found.' });
  user.status = 'rejected';
  writeAppData(data);
  return res.json({ user: publicUser(user) });
});

// --- Assistant-admin permissions (main admin only) -----------------------
// GET the permission list + one assistant's current switches; POST to set
// them: body { permissions: { invites, approveUsers, moderateChat,
// manageBooks } } — each true/false. Only assistant-admin accounts can
// have switches; the main admin always has everything.

router.get('/api/admin/permissions', requireSiteAdmin, (req, res) => {
  return res.json({ permissions: PERMISSIONS });
});

router.post('/api/admin/users/:id/permissions', requireSiteAdmin, (req, res) => {
  const data = req.appData;
  const user = data.users.find((u) => String(u.id) === String(req.params.id));
  if (!user) return res.status(404).json({ error: 'User not found.' });
  if (user.role !== 'assistant-admin') {
    return res.status(400).json({ error: 'Permissions can only be set for assistant admins.' });
  }
  const patch = (req.body && req.body.permissions) || {};
  const next = effectivePermissions(user);
  for (const p of PERMISSIONS) {
    if (typeof patch[p] === 'boolean') next[p] = patch[p];
  }
  user.permissions = next;
  writeAppData(data);
  return res.json({ user: publicUser(user) });
});

module.exports = router;
module.exports.requireUser = requireUser;
module.exports.requireApprovedUser = requireApprovedUser;
module.exports.requireSiteAdmin = requireSiteAdmin;
module.exports.requireModerator = requireModerator;
module.exports.requirePermission = requirePermission;
module.exports.PERMISSIONS = PERMISSIONS;
module.exports.publicUser = publicUser;
