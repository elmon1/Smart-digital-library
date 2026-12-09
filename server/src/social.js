'use strict';

/**
 * social.js — غرفة شات المكتبة.
 *
 * قواعد (وضعها مالك المكتبة):
 *   - القراءة والكتابة للمستخدمين المسجَّلين الموافَق عليهم فقط.
 *   - الرسائل النصية لا يجوز أن تحوي أي رقم (لاتيني 0-9 أو عربي مشرقي
 *     ٠-٩) — رسالة فيها رقم تُرفض بـ 400. هذا يبقي أرقام الهواتف
 *     وما شابهها خارج الشات.
 *   - الرسالة قد تُرفق غلاف كتاب من الكتالوج (bookId) — الغلاف يُعرض
 *     من الكتالوج، لا كصورة حرة أبداً.
 *   - رفع الصور (POST /api/chat/upload) يُخزَّن على السيرفر ويبدأ
 *     بحالة 'pending': يجب أن يوافق عليه أدمن قبل أن يفتحه أحد.
 *     الأدمن وحده يستطيع معاينة الرفوعات المعلّقة (للرقابة).
 *   - الرسائل النصية موافَق عليها تلقائياً (اجتازت مرشح الأرقام
 *     أصلاً)؛ والأدمن يستطيع حذف أي رسالة.
 *
 *   GET  /api/chat/messages            — آخر 100 (الموافَق عليها فقط
 *     للمستخدمين العاديين؛ الأدمن يرى المعلّقة أيضاً).
 *   POST /api/chat/messages            — { text, bookId? }.
 *   POST /api/chat/seen                — { lastId } إيصالات قراءة.
 *   POST /api/chat/upload              — ملف صورة (حد 5 ميجا)، معلّق.
 *   GET  /api/chat/uploads/:id         — الصورة، بعد الموافقة فقط
 *     (أو لأدمن يعاينها للرقابة).
 *   POST /api/admin/chat/messages/:id/approve|delete
 *   POST /api/admin/chat/uploads/:id/approve|delete
 *
 * إصلاح عن الأصل: معالج POST /api/chat/seen كان يستدعي `next(err)`
 * في catch و`next` غير معرّف أصلاً — أُضيف المعامل هنا.
 */
const fs = require('fs');
const path = require('path');
const express = require('express');
const multer = require('multer');
const { readAppData, writeAppData, nextId } = require('./appdata');
const db = require('./db');
const { requireApprovedUser, requirePermission } = require('./accounts');

const router = express.Router();

const UPLOADS_DIR = path.join(__dirname, '..', 'data', 'chat-uploads');
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const HAS_DIGIT = /[0-9٠-٩]/;

const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_BYTES, files: 1 },
  fileFilter: (req, file, cb) => {
    const ok = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.mimetype);
    cb(ok ? null : new Error('Only image files (JPEG, PNG, WebP, GIF) are accepted.'), ok);
  },
});

