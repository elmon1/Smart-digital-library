'use strict';

/**
 * upload.js — POST /api/books/upload
 *
 * يرفع PDF من المتصفح مباشرة إلى مجلد المكتبة على Drive، ثم يسجّله
 * في الكتالوج المحلي فتقدّمه المنصة فوراً.
 * التدفق: الملف (multipart) -> مجلد التصنيف على Drive (يُنشأ إن غاب)
 * -> drive.files.create -> تحديث الكتالوج + المانيفست -> JSON الكتاب العام.
 *
 * التحقق: PDF فقط (mime + امتداد ‎.pdf)، حد أقصى 100 ميجا، التصنيف اسم
 * مجلد عادي (بلا شرطات مائلة). ids ملفات Drive تبقى داخلية، مثل باقي
 * كود المزامنة. يتطلب مصادقة Drive (OAuth بحساب المالك أولاً، لأن
 * حساب الخدمة لا حصة تخزين له فيرفع بـ 403).
 */
const express = require('express');
const multer = require('multer');
const { Readable } = require('stream');
const db = require('./db');
const drive = require('./drive');
const { requirePermission } = require('./accounts');

const router = express.Router();
const MAX_BYTES = 100 * 1024 * 1024; // 100 ميجا

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES, files: 1 },
  fileFilter: (req, file, cb) => {
    const ok =
      file.mimetype === 'application/pdf' ||
      /\.pdf$/i.test(file.originalname || '');
    cb(ok ? null : new Error('Only PDF files are accepted.'), ok);
  },
});

function cleanCategory(raw) {
  const c = String(raw || 'عام').trim().replace(/[\\/:*?"<>|]/g, '').slice(0, 50);
  return c || 'عام';
}

function parseTitleAuthor(fileName) {
  const base = String(fileName || 'كتاب').replace(/\.pdf$/i, '').trim();
  const parts = base.split(/\s+-\s+/);
  if (parts.length >= 2) {
    return { title: parts.slice(0, -1).join(' - ').trim() || base, author: parts[parts.length - 1].trim() || null };
  }
  return { title: base, author: null };
}

async function findOrCreateFolder(driveClient, name, parentId) {
  const q = `'${parentId}' in parents and mimeType = 'application/vnd.google-apps.folder' and name = '${String(name).replace(/'/g, "\\'")}' and trashed = false`;
  const res = await driveClient.files.list({ q, fields: 'files(id, name)', pageSize: 5 });
  if (res.data.files && res.data.files.length) return res.data.files[0].id;
  const created = await driveClient.files.create({
    requestBody: { name, mimeType: 'application/vnd.google-apps.folder', parents: [parentId] },
    fields: 'id',
  });
  return created.data.id;
}

function nextBookId(books) {
  let max = 0;
  for (const book of books) {
    const m = /^b(\d+)$/.exec(String(book.id || ''));
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `b${max + 1}`;
}

// الرفع إدارة كتب — يتطلب دخولاً وصلاحية manageBooks (أدمن أو مساعد مفعّل).
// المصادقة قبل multer عمداً: الطلبات بلا صلاحية تُرفض قبل تحليل الملف.
// (الأصل كان بلا مصادقة إطلاقاً — ثغرة S-01؛ أُصلحت هنا قبل النشر.)
router.post('/api/books/upload', requirePermission('manageBooks'), upload.single('file'), async (req, res, next) => {
  try {
    const folderId = process.env.DRIVE_ROOT_FOLDER_ID;
    if (!folderId) return res.status(503).json({ error: 'Drive folder is not configured on this server.' });
    if (!req.file) return res.status(400).json({ error: 'No PDF file was uploaded.' });

    const category = cleanCategory(req.body && req.body.category);
    const { title, author } = parseTitleAuthor(req.file.originalname);
    const driveClient = drive.getDriveClient();

    const categoryFolderId = await findOrCreateFolder(driveClient, category, folderId);
    const created = await driveClient.files.create({
      requestBody: { name: req.file.originalname, parents: [categoryFolderId] },
      media: { mimeType: 'application/pdf', body: Readable.from(req.file.buffer) },
      fields: 'id, name, size, modifiedTime',
    });
    const driveFileId = created.data.id;

    const { books, wrapped, meta } = db.readBooksRaw();
    const catalog = [...books];
    const bookId = nextBookId(catalog);
    const book = {
      id: bookId,
      title,
      author,
      category,
      categoryPath: `كتب/${category}`,
      format: 'PDF',
      sizeBytes: Number(created.data.size || req.file.size),
      driveModifiedTime: created.data.modifiedTime || new Date().toISOString(),
      addedAt: new Date().toISOString().slice(0, 10),
      description: null,
      descriptionNote: 'الوصف غير متوفر في Drive — يمكن تعديله من لوحة الإدارة',
      language: 'ar',
      pages: null,
      removed: false,
    };
    catalog.push(book);
    db.writeBooksRaw(catalog, wrapped, meta);

    const manifest = db.readManifest();
    const files = { ...(manifest.files || {}) };
    files[driveFileId] = {
      bookId,
      name: req.file.originalname,
      mimeType: 'application/pdf',
      size: book.sizeBytes,
      modifiedTime: book.driveModifiedTime,
      category,
    };
    db.writeManifest({ files });

    return res.status(201).json(db.toPublicBook(book));
  } catch (err) {
    return next(err);
  }
});

// أخطاء multer (كبير جداً / نوع خاطئ) كـ JSON نظيف.
router.use((err, req, res, next) => {
  if (err && err.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ error: 'The file is too large (max 100 MB).' });
  }
  if (err && /Only PDF/.test(err.message || '')) {
    return res.status(400).json({ error: 'Only PDF files are accepted.' });
  }
  return next(err);
});

module.exports = router;
