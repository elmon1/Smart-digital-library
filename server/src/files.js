'use strict';

/**
 * files.js — stream a book PDF from Drive to the reader.
 *
 * GET /api/books/:id/file
 *   1. Look up the internal book id (b1..b5) in the local catalog.
 *   2. Resolve the Drive file id from the LOCAL-ONLY manifest
 *      (data/drive-manifest.local.json) — never from a client-supplied
 *      value, and never expose it in any response or header.
 *   3. Stream the bytes via Drive (alt=media) with
 *      Content-Type: application/pdf and Content-Disposition: inline.
 *   4. If the book, the manifest entry, or the Drive file is missing,
 *      answer 404 with an honest JSON message.
 */
const express = require('express');
const db = require('./db');
const drive = require('./drive');

const router = express.Router();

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
      // Fresh deploy: the manifest was never synced — link the book to
      // its Drive file on demand instead of failing the reader.
      driveFileId = await drive.linkBookFile(book);
    }
    if (!driveFileId) {
      return res.status(404).json({
        error: 'This book has no file linked yet. Run a Drive sync first.',
      });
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

    const safeName = String(book.title || book.id).replace(/[^\w\s.-]/g, '').trim() || book.id;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${safeName}.pdf"`);
    stream.on('error', next);
    stream.pipe(res);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
