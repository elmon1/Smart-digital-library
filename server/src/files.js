'use strict';

/**
 * files.js — بث PDF كتاب من Drive إلى القارئ.
 *
 * GET /api/books/:id/file
 *   1. البحث عن id الكتاب الداخلي (b1..b5) في الكتالوج المحلي.
 *   2. حل id ملف Drive من المانيفست المحلي فقط
 *      (data/drive-manifest.local.json) — لا من قيمة يرسلها العميل أبداً،
 *      ولا يُكشف في أي رد أو ترويسة.
 *   3. بث البايتات عبر Drive (alt=media) مع
 *      Content-Type: application/pdf و Content-Disposition: inline.
 *   4. إن غاب الكتاب أو إدخال المانيفست أو ملف Drive، الإجابة 404
 *      برسالة JSON صادقة.
 *
 * دعم Range: قارئ PDF.js يطلب أجزاء من الملف، فيُمرَّر ترويسة Range
 * إلى Drive ويُعاد 206 مع Content-Range. إن رفض Drive النطاق،
 * نعود للبث الكامل 200. حجم الملف الكلي يؤخذ من إدخال المانيفست.
 */
const express = require('express');
const db = require('./db');
const drive = require('./drive');

const router = express.Router();

/** تحليل "bytes=start-end" إلى { start, end }، أو null إن كان غير صالح. */
function parseRange(header, total) {
  if (!header || typeof total !== 'number' || total <= 0) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(header).trim());
  if (!m) return null;
  let start = m[1] === '' ? null : Number(m[1]);
  let end = m[2] === '' ? null : Number(m[2]);
  if (start === null && end === null) return null;
  if (start === null) {
    // لاحقة: آخر N بايت.
    start = Math.max(0, total - end);
    end = total - 1;
  } else {
    if (start >= total) return null;
    end = end === null || end >= total ? total - 1 : end;
  }
  if (start > end) return null;
  return { start, end };
}

router.get('/api/books/:id/file', async (req, res, next) => {
  try {
    const book = db.getBookById(req.params.id);
    if (!book) {
      return res.status(404).json({ error: 'Book not found.' });
    }

    const manifest = db.readManifest();
    const entry = Object.entries(manifest.files || {}).find(
      ([, value]) => value && String(value.bookId) === String(book.id),
    );
    let driveFileId = entry ? entry[0] : null;
    if (!driveFileId) {
      // نشر جديد: المانيفست لم يُزامَن أبداً — اربط الكتاب بملفه على
      // Drive عند الطلب بدل إفشال القارئ.
      driveFileId = await drive.linkBookFile(book);
    }
    if (!driveFileId) {
      return res.status(404).json({
        error: 'This book has no file linked yet. Run a Drive sync first.',
      });
    }

    const safeName = String(book.title || book.id).replace(/[^\w\s.-]/g, '').trim() || book.id;
    const total = entry && entry[1] && Number(entry[1].size) > 0
      ? Number(entry[1].size)
      : (Number(book.sizeBytes) > 0 ? Number(book.sizeBytes) : null);

    // محاولة Range أولاً (قارئ PDF يطلب أجزاء)؛ عند الفشل نعود للبث الكامل.
    const range = parseRange(req.get('range'), total);
    if (range) {
      try {
        const stream = await drive.getFileStream(driveFileId, {
          headers: { Range: `bytes=${range.start}-${range.end}` },
        });
        res.status(206);
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename="${safeName}.pdf"`);
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${total}`);
        res.setHeader('Content-Length', String(range.end - range.start + 1));
        stream.on('error', next);
        stream.pipe(res);
        return;
      } catch (err) {
        if (err && (err.code === 404 || err.response?.status === 404)) {
          return res.status(404).json({ error: 'The book file is not available on Drive.' });
        }
        // Drive رفض النطاق (مثلاً 416) — العودة للبث الكامل أدناه.
      }
    }

    let stream;
    try {
      stream = await drive.getFileStream(driveFileId);
    } catch (err) {
      if (err && (err.code === 404 || err.response?.status === 404)) {
        return res.status(404).json({ error: 'The book file is not available on Drive.' });
      }
      throw err;
    }

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${safeName}.pdf"`);
    res.setHeader('Accept-Ranges', 'bytes');
    if (total) res.setHeader('Content-Length', String(total));
    stream.on('error', next);
    stream.pipe(res);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
