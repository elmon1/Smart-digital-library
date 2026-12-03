'use strict';

/**
 * upload.js — POST /api/books/upload
 *
 * Uploads a PDF from the browser straight into the Drive library folder,
 * then registers it in the local catalog so the site serves it immediately.
 * Flow: file (multipart) -> category subfolder on Drive (created if missing)
 * -> drive.files.create -> catalog + manifest update -> public book JSON.
 *
 * Validation: PDF only (mime + .pdf extension), max 100 MB, category is a
 * plain folder name (no slashes). Drive file ids stay internal, like the
 * rest of the sync code. Requires Drive auth (service account with Editor
 * access to the library folder, or OAuth credentials).
 */
const express = require('express');
const multer = require('multer');
const { Readable } = require('stream');
const db = require('./db');
const drive = require('./drive');

const router = express.Router();
const MAX_BYTES = 100 * 1024 * 1024; // 100 MB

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

router.post('/api/books/upload', upload.single('file'), async (req, res, next) => {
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

// Multer errors (too big / wrong type) as clean JSON.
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
