'use strict';

/**
 * sync.js — one-shot Drive sync CLI.
 *
 * Usage:  npm run sync        (from server/)
 *         node scripts/sync.js
 *
 * Loads .env, runs drive.sync(), prints a summary
 * (added / updated / removed counts), exits 0 on success and 1 on error
 * (e.g. missing credentials, with a clear message). Never prints secrets.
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
