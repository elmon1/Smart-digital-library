'use strict';

/**
 * appdata.js — JSON-file store for the social features (accounts, invites,
 * chat, daily tasks, achievements, bookmarks).
 *
 * File: data/app-data.local.json — LOCAL ONLY, gitignored, never committed.
 * It holds password hashes and session-token hashes, so it must never be
 * served over HTTP and never be uploaded anywhere. Same atomic-write
 * pattern as db.js (write to .tmp, then rename).
 *
 * Shape:
 *   {
 *     users:        [{ id, name, email, passwordHash, role, status,
 *                      createdAt, streak, lastLoginDate, points }],
 *     sessions:     [{ tokenHash, userId, createdAt }],
 *     invites:      [{ code, createdBy, createdAt, usedBy, usedAt }],
 *     chatMessages: [{ id, userId, userName, text, bookId, status, createdAt }],
 *     chatUploads:  [{ id, userId, userName, filename, mimeType, size,
 *                      status, createdAt }],
 *     tasks:        { [userId]: { [YYYY-MM-DD]: { [taskId]: { completed, at },
 *                                  progress: { pages: n } } } },
 *     counters:     { [userId]: { streak_days, pages_read, books_finished,
 *                                  tasks_done, chat_messages, bookmarks,
 *                                  favorites, night_reads } },
 *     achievements: { [userId]: [achievementId, ...] },
 *     bookmarks:    [{ id, userId, bookId, page, style, note, createdAt }],
 *     seq:          { user: n, message: n, upload: n, bookmark: n }
 *   }
 *
 * PERSISTENCE (why this file backs up to Drive): the hosting (Render free
 * tier) has an ephemeral filesystem — anything written at runtime is lost
 * when the service restarts or redeploys. Accounts and invite codes must
 * NEVER be lost, so every write is also backed up to a JSON file in the
 * Drive root folder (`sdl-app-data.json`), and the server restores it on
 * startup when the local file is missing. The backup file is NOT a PDF,
 * so the book sync ignores it completely. It holds password hashes and
 * session-token hashes: it lives in the user's private Drive folder, is
 * never served over HTTP, and is never committed to git.
 */
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');

const REPO_ROOT = path.join(__dirname, '..', '..');
const APPDATA_PATH = path.join(REPO_ROOT, 'data', 'app-data.local.json');
const DRIVE_ID_PATH = path.join(REPO_ROOT, 'data', 'app-data-drive-id.local.json');
const DRIVE_BACKUP_NAME = 'sdl-app-data.json';

// Backup state (in-memory only).
const backupState = {
  configured: false,
  driveFileId: null,
  lastBackupAt: null,
  lastError: null,
  dirty: false,
};

function readDriveIdCache() {
  try {
    const raw = JSON.parse(fs.readFileSync(DRIVE_ID_PATH, 'utf8'));
    return raw && raw.driveFileId ? String(raw.driveFileId) : null;
  } catch (err) {
    return null;
  }
}

function writeDriveIdCache(driveFileId) {
  try {
    fs.mkdirSync(path.dirname(DRIVE_ID_PATH), { recursive: true });
    fs.writeFileSync(DRIVE_ID_PATH, JSON.stringify({ driveFileId }) + '\n', 'utf8');
  } catch (err) {
    // Cache is an optimization only; the backup still works by name lookup.
  }
}

/** Drive client + root folder, or null when Drive is not configured. */
function getDriveBackupTarget() {
  const folderId = process.env.DRIVE_ROOT_FOLDER_ID;
  if (!folderId) return null;
  try {
    const drive = require('./drive').getDriveClient();
    backupState.configured = true;
    return { drive, folderId };
  } catch (err) {
    backupState.configured = false;
    backupState.lastError = `Drive client unavailable: ${err.message}`;
    return null;
  }
}

async function findBackupFile(drive, folderId) {
  const res = await drive.files.list({
    q: `'${folderId}' in parents and name = '${DRIVE_BACKUP_NAME}' and trashed = false`,
    fields: 'files(id, name, modifiedTime)',
    pageSize: 5,
  });
  const files = res.data.files || [];
  return files.length ? files[0] : null;
}

function streamToString(stream) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    stream.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
    stream.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    stream.on('error', reject);
  });
}

/**
 * Restore the store from the Drive backup — only when the local file does
 * not exist yet (fresh deploy / restart). Returns true if restored.
 * Never throws: a failed restore just means "start empty".
 */
async function restoreFromDrive() {
  try {
    if (fs.existsSync(APPDATA_PATH)) return false;
    const target = getDriveBackupTarget();
    if (!target) return false;
    const { drive, folderId } = target;
    const cachedId = readDriveIdCache();
    let fileId = cachedId;
    if (!fileId) {
      const found = await findBackupFile(drive, folderId);
      if (!found) return false;
      fileId = found.id;
      writeDriveIdCache(fileId);
    }
    const res = await drive.files.get(
      { fileId, alt: 'media' },
      { responseType: 'stream' },
    );
    const text = await streamToString(res.data);
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
    fs.mkdirSync(path.dirname(APPDATA_PATH), { recursive: true });
    fs.writeFileSync(APPDATA_PATH, JSON.stringify(parsed, null, 2) + '\n', 'utf8');
    backupState.driveFileId = fileId;
    backupState.lastBackupAt = new Date().toISOString();
    return true;
  } catch (err) {
    backupState.lastError = `Restore failed: ${err.message}`;
    return false;
  }
}

