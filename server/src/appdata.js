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
 */
const fs = require('fs');
const path = require('path');

const REPO_ROOT = path.join(__dirname, '..', '..');
const APPDATA_PATH = path.join(REPO_ROOT, 'data', 'app-data.local.json');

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
};
