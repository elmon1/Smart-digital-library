'use strict';

/**
 * appdata.js — مخزن JSON للمزايا الاجتماعية (حسابات، دعوات، شات،
 * مهام يومية، إنجازات، إشارات مرجعية).
 *
 * الملف: data/app-data.local.json — محلي فقط، gitignored، لا يُنشر أبداً.
 * يحوي hashes كلمات المرور وhashes توكنات الجلسات، فلا يُقدَّم عبر HTTP
 * ولا يُرفع لأي مكان. نفس نمط الكتابة الذرية في db.js (اكتب في ‎.tmp
 * ثم أعد التسمية).
 *
 * الشكل (مجمّد — توافقية كاملة مع النسخة الحية):
 *   {
 *     users:        [{ id, name, email, passwordHash, role, status,
 *                      createdAt, streak, lastLoginDate, points,
 *                      permissions? }],
 *     sessions:     [{ tokenHash, userId, createdAt }],
 *     invites:      [{ code, role, createdBy, createdAt, usedBy, usedAt }],
 *     chatMessages: [{ id, userId, userName, text, bookId, imageId,
 *                      status, createdAt }],
 *     chatUploads:  [{ id, userId, userName, filename, mimeType, size,
 *                      status, createdAt }],
 *     chatSeen:     { [userId]: { lastId, at } },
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
 * ملاحظة عن chatSeen: العقد يختصر قيمته بـ "lastMessageIndex"، لكن
 * الصيغة الحية الفعلية هي كائن { lastId, at } (يعتمد عليه منطق seenBy
 * في social.js) — أُبقيت الصيغة الحية حرفياً للتوافقية.
 *
 * الاستمرارية (لماذا يُنسخ هذا الملف إلى Drive): الاستضافة (الطبقة
 * المجانية في Render) نظام ملفاتها مؤقت — أي شيء يُكتب وقت التشغيل
 * يُفقد عند إعادة التشغيل أو إعادة النشر. الحسابات وأكواد الدعوات يجب
 * ألا تُفقد أبداً، فكل كتابة تُنسخ أيضاً إلى ملف JSON في مجلد Drive
 * الجذر (`sdl-app-data.json`)، ويستعيده السيرفر عند التشغيل عندما يكون
 * الملف المحلي مفقوداً. ملف النسخة ليس PDF، فالمزامنة تتجاهله تماماً.
 * يحوي hashes كلمات المرور وhashes توكنات الجلسات: يعيش في مجلد Drive
 * الخاص بالمستخدم، ولا يُقدَّم عبر HTTP أبداً، ولا يُنشر في git أبداً.
 */
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');

const REPO_ROOT = path.join(__dirname, '..', '..');
const APPDATA_PATH = path.join(REPO_ROOT, 'data', 'app-data.local.json');
const DRIVE_ID_PATH = path.join(REPO_ROOT, 'data', 'app-data-drive-id.local.json');
const DRIVE_BACKUP_NAME = 'sdl-app-data.json';

// حالة النسخة الاحتياطية (في الذاكرة فقط).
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
    // التخزين المؤقت تحسين فقط؛ النسخة تعمل بالبحث بالاسم بدونه.
  }
}

/** عميل Drive + مجلد الجذر، أو null عندما لا يكون Drive مضبوطاً. */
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
 * استعادة المخزن من نسخة Drive — فقط عندما لا يوجد الملف المحلي بعد
 * (نشر جديد / إعادة تشغيل). تعيد true إن استُعيد.
 * لا ترمي أبداً: فشل الاستعادة يعني فقط "ابدأ فارغاً".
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
 * رفع المخزن المحلي الحالي إلى Drive (إنشاء ملف النسخة أول مرة، ثم
 * تحديثه بعدها). لا يرمي أبداً — الأخطاء تُسجَّل في backupState
 * وتُكتب في السجل، فلا يمكن لفشل نسخة أن يكسر طلباً.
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

// نسخة مؤجلة بعد كل كتابة محلية (ثانيتان)، حتى تنهار دفعات الكتابات
// (تسجيل + دخول + مهمة) في رفع Drive واحد.
let backupTimer = null;
function scheduleBackup() {
  backupState.dirty = true;
  if (backupTimer) return;
  backupTimer = setTimeout(() => {
    backupTimer = null;
    backupToDrive().catch(() => {});
  }, 2000);
  // لا تُبقِ المؤقت العملية حية وحدها (المستمع يبقيها حية في الإنتاج).
  if (typeof backupTimer.unref === 'function') backupTimer.unref();
}

/** شبكة أمان: إعادة محاولة نسخة معلقة كل 5 دقائق أثناء عمل السيرفر. */
function startBackupLoop() {
  const timer = setInterval(() => {
    if (backupState.dirty) backupToDrive().catch(() => {});
  }, 5 * 60 * 1000);
  // الحلقة لا تُبقي العملية حية وحدها؛ مستمع السيرفر يفعل ذلك في الإنتاج.
  if (typeof timer.unref === 'function') timer.unref();
  return timer;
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
    chatSeen: {},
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
  fs.renameSync(tmp, APPDATA_PATH); // استبدال شبه ذري.
  // انسخ الحالة الجديدة إلى Drive حتى تنجو الحسابات/الدعوات من إعادة التشغيل.
  scheduleBackup();
}

/** التالي من الـ ids المتسلسلة لمجموعة، مثلاً nextId(data, 'user', 'u') => 'u7'. */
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
