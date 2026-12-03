'use strict';

/**
 * env.js — tiny .env loader (no dependency).
 *
 * Reads `server/.env` (next to this file's parent dir) if present and sets
 * any variable not already present in process.env. Values are never logged.
 * Real secrets live only in .env, which is gitignored; the repo ships only
 * `.env.example` with empty placeholders.
 */
const fs = require('fs');
const path = require('path');

function loadEnv() {
  const envPath = path.join(__dirname, '..', '.env');
  let raw;
  try {
    raw = fs.readFileSync(envPath, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return; // No .env yet — env vars may come from the shell.
    throw err;
  }
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    // Strip a single pair of surrounding quotes, if present.
    if ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (key && !(key in process.env)) process.env[key] = value;
  }
}

module.exports = { loadEnv };
