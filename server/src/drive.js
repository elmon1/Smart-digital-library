'use strict';

/**
 * drive.js — Google Drive sync (googleapis).
 *
 * Auth (OAuth first, service account fallback):
 *   1. OAuth: GOOGLE_OAUTH_CLIENT_ID / GOOGLE_OAUTH_CLIENT_SECRET /
 *      GOOGLE_OAUTH_REFRESH_TOKEN (the library owner's account). Used
 *      whenever configured, because uploads must be owned by the owner:
 *      a service account owns what it creates and has no storage quota,
 *      so uploads fail with 403 under the service account.
 *   2. Service account: GOOGLE_SERVICE_ACCOUNT_JSON = path to a service-
 *      account JSON key file. Reads work fine; uploads do not.
 * If neither is configured, sync throws a clear error (it never crashes
 * the server at startup — the rest of the API keeps serving local data).
 *
 * Sync model:
 *   - listBooksInFolder(folderId) lists files, recursing ONE level into
 *     subfolders; each subfolder name becomes the category of the books
 *     inside it. Files directly in the root folder get category "عام"
 *     unless the caller passes a default category. Results are deduped
 *     by Drive file id. Only PDFs are collected for now — EPUB/TXT
 *     support is a future extension (see the note in listBooksInFolder).
 *   - sync() compares the Drive listing with the local manifest
 *     (data/drive-manifest.local.json — gitignored, never committed) and
 *     detects new / modified / moved / deleted files, updates
 *     data/books.json, rewrites the manifest, and writes a sync log to
 *     data/sync-log.json with a timestamp and counts.
 *   - Safe delete: a file that disappeared from Drive is NOT removed
 *     from books.json — its row is marked `removed: true` (and hidden
 *     from the public API by db.getBooks). It can be restored by a later
 *     sync if the file comes back.
 *
 * SECURITY: Drive file ids and any Drive URLs are internal only. They
 * live in the local manifest and are never included in API responses,
 * logs, or error messages.
 */
const fs = require('fs');
const { google } = require('googleapis');
const db = require('./db');

const SCOPES = ['https://www.googleapis.com/auth/drive'];

// Only PDFs are synced for now. To support more formats later, extend
// this list and the per-format handling in the file-streaming route.
const SUPPORTED_MIME_TYPES = new Set(['application/pdf']);

let driveClient = null;

function buildAuth() {
  // OAuth FIRST when configured: uploads must be owned by the library
  // owner's account. A service account owns the files it creates and has
  // NO storage quota, so every upload fails with 403 ("Service Accounts
  // do not have storage quota"). With the owner's OAuth refresh token the
  // files are owned by the owner and count against their quota — uploads
  // work. Reads work under either credential.
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET;
  const refreshToken = process.env.GOOGLE_OAUTH_REFRESH_TOKEN;
  if (clientId && clientSecret && refreshToken) {
    const oauth2 = new google.auth.OAuth2(clientId, clientSecret);
    oauth2.setCredentials({ refresh_token: refreshToken });
    return oauth2;
  }

  // Service account: GOOGLE_SERVICE_ACCOUNT_JSON may be a file path,
  // or the raw JSON key contents (useful on hosts like Render where
  // secrets are env vars, not files). GOOGLE_SERVICE_ACCOUNT_JSON_CONTENT
  // (raw JSON) is also accepted.
  const rawJson =
    process.env.GOOGLE_SERVICE_ACCOUNT_JSON_CONTENT ||
    (process.env.GOOGLE_SERVICE_ACCOUNT_JSON &&
    String(process.env.GOOGLE_SERVICE_ACCOUNT_JSON).trim().startsWith('{')
      ? process.env.GOOGLE_SERVICE_ACCOUNT_JSON
      : null);
  if (rawJson) {
    const credentials = JSON.parse(rawJson);
    return new google.auth.GoogleAuth({ credentials, scopes: SCOPES });
  }
  const serviceAccountPath = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (serviceAccountPath) {
    if (!fs.existsSync(serviceAccountPath)) {
      throw new Error(
        'Drive auth failed: GOOGLE_SERVICE_ACCOUNT_JSON points to a file that does not exist.',
      );
    }
    const keyFile = serviceAccountPath;
    return new google.auth.GoogleAuth({ keyFile, scopes: SCOPES });
  }

  throw new Error(
    'Drive credentials are not configured. Set GOOGLE_SERVICE_ACCOUNT_JSON ' +
      '(path to a service-account JSON file) or the GOOGLE_OAUTH_* variables.',
  );
}

