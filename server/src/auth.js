'use strict';

/**
 * auth.js — مصادقة أدمن بسيطة عبر توكن مشترك.
 *
 * الأدوار: `user` (بلا توكن، الـ API العام للقراءة فقط) مقابل `admin`
 * (توكن صالح). لا توجد حسابات مستخدمين بعد — وصول الأدمن توكن مشترك
 * واحد من متغير البيئة ADMIN_TOKEN، يُرسل في ترويسة `x-admin-token`.
 *
 * المقارنة آمنة زمنياً: التوكن المقدَّم والتوكن المضبوط يُحوَّلان إلى
 * SHA-256 أولاً (حتى يمكن مقارنة توكنات بأطوال مختلفة في زمن ثابت)،
 * ثم يُقارنان بـ crypto.timingSafeEqual. قيمة التوكن لا تُسجَّل أبداً.
 *
 * ملاحظة: ADMIN_TOKEN غير مضبوط افتراضياً (adminConfigured=false) —
 * الدخول بالحسابات (Bearer) هو المسار الأساسي؛ توكن الأدمن احتياطي
 * للطوارئ فقط.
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
  if (a.length !== b.length) return false; // خلاصات SHA-256 متساوية الطول دائماً؛ دفاعي.
  return crypto.timingSafeEqual(a, b);
}

function isAdminRequest(req) {
  const presented = req.get('x-admin-token') || '';
  return tokensEqual(presented, getAdminToken());
}

/** وسيط Express: رفض بـ 401 ما لم يُرسل توكن أدمن صالح. */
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
