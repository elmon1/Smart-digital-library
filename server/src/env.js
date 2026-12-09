'use strict';

/**
 * env.js — محمّل ‎.env صغير بلا اعتماديات.
 *
 * يقرأ `server/.env` (بجوار مجلد هذا الملف) إن وُجد، ويضبط أي متغير غير
 * موجود أصلاً في process.env. القيم لا تُسجَّل أبداً في السجلات.
 * الأسرار الحقيقية تعيش في ‎.env فقط، وهو gitignored؛ الريبو يشحن
 * `.env.example` بقوالب فارغة فقط.
 */
const fs = require('fs');
const path = require('path');

function loadEnv() {
  const envPath = path.join(__dirname, '..', '.env');
  let raw;
  try {
    raw = fs.readFileSync(envPath, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return; // لا ‎.env بعد — قد تأتي المتغيرات من الشل.
    throw err;
  }
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    // إزالة زوج واحد من علامات التنصيص المحيطة، إن وُجد.
    if ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (key && !(key in process.env)) process.env[key] = value;
  }
}

module.exports = { loadEnv };
