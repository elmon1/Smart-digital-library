'use strict';

/**
 * db.js — قاعدة بيانات بملفات JSON للمكتبة الرقمية الذكية.
 *
 * الملفات (كلها نسبةً لجذر الريبو، أي مستويين فوق مجلد هذا الملف):
 *   data/books.json               — الكتالوج. تملكه عملية المزامنة؛
 *                                   هذا الموديول يقرأه فقط ويعيد كتابته
 *                                   أثناء المزامنة. إن لم يوجد بعد،
 *                                   القراءات تعيد [].
 *   data/overrides.json           — أوفررايدز الأدمن للبيانات الوصفية،
 *                                   مفتاحها id الكتاب، مثلاً
 *                                   { "b1": { "title": "..." } }.
 *                                   تُدمج فوق books.json عند كل قراءة.
 *                                   لا تمس ملفات Drive ولا الكتالوج نفسه.
 *   data/sync-log.json            — نتيجة آخر مزامنة (وقت + عدّادات).
 *   data/drive-manifest.local.json — محلي فقط، gitignored، لا يُنشر أبداً.
 *                                   يربط ids ملفات Drive الداخلية بـ ids
 *                                   الكتب الداخلية. يقرأه drive.js /
 *                                   files.js، ولا يُقدَّم عبر HTTP أبداً.
 *
 * تسامح شكل books.json: قد يكون مصفوفة عارية من الكتب أو كائناً مثل
 * { "books": [...] }. القراءات توحّد إلى مصفوفة؛ الكتابات تحافظ على
 * الشكل الذي وُجد (مصفوفة افتراضياً).
 *
 * ردود الـ API العامة يجب أن تمر عبر `toPublicBook()` / `toPublicBooks()`
 * حتى لا تتسرب الحقول الداخلية (ids وروابط Drive) للعملاء أبداً.
 */

// حقول يجب ألا تظهر في أي رد API أبداً.
const INTERNAL_FIELDS = new Set([
  'driveFileId',
  'driveId',
  'fileId',
  'driveUrl',
  'webViewLink',
  'webContentLink',
  'downloadUrl',
]);

const fs = require('fs');
const path = require('path');

const REPO_ROOT = path.join(__dirname, '..', '..');
const DATA_DIR = path.join(REPO_ROOT, 'data');
const BOOKS_PATH = path.join(DATA_DIR, 'books.json');
const OVERRIDES_PATH = path.join(DATA_DIR, 'overrides.json');
const SYNC_LOG_PATH = path.join(DATA_DIR, 'sync-log.json');
const MANIFEST_PATH = path.join(DATA_DIR, 'drive-manifest.local.json');

function readJsonFile(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return fallback;
    throw err;
  }
}

function writeJsonFile(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, filePath); // استبدال شبه ذري، يمنع ملفات نصف مكتوبة.
}

function unwrapBooks(raw) {
  if (Array.isArray(raw)) return { books: raw, wrapped: false };
  if (raw && Array.isArray(raw.books)) return { books: raw.books, wrapped: true, meta: raw };
  return { books: [], wrapped: false };
}

function wrapBooks(books, wasWrapped, meta) {
  if (wasWrapped) return { ...(meta || {}), books };
  return books;
}

/** صفوف الكتالوج الخام من data/books.json (بلا أوفررايدز). */
function readBooksRaw() {
  const { books, wrapped, meta } = unwrapBooks(readJsonFile(BOOKS_PATH, []));
  return { books, wrapped, meta };
}

/** إعادة كتابة الكتالوج الخام مع الحفاظ على شكله الأصلي. */
function writeBooksRaw(books, wrapped, meta) {
  writeJsonFile(BOOKS_PATH, wrapBooks(books, wrapped, meta));
}

/** اختصار: استبدال الكتالوج كاملاً (تستخدمه drive.sync()). */
function writeBooks(books) {
  const { wrapped, meta } = readBooksRaw();
  writeBooksRaw(books, wrapped, meta);
}

/** أوفررايدز الأدمن: { "<bookId>": { field: value, ... } }. ملف مفقود => {}. */
function readOverrides() {
  const raw = readJsonFile(OVERRIDES_PATH, {});
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
}

function writeOverrides(overrides) {
  writeJsonFile(OVERRIDES_PATH, overrides || {});
}

/**
 * ضبط (دمج) أو مسح أوفررايد لكتاب واحد.
 * `patch` كائن حقول، أو null لإزالة الأوفررايد كاملاً.
 */
function setOverride(bookId, patch) {
  const overrides = readOverrides();
  if (patch === null || patch === undefined) {
    delete overrides[bookId];
  } else {
    overrides[bookId] = { ...(overrides[bookId] || {}), ...patch };
    delete overrides[bookId].id; // الـ id نفسه لا يُعاد تعريفه أبداً.
  }
  writeOverrides(overrides);
  return overrides[bookId] || null;
}

function applyOverrides(books, overrides) {
  return books.map((book) => {
    const patch = overrides[book.id];
    if (!patch || typeof patch !== 'object') return { ...book };
    return { ...book, ...patch, id: book.id };
  });
}

/**
 * الكتالوج كما يراه الـ API العام: books.json + الأوفررايدز مدموجة،
 * مع استبعاد صفوف `removed: true` (محذوفة بأمان أثناء المزامنة) افتراضياً.
 */
function getBooks({ includeRemoved = false } = {}) {
  const { books } = readBooksRaw();
  const merged = applyOverrides(books, readOverrides());
  return includeRemoved ? merged : merged.filter((b) => !b.removed);
}

function getBookById(id, { includeRemoved = false } = {}) {
  if (!id) return null;
  return getBooks({ includeRemoved }).find((b) => String(b.id) === String(id)) || null;
}

/** إزالة الحقول الداخلية من كتاب واحد لردود الـ API. */
function toPublicBook(book) {
  if (!book) return null;
  const out = {};
  for (const [key, value] of Object.entries(book)) {
    if (!INTERNAL_FIELDS.has(key)) out[key] = value;
  }
  return out;
}

function toPublicBooks(books) {
  return (books || []).map(toPublicBook);
}

/** سجل آخر مزامنة، أو null إن لم تجرِ مزامنة بعد. */
function readSyncLog() {
  return readJsonFile(SYNC_LOG_PATH, null);
}

function writeSyncLog(entry) {
  writeJsonFile(SYNC_LOG_PATH, entry);
  return entry;
}

/** مانيفست Drive المحلي فقط. ملف مفقود => مانيفست فارغ. */
function readManifest() {
  const raw = readJsonFile(MANIFEST_PATH, null);
  if (raw && typeof raw === 'object' && raw.files && typeof raw.files === 'object') return raw;
  return { files: {} };
}

function writeManifest(manifest) {
  writeJsonFile(MANIFEST_PATH, manifest);
}

module.exports = {
  REPO_ROOT,
  DATA_DIR,
  BOOKS_PATH,
  OVERRIDES_PATH,
  SYNC_LOG_PATH,
  MANIFEST_PATH,
  readBooksRaw,
  writeBooksRaw,
  writeBooks,
  readOverrides,
  writeOverrides,
  setOverride,
  getBooks,
  getBookById,
  toPublicBook,
  toPublicBooks,
  readSyncLog,
  writeSyncLog,
  readManifest,
  writeManifest,
};
