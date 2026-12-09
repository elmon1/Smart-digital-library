'use strict';

/**
 * drive.js — مزامنة Google Drive (googleapis).
 *
 * المصادقة (OAuth أولاً، ثم service account):
 *   1. OAuth: GOOGLE_OAUTH_CLIENT_ID / GOOGLE_OAUTH_CLIENT_SECRET /
 *      GOOGLE_OAUTH_REFRESH_TOKEN (حساب مالك المكتبة). تُستخدم كلما
 *      وُجدت، لأن الرفع يجب أن يكون مملوكاً للمالك: حساب الخدمة يملك
 *      ما ينشئه وليس له حصة تخزين، فالرفع يفشل بـ 403 تحته.
 *   2. Service account: GOOGLE_SERVICE_ACCOUNT_JSON = مسار ملف مفتاح
 *      حساب خدمة. القراءة تعمل؛ الرفع لا يعمل.
 * إن لم يُضبط أيٌّ منهما، المزامنة ترمي خطأً واضحاً (ولا تُسقط السيرفر
 * عند التشغيل — باقي الـ API يواصل تقديم البيانات المحلية).
 *
 * نموذج المزامنة:
 *   - listBooksInFolder(folderId) يسرد الملفات، ويتعمق مستوىً واحداً
 *     في المجلدات الفرعية؛ اسم كل مجلد فرعي يصبح تصنيف الكتب بداخله.
 *     الملفات في جذر المجلد تأخذ التصنيف "عام" ما لم يمرر المتصل
 *     تصنيفاً افتراضياً. النتائج تُزال تكراراتها حسب id ملف Drive.
 *     تُجمع ملفات PDF فقط حالياً.
 *   - sync() يقارن سرد Drive بالمانيفست المحلي
 *     (data/drive-manifest.local.json — gitignored، لا يُنشر أبداً)
 *     ويكتشف الملفات الجديدة / المعدّلة / المنقولة / المحذوفة، ويحدّث
 *     data/books.json، ويعيد كتابة المانيفست، ويكتب سجل مزامنة في
 *     data/sync-log.json بالوقت والعدّادات.
 *   - الحذف الآمن: الملف الذي اختفى من Drive لا يُحذف من books.json —
 *     يُعلَّم صفه `removed: true` (ويخفيه db.getBooks عن الـ API العام).
 *     ويمكن استعادته بمزامنة لاحقة إن عاد الملف.
 *
 * الأمان: ids ملفات Drive وأي روابط Drive داخلية فقط. تعيش في
 * المانيفست المحلي ولا تظهر في ردود الـ API ولا السجلات ولا رسائل الخطأ.
 */
const fs = require('fs');
const { google } = require('googleapis');
const db = require('./db');

const SCOPES = ['https://www.googleapis.com/auth/drive'];

// تُزامَن ملفات PDF فقط حالياً. لدعم صيغ أخرى لاحقاً، وسّع هذه
// القائمة ومعالجة كل صيغة في مسار بث الملفات.
const SUPPORTED_MIME_TYPES = new Set(['application/pdf']);

let driveClient = null;

