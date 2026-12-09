'use strict';

/**
 * index.js — سيرفر المكتبة الرقمية الذكية (Express).
 *
 * المسارات:
 *   GET  /api/health            — حيوية + هل Gemini/Mزامنة مضبوطة
 *   GET  /api/books             — الكتالوج (الأوفررايدز مدموجة، المحذوف مخفي)
 *   GET  /api/books/:id         — كتاب واحد
 *   GET  /api/categories        — التصنيفات مع العدّادات
 *   GET  /api/authors           — المؤلفون مع العدّادات
 *   GET  /api/books/:id/file    — بث PDF الكتاب من Drive (انظر files.js)
 *   POST /api/librarian         — أمين مكتبة Gemini (محدود المعدل؛ 503 بلا مفتاح)
 *   POST /api/sync              — أدمن فقط، يشغّل مزامنة Drive
 *   GET  /api/sync/status       — سجل آخر مزامنة (أو "لم تُزامَن بعد")
 *   GET  /api/admin/overrides   — أدمن فقط، سرد الأوفررايدز
 *   POST /api/admin/overrides   — أدمن فقط، ضبط/مسح أوفررايد واحد
 *   GET  /api/admin/backup/status — حالة النسخة الاحتياطية على Drive
 *   POST /api/admin/backup      — نسخ احتياطي فوري إلى Drive
 *
 * التقديم الثابت لجذر الريبو لراحة التطوير المحلي فقط.
 * المسارات التي يجب ألا تُقدَّم عبر HTTP أبداً (/server, /data، الملفات
 * النقطية) تُحظر قبل وسيط التقديم الثابت — وعلى رأسها مانيفست Drive
 * المحلي (data/drive-manifest.local.json) فهو غير قابل للوصول أبداً.
 *
 * الأخطاء تُجاب دائماً كـ JSON، بلا stack traces (قد تحوي أسراراً أو
 * مسارات داخلية).
 */
const path = require('path');
const express = require('express');
const cors = require('cors');

const { loadEnv } = require('./env');
loadEnv();

const db = require('./db');
const drive = require('./drive');
const gemini = require('./gemini');
const { requirePermission } = require('./accounts');
const { restoreFromDrive, backupToDrive, startBackupLoop, getBackupStatus } = require('./appdata');
const filesRouter = require('./files');
const uploadRouter = require('./upload');
const accountsRouter = require('./accounts');
const socialRouter = require('./social');
const progressRouter = require('./progress');

const app = express();
const PORT = Number(process.env.PORT) || 3000;

// CORS: FRONTEND_ORIGIN يضبط الأصل المسموح. الافتراضي "*" للتطوير
// المحلي فقط — قيّده بأصل الواجهة الحقيقي في الإنتاج.
const FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN || '*';
app.use(cors({ origin: FRONTEND_ORIGIN }));

app.use(express.json({ limit: '256kb' }));

// --- الـ API العام للكتالوج (لا يسرّب حقول Drive الداخلية أبداً) -------------

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    geminiConfigured: gemini.isGeminiConfigured(),
    driveConfigured: Boolean(
      process.env.GOOGLE_SERVICE_ACCOUNT_JSON ||
        (process.env.GOOGLE_OAUTH_CLIENT_ID &&
          process.env.GOOGLE_OAUTH_CLIENT_SECRET &&
          process.env.GOOGLE_OAUTH_REFRESH_TOKEN),
    ),
    driveFolderConfigured: Boolean(process.env.DRIVE_ROOT_FOLDER_ID),
    adminConfigured: Boolean(process.env.ADMIN_TOKEN),
  });
});

app.get('/api/books', (req, res) => {
  const books = db.getBooks();
  const { q, category, author } = req.query;
  let result = books;
  if (q) {
    const needle = String(q).toLowerCase();
    result = result.filter((b) =>
      [b.title, b.author, b.category].filter(Boolean).some((v) =>
        String(v).toLowerCase().includes(needle),
      ),
    );
  }
  if (category) result = result.filter((b) => b.category === category);
  if (author) result = result.filter((b) => b.author === author);
  res.json(db.toPublicBooks(result));
});

app.get('/api/books/:id', (req, res) => {
  const book = db.toPublicBook(db.getBookById(req.params.id));
  if (!book) return res.status(404).json({ error: 'Book not found.' });
  return res.json(book);
});

app.get('/api/categories', (req, res) => {
  const counts = {};
  for (const b of db.getBooks()) {
    if (b.category) counts[b.category] = (counts[b.category] || 0) + 1;
  }
  res.json(Object.entries(counts).map(([name, count]) => ({ name, count })));
});

app.get('/api/authors', (req, res) => {
  const counts = {};
  for (const b of db.getBooks()) {
    if (b.author) counts[b.author] = (counts[b.author] || 0) + 1;
  }
  res.json(Object.entries(counts).map(([name, count]) => ({ name, count })));
});

// بث PDF (مسجَّل هنا؛ انظر files.js للتنفيذ).
app.use(filesRouter);

// رفع كتاب إلى Drive (انظر upload.js).
app.use(uploadRouter);

