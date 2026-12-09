'use strict';

/**
 * accounts.js — حسابات المستخدمين، والدعوات، وموافقات الأدمن.
 *
 * الحسابات:
 *   POST /api/auth/register — { name, email, password (6 أحرف فأكثر), inviteCode }.
 *     كود الدعوة مطلوب ويُستخدم مرة واحدة. أول مستخدم مسجَّل يصبح
 *     أدمن (دور 'admin'، حالة 'approved')؛ الباقون يبدؤون بحالة
 *     'pending' حتى يوافق عليهم أدمن.
 *   POST /api/auth/login    — { email, password }. يعيد توكن Bearer
 *     عشوائياً (يُخزَّن hash SHA-256 منه فقط). يحدّث ستريك الدخول
 *     اليومي (+1 إن كان أمس، يعيد إلى 1 بعد فجوة، بلا تغيير إن دخل
 *     اليوم أصلاً) ويعلّم مهمة الدخول اليومية منجزة.
 *   GET  /api/auth/me       — الملف العام للمستخدم المسجَّل.
 *   POST /api/auth/logout   — إبطال التوكن الحالي.
 *
 * الدعوات (أدمن الموقع فقط — مستخدم بدور 'admin'، أو x-admin-token صالح):
 *   POST   /api/admin/invites          — إنشاء كود (8 أحرف، بلا انتهاء).
 *     الجسم { role: 'user' | 'assistant-admin' }: كود 'assistant-admin'
 *     يسجّل أدمن مساعداً موافَقاً فوراً بكل الصلاحيات الأربع ON.
 *   GET    /api/admin/invites          — سرد الأكواد + الدور + usedBy + createdAt.
 *   DELETE /api/admin/invites/:code    — حذف كود.
 *
 * الموافقات (المشرفون: الأدمن + الأدمن المساعدون بالصلاحية):
 *   GET  /api/admin/users              — سرد المستخدمين + الحالة.
 *   POST /api/admin/users/:id/approve  — الحالة -> approved.
 *   POST /api/admin/users/:id/reject   — الحالة -> rejected.
 *
 * صلاحيات الأدمن المساعد (الأدمن الرئيسي وحده يغيّرها):
 *   GET  /api/admin/permissions        — قائمة الصلاحيات الأربع.
 *   POST /api/admin/users/:id/permissions — ضبط مفاتيح مساعد واحد.
 *
 * كلمات المرور hashes bcrypt؛ توكنات Bearer سلاسل hex عشوائية 32 بايت،
 * تُخزَّن hash SHA-256 فقط. كائنات المستخدم العامة لا تحوي أبداً
 * passwordHash ولا hashes التوكنات.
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

/** إرفاق req.user عند إرسال توكن Bearer صالح (أي حالة). */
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

/** مثل requireUser، لكن الحساب يجب أن يكون موافَقاً عليه من أدمن. */
function requireApprovedUser(req, res, next) {
  requireUser(req, res, () => {
    if (req.user.status !== 'approved') {
      return res.status(403).json({ error: 'Your account is waiting for admin approval.' });
    }
    return next();
  });
}

/**
 * أدمن الموقع: إما مستخدم مسجَّل بدور 'admin'، أو x-admin-token صالح.
 * يضبط req.user عند وجود توكن Bearer.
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
 * مشرف: الأدمن الرئيسي، أو أدمن مساعد (دور 'assistant-admin')، أو
 * x-admin-token صالح. الأدمن المساعد يمكنه الموافقة على المستخدمين
 * ورقابة الشات، لكن لا ينشئ دعوات ولا يدير الأدوار — الأدمن الرئيسي
 * وحده يفعل ذلك.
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
 * صلاحيات الأدمن المساعد. الأدمن الرئيسي يحصل على كل صلاحية ضمناً.
 * الأدمن المساعد يبدأ بكل الصلاحيات ON، والأدمن الرئيسي يمكنه إيقاف/
 * تشغيل كل واحدة لكل مساعد (انظر مسارات /api/admin/users/:id/permissions).
 *
 *   invites      — إنشاء/حذف أكواد دعوة
 *   approveUsers — الموافقة على/رفض حسابات جديدة
 *   moderateChat — حذف رسائل الشات، الموافقة على/رفض الصور المرفوعة
 *   manageBooks  — تشغيل مزامنة Drive، تعديل بيانات الكتب (أوفررايدز)
 */
const PERMISSIONS = ['invites', 'approveUsers', 'moderateChat', 'manageBooks'];

function defaultPermissions() {
  const out = {};
  for (const p of PERMISSIONS) out[p] = true;
  return out;
}

/** الصلاحيات الفعلية لمستخدم (الأدمن الرئيسي: كل شيء ON). */
function effectivePermissions(user) {
  if (!user) return {};
  if (user.role === 'admin') return defaultPermissions();
  const stored = user.permissions && typeof user.permissions === 'object' ? user.permissions : {};
  const out = {};
  for (const p of PERMISSIONS) out[p] = stored[p] !== false; // المفقود = ON (توافقية رجعية).
  return out;
}

function hasPermission(user, perm) {
  return Boolean(effectivePermissions(user)[perm]);
}

/**
 * اشتراط صلاحية واحدة: يمر الأدمن الرئيسي، أو x-admin-token صالح،
 * أو أدمن مساعد موافَق عليه وصلاحيته ON.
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

// --- المصادقة ---------------------------------------------------------------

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
    // أول مستخدم يمهّد المكتبة: لا دعوة موجودة بعد، فيسجّل بلا دعوة
    // ويصبح الأدمن.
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
    // دعوة الأدمن المساعد موثوقة مسبقاً من الأدمن الذي أنشأها:
    // الحساب موافَق فوراً. الدعوة العادية تنتظر الموافقة.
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

    // ستريك الدخول اليومي.
    const today = todayStr();
    if (user.lastLoginDate === today) {
      // نفس اليوم: الستريك بلا تغيير.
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

// --- الدعوات (أدمن الموقع) ---------------------------------------------------

router.post('/api/admin/invites', requirePermission('invites'), (req, res) => {
  const data = req.appData;
  // الدور: 'user' (دعوة قارئ) أو 'assistant-admin' (دعوة أدمن مساعد).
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

// --- موافقات المستخدمين (المشرفون: الأدمن + الأدمن المساعدون بالصلاحية) ------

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

// --- صلاحيات الأدمن المساعد (الأدمن الرئيسي فقط) -----------------------------
// GET قائمة الصلاحيات؛ POST لضبطها: الجسم
// { permissions: { invites, approveUsers, moderateChat, manageBooks } }
// كل واحدة true/false. المفاتيح للأدمن المساعد فقط؛ الأدمن الرئيسي
// يحصل على كل شيء دائماً.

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