function extFor(mimeType) {
  return { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' }[mimeType] || '.bin';
}

function publicMessage(msg, data, idxMap) {
  const book = msg.bookId ? db.getBookById(msg.bookId) : null;
  // seenBy: كم مستخدماً آخر حمّل الشات حتى هذه الرسالة أو بعدها
  // (آخر رسالة شاهدها ترتب عند هذه الرسالة أو بعدها). يقود علامتي
  // ✓✓ "مقروءة" في الشات بأسلوب واتساب.
  let seenBy = 0;
  if (idxMap && data.chatSeen) {
    const myIdx = idxMap.get(String(msg.id));
    if (myIdx !== undefined) {
      for (const [uid, rec] of Object.entries(data.chatSeen)) {
        if (uid === String(msg.userId)) continue;
        const seenIdx = idxMap.get(String(rec && rec.lastId));
        if (seenIdx !== undefined && seenIdx >= myIdx) seenBy += 1;
      }
    }
  }
  return {
    id: msg.id,
    userId: msg.userId,
    userName: msg.userName,
    text: msg.text,
    bookId: msg.bookId || null,
    bookTitle: book ? book.title : null,
    imageId: msg.imageId || null,
    seenBy,
    status: msg.status,
    createdAt: msg.createdAt,
  };
}

function publicUpload(rec) {
  return {
    id: rec.id,
    userId: rec.userId,
    userName: rec.userName,
    filename: rec.filename,
    mimeType: rec.mimeType,
    size: rec.size,
    status: rec.status,
    createdAt: rec.createdAt,
  };
}

// --- الرسائل -----------------------------------------------------------------

router.get('/api/chat/messages', requireApprovedUser, (req, res) => {
  const data = req.appData;
  const isAdmin = req.user.role === 'admin';
  const all = (data.chatMessages || []).slice(-100);
  const visible = isAdmin ? all : all.filter((m) => m.status === 'approved');
  const idxMap = new Map(visible.map((m, i) => [String(m.id), i]));
  return res.json(visible.map((m) => publicMessage(m, data, idxMap)));
});

// --- إيصالات القراءة ("seen") ------------------------------------------------
// العميل يبلّغ عن آخر id رسالة عرضها؛ السيرفر يحسب، لكل رسالة، كم
// مستخدماً آخر شاهد حتى بعدها. فتظهر رسائل المستخدم نفسه بعلامة ✓
// (أُرسلت) أو ✓✓ زرقاء (شُاهدت) في واجهة الشات.

router.post('/api/chat/seen', requireApprovedUser, (req, res, next) => {
  try {
    const { lastId } = req.body || {};
    if (!lastId) return res.status(400).json({ error: 'Field "lastId" is required.' });
    const data = req.appData;
    data.chatSeen = data.chatSeen || {};
    data.chatSeen[req.user.id] = { lastId: String(lastId), at: new Date().toISOString() };
    writeAppData(data);
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

router.post('/api/chat/messages', requireApprovedUser, (req, res, next) => {
  try {
    const { text, bookId } = req.body || {};
    const clean = String(text || '').trim();
    if (!clean) return res.status(400).json({ error: 'Field "text" is required.' });
    if (clean.length > 1000) return res.status(400).json({ error: 'Message is too long (max 1000 characters).' });
    if (HAS_DIGIT.test(clean)) {
      return res.status(400).json({ error: 'Messages may not contain numbers.' });
    }
    let book = null;
    if (bookId) {
      book = db.getBookById(String(bookId));
      if (!book) return res.status(400).json({ error: 'Book not found.' });
    }

    const data = req.appData;
    const msg = {
      id: nextId(data, 'message', 'm'),
      userId: req.user.id,
      userName: req.user.name,
      text: clean,
      bookId: book ? book.id : null,
      status: 'approved',
      createdAt: new Date().toISOString(),
    };
    data.chatMessages.push(msg);
    // إبقاء الغرفة محدودة: إسقاط أقدم الرسائل بعد 500.
    if (data.chatMessages.length > 500) data.chatMessages = data.chatMessages.slice(-500);
    // نشاط الشات يُحتسب نحو الإنجازات.
    data.counters[req.user.id] = data.counters[req.user.id] || {};
    data.counters[req.user.id].chat_messages = (data.counters[req.user.id].chat_messages || 0) + 1;
    writeAppData(data);
    return res.status(201).json(publicMessage(msg, data));
  } catch (err) {
    return next(err);
  }
});

// --- رفع الصور (موافقة أدمن مطلوبة قبل أن يفتحها أحد) ------------------------

router.post('/api/chat/upload', requireApprovedUser, imageUpload.single('file'), (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No image file was uploaded.' });
    const data = req.appData;
    const id = nextId(data, 'upload', 'up');
    const filename = `${id}${extFor(req.file.mimetype)}`;
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    fs.writeFileSync(path.join(UPLOADS_DIR, filename), req.file.buffer);
    const rec = {
      id,
      userId: req.user.id,
      userName: req.user.name,
      filename,
      mimeType: req.file.mimetype,
      size: req.file.size,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    data.chatUploads.push(rec);
    writeAppData(data);
    return res.status(201).json({
      ...publicUpload(rec),
      message: 'Image uploaded. It will appear in the chat after an admin approves it.',
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/api/chat/uploads/:id', (req, res, next) => {
  try {
    const data = readAppData();
    const rec = (data.chatUploads || []).find((u) => String(u.id) === String(req.params.id));
    if (!rec) return res.status(404).json({ error: 'Upload not found.' });
    if (rec.status !== 'approved') {
      // أدمن يعاينها للرقابة فقط هو من يفتح ملفاً معلّقاً.
      const { isAdminRequest } = require('./auth');
      if (!isAdminRequest(req)) {
        const header = req.get('authorization') || '';
        const token = header.startsWith('Bearer ') ? header.slice(7) : '';
        const crypto = require('crypto');
        const digest = crypto.createHash('sha256').update(token, 'utf8').digest('hex');
        const session = (data.sessions || []).find((s) => s.tokenHash === digest);
        const user = session ? data.users.find((u) => u.id === session.userId) : null;
        if (!user || user.role !== 'admin') {
          return res.status(404).json({ error: 'This image is waiting for admin approval.' });
        }
      }
    }
    const filePath = path.join(UPLOADS_DIR, rec.filename);
    if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'Upload file is missing.' });
    res.setHeader('Content-Type', rec.mimeType);
    return res.sendFile(filePath);
  } catch (err) {
    return next(err);
  }
});

// --- رقابة الأدمن --------------------------------------------------------------

router.get('/api/admin/chat/uploads', requirePermission('moderateChat'), (req, res) => {
  const data = req.appData;
  return res.json([...(data.chatUploads || [])].reverse().map(publicUpload));
});

router.post('/api/admin/chat/messages/:id/approve', requirePermission('moderateChat'), (req, res) => {
  const data = req.appData;
  const msg = (data.chatMessages || []).find((m) => String(m.id) === String(req.params.id));
  if (!msg) return res.status(404).json({ error: 'Message not found.' });
  msg.status = 'approved';
  writeAppData(data);
  return res.json(publicMessage(msg, data));
});

router.post('/api/admin/chat/messages/:id/delete', requirePermission('moderateChat'), (req, res) => {
  const data = req.appData;
  const before = (data.chatMessages || []).length;
  data.chatMessages = (data.chatMessages || []).filter((m) => String(m.id) !== String(req.params.id));
  if (data.chatMessages.length === before) return res.status(404).json({ error: 'Message not found.' });
  writeAppData(data);
  return res.json({ ok: true, deleted: req.params.id });
});

router.post('/api/admin/chat/uploads/:id/approve', requirePermission('moderateChat'), (req, res) => {
  const data = req.appData;
  const rec = (data.chatUploads || []).find((u) => String(u.id) === String(req.params.id));
  if (!rec) return res.status(404).json({ error: 'Upload not found.' });
  rec.status = 'approved';
  // الصورة الموافَق عليها تصبح رسالة حقيقية في تدفق الشات، فيراها
  // الجميع كفقاعة صورة (بأسلوب واتساب).
  if (!(data.chatMessages || []).some((m) => m.imageId === rec.id)) {
    data.chatMessages.push({
      id: nextId(data, 'message', 'm'),
      userId: rec.userId,
      userName: rec.userName,
      text: '',
      bookId: null,
      imageId: rec.id,
      status: 'approved',
      createdAt: new Date().toISOString(),
    });
    if (data.chatMessages.length > 500) data.chatMessages = data.chatMessages.slice(-500);
  }
  writeAppData(data);
  return res.json(publicUpload(rec));
});

router.post('/api/admin/chat/uploads/:id/delete', requirePermission('moderateChat'), (req, res) => {
  const data = req.appData;
  const rec = (data.chatUploads || []).find((u) => String(u.id) === String(req.params.id));
  if (!rec) return res.status(404).json({ error: 'Upload not found.' });
  data.chatUploads = (data.chatUploads || []).filter((u) => String(u.id) !== String(req.params.id));
  try { fs.unlinkSync(path.join(UPLOADS_DIR, rec.filename)); } catch (e) { /* ذهب أصلاً */ }
  writeAppData(data);
  return res.json({ ok: true, deleted: req.params.id });
});

// أخطاء multer (كبير جداً / نوع خاطئ) كـ JSON نظيف.
router.use((err, req, res, next) => {
  if (err && err.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ error: 'The image is too large (max 5 MB).' });
  }
  if (err && /Only image/.test(err.message || '')) {
    return res.status(400).json({ error: 'Only image files (JPEG, PNG, WebP, GIF) are accepted.' });
  }
  return next(err);
});

module.exports = router;