// الحسابات والدعوات والموافقات (انظر accounts.js).
app.use(accountsRouter);

// غرفة الشات (انظر social.js).
app.use(socialRouter);

// المهام اليومية والإنجازات والإشارات وتقدم القراءة (انظر progress.js).
app.use(progressRouter);

// --- أمين المكتبة ------------------------------------------------------------

app.post('/api/librarian', gemini.librarianRateLimit, async (req, res, next) => {
  try {
    const { message } = req.body || {};
    if (!message || typeof message !== 'string' || !message.trim()) {
      return res.status(400).json({ error: 'Field "message" is required.' });
    }
    if (!gemini.isGeminiConfigured()) {
      return res.status(503).json({
        error: 'The AI librarian is not configured on this server (GEMINI_API_KEY is missing).',
      });
    }
    const result = await gemini.askLibrarian(message);
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

// --- المزامنة -----------------------------------------------------------------

app.post('/api/sync', requirePermission('manageBooks'), async (req, res, next) => {
  try {
    const result = await drive.sync();
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

app.get('/api/sync/status', (req, res) => {
  const log = db.readSyncLog();
  if (!log) return res.json({ synced: false, message: 'No sync has run yet.' });
  return res.json({ synced: true, ...log });
});

// --- أوفررايدز الأدمن ------------------------------------------------------

app.get('/api/admin/overrides', requirePermission('manageBooks'), (req, res) => {
  res.json(db.readOverrides());
});

app.post('/api/admin/overrides', requirePermission('manageBooks'), (req, res) => {
  const { id, patch } = req.body || {};
  if (!id || typeof id !== 'string') {
    return res.status(400).json({ error: 'Field "id" (book id) is required.' });
  }
  if (patch !== null && (typeof patch !== 'object' || Array.isArray(patch))) {
    return res.status(400).json({ error: 'Field "patch" must be an object, or null to clear the override.' });
  }
  // الأوفررايدز تنطبق فقط على كتب موجودة في الكتالوج.
  if (!db.getBookById(id, { includeRemoved: true })) {
    return res.status(404).json({ error: 'Book not found.' });
  }
  const updated = db.setOverride(id, patch === undefined ? {} : patch);
  return res.json({ id, override: updated });
});

// --- النسخة الاحتياطية للحسابات (أدمن رئيسي / صلاحية manageBooks) ------------
// الحسابات/الدعوات تعيش في data/app-data.local.json، وملفات المضيف المؤقتة
// قد تمسحها عند إعادة التشغيل — لذلك ينسخها السيرفر أيضاً إلى Drive
// (sdl-app-data.json) ويستعيدها عند التشغيل.

app.get('/api/admin/backup/status', requirePermission('manageBooks'), (req, res) => {
  res.json(getBackupStatus());
});

app.post('/api/admin/backup', requirePermission('manageBooks'), async (req, res, next) => {
  try {
    const ok = await backupToDrive();
    return res.json({ ok, ...getBackupStatus() });
  } catch (err) {
    return next(err);
  }
});

// --- الواجهة الثابتة (تطوير محلي) ------------------------------------------
// حظر داخليات السيرفر وملفات البيانات والملفات النقطية قبل تقديم أي شيء.
const BLOCKED_STATIC_PREFIXES = ['/server', '/data', '/.git', '/node_modules'];
app.use((req, res, next) => {
  const urlPath = req.path || '';
  if (
    urlPath.startsWith('/api/') ||
    BLOCKED_STATIC_PREFIXES.some((p) => urlPath === p || urlPath.startsWith(`${p}/`)) ||
    urlPath.split('/').some((seg) => seg.startsWith('.'))
  ) {
    return next();
  }
  return express.static(path.join(__dirname, '..', '..'))(req, res, next);
});

// --- الأخطاء ---------------------------------------------------------------
// دائماً JSON، بلا stack trace أبداً (قد تسرّب أسراراً/مسارات).
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const status = Number(err.status) || 500;
  // تسجيل الرسالة على السيرفر فقط، مع تنقيح أي مادة شبيهة بالمفاتيح.
  console.error(`[${new Date().toISOString()}] ${req.method} ${req.path} -> ${status}: ${err.message}`);
  res.status(status).json({
    error: status >= 500 ? 'Internal server error.' : err.message || 'Request failed.',
  });
});

if (require.main === module) {
  (async () => {
    // استعادة الحسابات/الدعوات من نسخة Drive قبل التقديم، حتى لا يبدأ
    // نشر جديد بمخزن فارغ عندما توجد نسخة.
    const restored = await restoreFromDrive();
    if (restored) console.log('Accounts restored from the Drive backup.');
    startBackupLoop();
    app.listen(PORT, () => {
      console.log(`Smart Digital Library server listening on http://localhost:${PORT}`);
      if (!gemini.isGeminiConfigured()) {
        console.log('Note: GEMINI_API_KEY is not set — /api/librarian will answer 503.');
      }
    });
  })().catch((err) => {
    console.error('Startup failed:', err.message);
    process.exit(1);
  });
}

module.exports = app;