/** Lazily create (and cache) the Drive client. */
function getDriveClient() {
  if (!driveClient) {
    driveClient = google.drive({ version: 'v3', auth: buildAuth() });
  }
  return driveClient;
}

/** List one folder's direct children (files + subfolders), paginated. */
async function listFolderChildren(drive, folderId) {
  const items = [];
  let pageToken;
  do {
    const res = await drive.files.list({
      q: `'${folderId}' in parents and trashed = false`,
      fields: 'nextPageToken, files(id, name, mimeType, size, modifiedTime)',
      pageSize: 100,
      pageToken,
    });
    items.push(...(res.data.files || []));
    pageToken = res.data.nextPageToken;
  } while (pageToken);
  return items;
}

/**
 * List book files under a Drive folder.
 * Recurses one level: subfolders are treated as categories (the subfolder
 * name is the category). Files directly in the root folder use
 * `defaultCategory`. Dedupes by Drive file id. Only PDFs are returned.
 *
 * Returns: [{ driveFileId, name, mimeType, size, modifiedTime, category }]
 * (driveFileId is internal — callers must never expose it via the API.)
 */
async function listBooksInFolder(folderId, defaultCategory = 'عام') {
  if (!folderId) {
    throw new Error('DRIVE_ROOT_FOLDER_ID is not configured.');
  }
  const drive = getDriveClient();
  const byId = new Map();

  const addFile = (file, category) => {
    if (!SUPPORTED_MIME_TYPES.has(file.mimeType)) return; // Skip non-PDFs for now.
    if (byId.has(file.id)) return; // Dedupe by Drive file id.
    byId.set(file.id, {
      driveFileId: file.id,
      name: file.name,
      mimeType: file.mimeType,
      size: file.size ? Number(file.size) : null,
      modifiedTime: file.modifiedTime || null,
      category,
    });
  };

  const rootItems = await listFolderChildren(drive, folderId);
  for (const item of rootItems) {
    if (item.mimeType === 'application/vnd.google-apps.folder') {
      // One level of recursion: subfolder name = category.
      const children = await listFolderChildren(drive, item.id);
      for (const child of children) {
        if (child.mimeType !== 'application/vnd.google-apps.folder') {
          addFile(child, item.name);
        }
      }
    } else {
      addFile(item, defaultCategory);
    }
  }
  return [...byId.values()];
}

