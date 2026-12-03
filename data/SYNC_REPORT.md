# Sync Report — Phase 1 Inventory

**Date:** 2026-12-03
**Source:** Google Drive (verified in Phase 1 discovery)
**Status:** Inventory verified; sync engine rules documented below.

---

## 1. Folder choice

The library root is the **NEW folder «كتب»**, created **2026-12-03 03:04** inside the folder **«ملفاتي»**.

### Why the old folder was rejected

There is an older folder also named «كتب» from **April 2026**, nested inside **«المحاسبه pdf»**. It contains **28 sales/accounting PDFs** — a different collection entirely (sales/accounting, not the book library). It must NOT be used as the library root.

- ✅ Use: `ملفاتي / كتب` (new, created 2026-12-03 03:04)
- ❌ Do NOT use: `المحاسبه pdf / كتب` (old, April 2026, 28 sales/accounting PDFs)

---

## 2. Real inventory

Exactly **1 category** and **5 books, ALL PDF**. No EPUB, no TXT yet.

| # | Book | Author | Category | Size (bytes) | Format |
|---|------|--------|----------|--------------|--------|
| 1 | العهد الأخير | لؤي فائز فلمبان | رعب | 16,418,081 | PDF |
| 2 | مخطوطة بن إسحاق - مدينة الموتى | حسن الجندي | رعب | 1,458,129 | PDF |
| 3 | جمنون | نادية الشهري | رعب | 5,105,235 | PDF |
| 4 | اكتب حتى لا أصاب بالجنون | Unknown — author is NOT in the filename; do not invent one | رعب | 3,730,121 | PDF |
| 5 | ليطمئن قلبي | أدهم شرقاوي | رعب | 976,126 | PDF |

### Category note

The category for all 5 books is **«رعب»** exactly as stored in Drive, even though book #5 («ليطمئن قلبي») looks miscategorised. Keep it as-is — the category comes from the Drive folder, not from a judgement about the book's content. Do not re-categorise without the user's explicit decision.

### Author note

Book #4 («اكتب حتى لا أصاب بالجنون») has **no author in its filename**. Its author is recorded as unknown. Do not invent an author for it.

---

## 3. What is NOT in Drive

- **No descriptions** — descriptions shown in the UI are honest placeholders only.
- **No page counts** — no page-count data exists for any book.
- **No covers** — covers in the UI are typographic CSS, not real cover images.
- **No EPUB / TXT** — all 5 books are PDF only.

Do not invent descriptions, page counts, covers, or authors that are not in Drive.

---

## 4. Sync rules

- **Dedupe:** a file already present in `data/books.json` (matched by Drive file identity) is never added twice.
- **Safe-delete:** deleting a book from Drive does not silently wipe its record; removals are handled safely (flagged/reviewed, not destructive by default). The exact safe-delete behaviour lives in the sync code under `server/`.
- **Manifest is local-only:** the sync manifest (`data/drive-manifest.local.json`) is gitignored and never committed to the repo. It tracks Drive state on the machine that runs the sync.
- **No book files in the repo:** book files (PDF/EPUB/MOBI) are never committed. The repo holds metadata only (`data/books.json`).
- **No secrets in the repo:** no Drive file IDs, Drive links, or Gemini API keys are stored in any committed file. Folder IDs and keys live in environment variables only.
- **One-shot sync:** `cd server && npm run sync` runs a single sync pass.