function buildAuth() {
  // OAuth أولاً عند ضبطه: الرفع يجب أن يكون مملوكاً لحساب مالك
  // المكتبة. حساب الخدمة يملك الملفات التي ينشئها وليس له حصة
  // تخزين، فكل رفع يفشل بـ 403 ("Service Accounts do not have
  // storage quota"). مع refresh token المالك تكون الملفات مملوكة
  // للمالك وتُحسب على حصته — فيعمل الرفع. القراءة تعمل بأيٍّ منهما.
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET;
  const refreshToken = process.env.GOOGLE_OAUTH_REFRESH_TOKEN;
  if (clientId && clientSecret && refreshToken) {
    const oauth2 = new google.auth.OAuth2(clientId, clientSecret);
    oauth2.setCredentials({ refresh_token: refreshToken });
    return oauth2;
  }

  // Service account: GOOGLE_SERVICE_ACCOUNT_JSON قد يكون مسار ملف،
  // أو محتوى JSON الخام نفسه (مفيد على مضيفين مثل Render حيث الأسرار
  // متغيرات بيئة لا ملفات). GOOGLE_SERVICE_ACCOUNT_JSON_CONTENT
  // (JSON خام) مقبول أيضاً.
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

/** إنشاء عميل Drive بتكاسل (وتخزينه مؤقتاً). */
function getDriveClient() {
  if (!driveClient) {
    driveClient = google.drive({ version: 'v3', auth: buildAuth() });
  }
  return driveClient;
}

/** سرد أبناء مجلد واحد المباشرين (ملفات + مجلدات فرعية)، مع ترقيم الصفحات. */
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
 * سرد ملفات الكتب تحت مجلد Drive.
 * يتعمق مستوىً واحداً: المجلدات الفرعية تُعامل كتصنيفات (اسم المجلد
 * الفرعي هو التصنيف). الملفات في جذر المجلد تستخدم `defaultCategory`.
 * تُزال التكرارات حسب id ملف Drive. تُعاد ملفات PDF فقط.
 *
 * تعيد: [{ driveFileId, name, mimeType, size, modifiedTime, category }]
 * (driveFileId داخلي — يجب ألا يكشفه المتصلون عبر الـ API أبداً.)
 */
async function listBooksInFolder(folderId, defaultCategory = 'عام') {
  if (!folderId) {
    throw new Error('DRIVE_ROOT_FOLDER_ID is not configured.');
  }
  const drive = getDriveClient();
  const byId = new Map();

  const addFile = (file, category) => {
    if (!SUPPORTED_MIME_TYPES.has(file.mimeType)) return; // تخطَّ غير PDF حالياً.
    if (byId.has(file.id)) return; // إزالة التكرار حسب id ملف Drive.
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
      // مستوى واحد من التعمق: اسم المجلد الفرعي = التصنيف.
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

/** التالي من ids الكتب الداخلية الحرة (b1, b2, ...) حسب الكتالوج الحالي. */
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
 * تطبيع عنوان للمطابقة التقريبية: حروف عربية تُكتب غالباً بأشكال
 * مختلفة (أ/إ/آ -> ا، ة -> ه، ى -> ي)، تُزال التشكيلات، وتُدمج
 * الشرطات/المسافات. المساواة الدقيقة تفشل كثيراً مع أسماء ملفات Drive
 * (مثلاً "بن اسحاق" مقابل "بن إسحاق")، فالمطابقة يجب أن تكون متسامحة —
 * والحجم هو الفيصل القوي.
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
 * مزامنة كاملة: Drive -> books.json + المانيفست المحلي + سجل المزامنة.
 * تعيد سجل المزامنة { timestamp, added, updated, removed, total, errors }.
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

  // driveFileId -> book id، من المانيفست السابق.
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
      // نشر جديد: المانيفست المحلي فارغ، فطابِق بالعنوان + الحجم بدل
      // إنشاء صف مكرر لكتاب يعرفه الكتالوج أصلاً (يحافظ على المؤلفين
      // والأوصاف سليمة).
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
      // ملف جديد: أسند التالي من الـ ids الداخلية الحرة.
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
        // يغطي الملفات المعدّلة والمنقولة (تغيّر التصنيف) والملفات
        // المحذوفة بأمان سابقاً التي عادت.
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

  // الحذف الآمن: موجود في المانيفست القديم وغائب عن Drive.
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

/** بث بايتات ملف Drive (تنزيل media). للاستخدام الداخلي فقط. */
async function getFileStream(driveFileId, options = {}) {
  const drive = getDriveClient();
  const res = await drive.files.get(
    { fileId: driveFileId, alt: 'media' },
    { responseType: 'stream', ...(options.headers ? { headers: options.headers } : {}) },
  );
  return res.data;
}

/**
 * ربط كتاب معروف في الكتالوج بملفه على Drive عند الطلب (يستخدمه
 * القارئ عندما لا يحوي المانيفست المحلي إدخالاً بعد — مثلاً نشر جديد
 * لم تُزامَن مانيفسته أبداً). يطابق بالعنوان + الحجم، ويكتب إدخال
 * المانيفست، ويعيد id ملف Drive (داخلي فقط).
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