/** Next free internal book id (b1, b2, ...) given the current catalog. */
function nextBookId(books) {
  let max = 0;
  for (const book of books) {
    const m = /^b(\d+)$/.exec(String(book.id || ''));
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `b${max + 1}`;
}

function baseName(fileName) {
  return String(fileName || '').replace(/\.pdf$/i, '').trim();
}

/**
 * Normalize a title for fuzzy matching: Arabic letters that are often
 * typed differently (أ/إ/آ -> ا, ة -> ه, ى -> ي), diacritics removed,
 * dashes/spaces collapsed. Exact equality fails too often on Drive
 * filenames (e.g. "بن اسحاق" vs "بن إسحاق"), so matching must be
 * tolerant — sizes are used as the strong tiebreaker.
 */
function normalizeTitle(value) {
  return String(value || '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[ًٌٍَُِّْـ]/g, '')
    .replace(/[-–—_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Run a full sync: Drive -> books.json + local manifest + sync log.
 * Returns the sync-log entry { timestamp, added, updated, removed, total, errors }.
 */
async function sync() {
  const folderId = process.env.DRIVE_ROOT_FOLDER_ID;
  if (!folderId) {
    throw new Error('DRIVE_ROOT_FOLDER_ID is not configured.');
  }

  const driveFiles = await listBooksInFolder(folderId);
  const manifest = db.readManifest();
  const oldManifestFiles = manifest.files || {};

  const { books, wrapped, meta } = db.readBooksRaw();
  const catalog = [...books];

  // driveFileId -> book id, from the previous manifest.
  const driveIdToBookId = {};
  for (const [driveId, entry] of Object.entries(oldManifestFiles)) {
    if (entry && entry.bookId) driveIdToBookId[driveId] = entry.bookId;
  }

  const seenDriveIds = new Set();
  const newManifestFiles = {};
  let added = 0;
  let updated = 0;

  for (const file of driveFiles) {
    seenDriveIds.add(file.driveFileId);
    let bookId = driveIdToBookId[file.driveFileId];
    let existingIndex = bookId
      ? catalog.findIndex((b) => String(b.id) === String(bookId))
      : -1;

    if (existingIndex === -1) {
      // Fresh deploy: the local manifest is empty, so match by title +
      // size instead of creating a duplicate row for a book the catalog
      // already knows (keeps authors/descriptions intact).
      const claimed = new Set(
        Object.values(newManifestFiles).map((e) => String(e.bookId)),
      );
      const matchIdx = catalog.findIndex(
        (b) =>
          !b.removed &&
          normalizeTitle(b.title) === normalizeTitle(baseName(file.name)) &&
          Number(b.sizeBytes) === Number(file.size) &&
          !claimed.has(String(b.id)),
      );
      if (matchIdx !== -1) {
        bookId = catalog[matchIdx].id;
        existingIndex = matchIdx;
      }
    }

    if (existingIndex === -1) {
      // New file: assign the next free internal id.
      bookId = nextBookId(catalog);
      catalog.push({
        id: bookId,
        title: baseName(file.name),
        author: null,
        category: file.category,
        format: 'PDF',
        sizeBytes: file.size,
        driveModifiedTime: file.modifiedTime,
        removed: false,
      });
      added += 1;
    } else {
      const book = catalog[existingIndex];
      const changed =
        book.title !== baseName(file.name) ||
        book.category !== file.category ||
        book.sizeBytes !== file.size ||
        book.driveModifiedTime !== file.modifiedTime;
      if (changed || book.removed) {
        // Covers modified files AND moved files (category changed) AND
        // files that were previously safe-deleted and have come back.
        catalog[existingIndex] = {
          ...book,
          title: baseName(file.name),
          category: file.category,
          sizeBytes: file.size,
          driveModifiedTime: file.modifiedTime,
          removed: false,
        };
        updated += 1;
      }
    }

    newManifestFiles[file.driveFileId] = {
      bookId,
      name: file.name,
      mimeType: file.mimeType,
      size: file.size,
      modifiedTime: file.modifiedTime,
      category: file.category,
    };
  }

  // Safe delete: present in the old manifest but gone from Drive.
  let removed = 0;
  for (const driveId of Object.keys(oldManifestFiles)) {
    if (seenDriveIds.has(driveId)) continue;
    const bookId = driveIdToBookId[driveId];
    const idx = bookId
      ? catalog.findIndex((b) => String(b.id) === String(bookId))
      : -1;
    if (idx !== -1 && !catalog[idx].removed) {
      catalog[idx] = { ...catalog[idx], removed: true };
      removed += 1;
    }
  }

  db.writeBooksRaw(catalog, wrapped, meta);
  db.writeManifest({ files: newManifestFiles });
  const entry = {
    timestamp: new Date().toISOString(),
    added,
    updated,
    removed,
    total: driveFiles.length,
    errors: [],
  };
  db.writeSyncLog(entry);
  return entry;
}

/** Stream a Drive file's bytes (media download). Internal use only. */
async function getFileStream(driveFileId) {
  const drive = getDriveClient();
  const res = await drive.files.get(
    { fileId: driveFileId, alt: 'media' },
    { responseType: 'stream' },
  );
  return res.data;
}

/**
 * Link a known catalog book to its Drive file on demand (used by the
 * reader when the local manifest has no entry yet — e.g. a fresh deploy
 * whose manifest was never synced). Matches by title + size, writes the
 * manifest entry, and returns the Drive file id (internal only).
 */
async function linkBookFile(book) {
  const folderId = process.env.DRIVE_ROOT_FOLDER_ID;
  if (!folderId) return null;
  const files = await listBooksInFolder(folderId);
  const base = normalizeTitle(book.title);
  const size = Number(book.sizeBytes);
  const match =
    files.find(
      (f) => normalizeTitle(baseName(f.name)) === base && Number(f.size) === size,
    ) ||
    files.find((f) => normalizeTitle(baseName(f.name)) === base) ||
    files.find((f) => size > 0 && Number(f.size) === size);
  if (!match) return null;
  const manifest = db.readManifest();
  const entries = { ...(manifest.files || {}) };
  entries[match.driveFileId] = {
    bookId: book.id,
    name: match.name,
    mimeType: match.mimeType,
    size: match.size,
    modifiedTime: match.modifiedTime,
    category: match.category,
  };
  db.writeManifest({ files: entries });
  return match.driveFileId;
}

module.exports = {
  listBooksInFolder,
  sync,
  getDriveClient,
  getFileStream,
  linkBookFile,
};
