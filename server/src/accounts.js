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
 *     unlimited: the admin can create as many as they want).
 *   GET    /api/admin/invites          — list codes + usedBy + createdAt.
 *   DELETE /api/admin/invites/:code    — delete a code.
 *
 * Approvals (site admin only):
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
  return {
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
    const user = {
      id: nextId(data, 'user', 'u'),
      name: cleanName,
      email: cleanEmail,
      passwordHash,
      role: isFirstUser ? 'admin' : 'user',
      status: isFirstUser ? 'approved' : 'pending',
      createdAt: new Date().toISOString(),
      streak: 0,
      lastLoginDate: null,
      points: 0,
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

router.post('/api/admin/invites', requireSiteAdmin, (req, res) => {
  const data = req.appData;
  const invite = {
    code: newInviteCode(data),
    createdBy: (req.user && req.user.id) || 'admin-token',
    createdAt: new Date().toISOString(),
    usedBy: null,
    usedAt: null,
  };
  data.invites.push(invite);
  writeAppData(data);
  return res.status(201).json(invite);
});

router.get('/api/admin/invites', requireSiteAdmin, (req, res) => {
  const data = req.appData;
  return res.json([...(data.invites || [])].reverse());
});

router.delete('/api/admin/invites/:code', requireSiteAdmin, (req, res) => {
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

// --- User approvals (site admin) --------------------------------------------

router.get('/api/admin/users', requireSiteAdmin, (req, res) => {
  return res.json((req.appData.users || []).map(publicUser));
});

router.post('/api/admin/users/:id/approve', requireSiteAdmin, (req, res) => {
  const data = req.appData;
  const user = data.users.find((u) => String(u.id) === String(req.params.id));
  if (!user) return res.status(404).json({ error: 'User not found.' });
  user.status = 'approved';
  writeAppData(data);
  return res.json({ user: publicUser(user) });
});

router.post('/api/admin/users/:id/reject', requireSiteAdmin, (req, res) => {
  const data = req.appData;
  const user = data.users.find((u) => String(u.id) === String(req.params.id));
  if (!user) return res.status(404).json({ error: 'User not found.' });
  user.status = 'rejected';
  writeAppData(data);
  return res.json({ user: publicUser(user) });
});

module.exports = router;
module.exports.requireUser = requireUser;
module.exports.requireApprovedUser = requireApprovedUser;
module.exports.requireSiteAdmin = requireSiteAdmin;
module.exports.publicUser = publicUser;