/**
 * Upload the current local store to Drive (create the backup file on first
 * run, update it afterwards). Never throws — errors are recorded in
 * backupState and logged, so a failed backup can never break a request.
 */
let backupChain = Promise.resolve();
async function backupToDrive() {
  backupChain = backupChain.then(async () => {
    try {
      if (!fs.existsSync(APPDATA_PATH)) return false;
      const target = getDriveBackupTarget();
      if (!target) return false;
      const { drive, folderId } = target;
      const content = fs.readFileSync(APPDATA_PATH, 'utf8');
      const media = { mimeType: 'application/json', body: Readable.from([Buffer.from(content, 'utf8')]) };
      let fileId = backupState.driveFileId || readDriveIdCache();
      if (!fileId) {
        const found = await findBackupFile(drive, folderId);
        fileId = found ? found.id : null;
      }
      if (fileId) {
        await drive.files.update({ fileId, media, fields: 'id, modifiedTime' });
      } else {
        const created = await drive.files.create({
          requestBody: { name: DRIVE_BACKUP_NAME, parents: [folderId], mimeType: 'application/json' },
          media,
          fields: 'id',
        });
        fileId = created.data.id;
        writeDriveIdCache(fileId);
      }
      backupState.driveFileId = fileId;
      backupState.lastBackupAt = new Date().toISOString();
      backupState.lastError = null;
      backupState.dirty = false;
      return true;
    } catch (err) {
      backupState.lastError = `Backup failed: ${err.message}`;
      backupState.dirty = true;
      console.error(`[appdata] Drive backup failed: ${err.message}`);
      return false;
    }
  });
  return backupChain;
}

// Debounced backup after each local write (2s), so bursts of writes
// (register + login + task) collapse into one Drive upload.
let backupTimer = null;
function scheduleBackup() {
  backupState.dirty = true;
  if (backupTimer) return;
  backupTimer = setTimeout(() => {
    backupTimer = null;
    backupToDrive().catch(() => {});
  }, 2000);
}

/** Safety net: retry a pending backup every 5 minutes while the server runs. */
function startBackupLoop() {
  setInterval(() => {
    if (backupState.dirty) backupToDrive().catch(() => {});
  }, 5 * 60 * 1000);
  if (typeof setInterval === 'function' && setInterval.unref) {
    // Keep the loop from holding the process open in tests; the server's
    // own listener keeps it alive in production.
  }
}

function getBackupStatus() {
  return {
    configured: Boolean(process.env.DRIVE_ROOT_FOLDER_ID),
    driveFileName: DRIVE_BACKUP_NAME,
    driveFileId: backupState.driveFileId || readDriveIdCache(),
    lastBackupAt: backupState.lastBackupAt,
    lastError: backupState.lastError,
    pendingChanges: backupState.dirty,
  };
}

function defaultData() {
  return {
    users: [],
    sessions: [],
    invites: [],
    chatMessages: [],
    chatUploads: [],
    tasks: {},
    counters: {},
    achievements: {},
    bookmarks: [],
    seq: { user: 0, message: 0, upload: 0, bookmark: 0 },
  };
}

function readAppData() {
  try {
    const raw = JSON.parse(fs.readFileSync(APPDATA_PATH, 'utf8'));
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return defaultData();
    const data = { ...defaultData(), ...raw };
    data.seq = { ...defaultData().seq, ...(raw.seq || {}) };
    return data;
  } catch (err) {
    if (err.code === 'ENOENT') return defaultData();
    throw err;
  }
}

function writeAppData(data) {
  fs.mkdirSync(path.dirname(APPDATA_PATH), { recursive: true });
  const tmp = `${APPDATA_PATH}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, APPDATA_PATH); // Atomic-ish replace.
  // Back the new state up to Drive so accounts/invites survive restarts.
  scheduleBackup();
}

/** Next sequential id for a collection, e.g. nextId(data, 'user', 'u') => 'u7'. */
function nextId(data, key, prefix) {
  data.seq[key] = (data.seq[key] || 0) + 1;
  return `${prefix}${data.seq[key]}`;
}

function todayStr(date) {
  const d = date || new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function yesterdayStr() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return todayStr(d);
}

module.exports = {
  APPDATA_PATH,
  readAppData,
  writeAppData,
  nextId,
  todayStr,
  yesterdayStr,
  defaultData,
  restoreFromDrive,
  backupToDrive,
  startBackupLoop,
  getBackupStatus,
};
