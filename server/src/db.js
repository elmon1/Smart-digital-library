'use strict';

/**
 * db.js — JSON-file database for the Smart Digital Library.
 *
 * Files (all resolved relative to the repo root, i.e. two levels up from
 * this file's directory):
 *   data/books.json             — the catalog. Owned by the sync process /
 *                                 the frontend data agent; this module only
 *                                 reads it and rewrites it during sync.
 *                                 If it does not exist yet, reads return []
 *                                 (the frontend agent creates it).
 *   data/overrides.json         — admin metadata overrides, keyed by book
 *                                 id, e.g. { "b1": { "title": "..." } }.
 *                                 Merged OVER books.json on every read.
 *                                 Overrides never touch Drive files and
 *                                 never change the synced catalog itself.
 *   data/sync-log.json          — last Drive sync result (timestamp +
 *                                 counts). Written by drive.sync().
 *   data/drive-manifest.local.json — LOCAL ONLY, gitignored, never
 *                                 committed. Maps internal Drive file ids
 *                                 to internal book ids. Read by drive.js /
 *                                 files.js, never served over HTTP.
 *
 * books.json shape tolerance: the catalog may be either a bare array of
 * book objects or an object like { "books": [...] }. Reads normalise to
 * an array; writes preserve whichever shape was found (array by default).
 *
 * Public API responses must go through `toPublicBook()` / `toPublicBooks()`
 * so internal-only fields (Drive ids, links) can never leak to clients.
 */

// Fields that must NEVER appear in any API response.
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
  fs.renameSync(tmp, filePath); // Atomic-ish replace, avoids half-written files.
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

/** Raw catalog rows from data/books.json (no overrides applied). */
function readBooksRaw() {
  const { books, wrapped, meta } = unwrapBooks(readJsonFile(BOOKS_PATH, []));
  return { books, wrapped, meta };
}

/** Write the raw catalog back, preserving its original shape. */
function writeBooksRaw(books, wrapped, meta) {
  writeJsonFile(BOOKS_PATH, wrapBooks(books, wrapped, meta));
}

/** Convenience: replace the whole catalog (used by drive.sync()). */
function writeBooks(books) {
  const { wrapped, meta } = readBooksRaw();
  writeBooksRaw(books, wrapped, meta);
}

/** Admin overrides: { "<bookId>": { field: value, ... } }. Missing file => {}. */
function readOverrides() {
  const raw = readJsonFile(OVERRIDES_PATH, {});
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
}

function writeOverrides(overrides) {
  writeJsonFile(OVERRIDES_PATH, overrides || {});
}

/**
 * Set (merge) or clear an override for one book.
 * `patch` is an object of fields, or null to remove the override entirely.
 */
function setOverride(bookId, patch) {
  const overrides = readOverrides();
  if (patch === null || patch === undefined) {
    delete overrides[bookId];
  } else {
    overrides[bookId] = { ...(overrides[bookId] || {}), ...patch };
    delete overrides[bookId].id; // The id itself is never overridable.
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
 * The catalog as the public API sees it: books.json + overrides merged,
 * with `removed: true` rows (safe-deleted by sync) excluded by default.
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

/** Strip internal-only fields from one book object for API responses. */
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

/** Last sync log, or null if no sync has run yet. */
function readSyncLog() {
  return readJsonFile(SYNC_LOG_PATH, null);
}

function writeSyncLog(entry) {
  writeJsonFile(SYNC_LOG_PATH, entry);
  return entry;
}

/** Local-only Drive manifest. Missing file => empty manifest. */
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
