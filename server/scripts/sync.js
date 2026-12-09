'use strict';

/**
 * sync.js — مزامنة Drive لمرة واحدة من سطر الأوامر.
 *
 * الاستخدام:  npm run sync        (من server/)
 *             node scripts/sync.js
 *
 * يحمّل ‎.env، يشغّل drive.sync()، يطبع ملخصاً (عدد المضاف /
 * المحدَّث / المحذوف)، يخرج 0 عند النجاح و1 عند الخطأ (مثلاً غياب
 * بيانات الاعتماد، برسالة واضحة). لا يطبع أسراراً أبداً.
 */
const { loadEnv } = require('../src/env');
loadEnv();

const drive = require('../src/drive');

async function main() {
  try {
    const result = await drive.sync();
    console.log(
      `Sync complete: ${result.added} added, ${result.updated} updated, ` +
        `${result.removed} removed, ${result.total} files in Drive ` +
        `(${result.timestamp}).`,
    );
    process.exit(0);
  } catch (err) {
    console.error(`Sync failed: ${err.message}`);
    process.exit(1);
  }
}

main();
