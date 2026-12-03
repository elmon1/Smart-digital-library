'use strict';

/**
 * index.js — Smart Digital Library server (Express).
 *
 * Routes:
 *   GET  /api/health            — liveness + whether Gemini/sync are configured
 *   GET  /api/books             — catalog (overrides merged, removed hidden)
 *   GET  /api/books/:id         — one book
 *   GET  /api/categories        — categories with counts
 *   GET  /api/authors           — authors with counts
 *   GET  /api/books/:id/file    — stream the book PDF from Drive (see files.js)
 *   POST /api/librarian         — Gemini librarian (rate-limited; 503 if no key)
 *   POST /api/sync              — admin only, runs a Drive sync
 *   GET  /api/sync/status       — last sync log (or "never synced")
 *   GET  /api/admin/overrides   — admin only, list overrides
 *   POST /api/admin/overrides   — admin only, set/clear one override
 *
 * Static serving of the repo root is for local dev convenience only.
 * Paths that must never be served over HTTP (/server, /data, dotfiles)
 * are blocked before the static middleware — in particular the local-only
 * Drive manifest (data/drive-manifest.local.json) is never reachable.
 *
 * Errors are always answered as JSON, without stack traces (stacks can
 * contain secrets or internal paths).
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

// CORS: FRONTEND_ORIGIN configures the allowed origin. The default "*"
// is for local dev only — restrict it to the real frontend origin in prod.
const FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN || '*';
app.use(cors({ origin: FRONTEND_ORIGIN }));

app.use(express.json({ limit: '256kb' }));

// --- Public catalog API (never leaks internal Drive fields) -------------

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

// PDF streaming (registered here; see files.js for the implementation).
app.use(filesRouter);

// Book upload to Drive (see upload.js).
app.use(uploadRouter);

// Accounts, invites, approvals (see accounts.js).
app.use(accountsRouter);

// Chat room (see social.js).
app.use(socialRouter);

// Daily tasks, achievements, bookmarks, reading progress (see progress.js).
app.use(progressRouter);

// --- Librarian ------------------------------------------------------------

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

// --- Sync -----------------------------------------------------------------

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

// --- Admin overrides ------------------------------------------------------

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
  // Overrides only apply to books that exist in the catalog.
  if (!db.getBookById(id, { includeRemoved: true })) {
    return res.status(404).json({ error: 'Book not found.' });
  }
  const updated = db.setOverride(id, patch === undefined ? {} : patch);
  return res.json({ id, override: updated });
});

// --- Account backup (main admin only) -------------------------------------
// Accounts/invites live in data/app-data.local.json, which the host's
// ephemeral filesystem would wipe on restart — so the server also backs
// it up to Drive (sdl-app-data.json) and restores it at startup.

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

// --- Static frontend (local dev) ------------------------------------------
// Block server internals, data files, and dotfiles before serving anything.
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

// --- Errors ---------------------------------------------------------------
// Always JSON, never a stack trace (stacks can leak secrets/paths).
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const status = Number(err.status) || 500;
  // Log the message server-side only, with any key-like material redacted.
  console.error(`[${new Date().toISOString()}] ${req.method} ${req.path} -> ${status}: ${err.message}`);
  res.status(status).json({
    error: status >= 500 ? 'Internal server error.' : err.message || 'Request failed.',
  });
});

if (require.main === module) {
  (async () => {
    // Restore accounts/invites from the Drive backup before serving, so a
    // fresh deploy never starts with an empty store when a backup exists.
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
