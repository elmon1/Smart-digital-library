# المكتبة الرقمية الذكية — Smart Digital Library

> مكتبة رقمية شخصية: تصفّح كتبك، ابحث فيها، واحصل على ملخصات وتوصيات بالذكاء الاصطناعي.
> واجهة ثابتة (Static Frontend) + خادم Node.js/Express للمزامنة مع Google Drive وخدمة Gemini + قاعدة بيانات JSON بسيطة.

> A personal smart digital library: browse your books, search them, and get AI summaries and recommendations.
> Static frontend + Node.js/Express backend for Google Drive sync and Gemini + a simple JSON database.

---

## نظرة عامة | Overview

المكتبة الرقمية الذكية منصة شخصية لإدارة مكتبة كتب رقمية مخزّنة في Google Drive:

- **تصفّح وبحث:** عرض الكتب حسب التصنيف، وبحث ضبابي (Fuzzy Search) يعمل حتى بدون خادم.
- **ملخصات وتوصيات بالذكاء الاصطناعي:** عبر Gemini (النموذج الافتراضي `gemini-3.5-flash-lite`) من خلال خادم وسيط — مفتاح API لا يظهر أبدًا في الواجهة.
- **مزامنة مع Google Drive:** الخادم يزامن مجلد المكتبة في Drive مع قاعدة البيانات المحلية، مع منع التكرار وحذف آمن.
- **بث الملفات:** قراءة الكتب عبر الخادم دون رفع ملفات الكتب نفسها إلى المستودع.

The Smart Digital Library is a personal platform for managing a digital book library stored in Google Drive:

- **Browse & search:** browse books by category, with fuzzy search that works even when the backend is offline.
- **AI summaries & recommendations:** via Gemini (default model `gemini-3.5-flash-lite`) through a backend proxy — the API key never appears in the frontend.
- **Google Drive sync:** the server syncs the Drive library folder with the local database, with deduplication and safe-delete.
- **File streaming:** read books through the server without ever committing book files to the repo.

---

## المخزون الحقيقي | Real Inventory

> تم التحقق منه في المرحلة الأولى (Phase 1) بتاريخ 2026-12-03 من Google Drive.
> Verified in Phase 1 discovery on 2026-12-03 from Google Drive.

المكتبة حاليًا تحتوي على **تصنيف واحد و5 كتب، كلها PDF** — لا يوجد EPUB أو TXT بعد.
The library currently contains **exactly 1 category and 5 books, all PDF** — no EPUB or TXT yet.

| # | الكتاب | المؤلف | التصنيف | الحجم (بايت) | الصيغة |
|---|--------|--------|---------|-------------|--------|
| 1 | العهد الأخير | لؤي فائز فلمبان | رعب | 16,418,081 | PDF |
| 2 | مخطوطة بن إسحاق - مدينة الموتى | حسن الجندي | رعب | 1,458,129 | PDF |
| 3 | جمنون | نادية الشهري | رعب | 5,105,235 | PDF |
| 4 | اكتب حتى لا أصاب بالجنون | غير معروف (المؤلف غير مذكور في اسم الملف) | رعب | 3,730,121 | PDF |
| 5 | ليطمئن قلبي | أدهم شرقاوي | رعب | 976,126 | PDF |

**ملاحظات مهمة:**

- التصنيف لجميع الكتب الخمسة هو **«رعب»** كما هو مخزّن في Drive — حتى لو بدا الكتاب الخامس في غير مكانه، يُحفظ التصنيف كما هو لأن مصدره مجلد Drive.
- الكتاب رقم 4 مؤلفه **غير معروف** — لم يُذكر في اسم الملف، ولم يُخترع له مؤلف.
- لا توجد في Drive: أوصاف للكتب، أو عدد صفحات، أو أغلفة — الأوصاف في الواجهة عبارات تمهيدية صادقة (Placeholders)، والأغلفة حروفية (Typographic CSS) وليست صورًا حقيقية.
- مجلد المكتبة هو المجلد الجديد **«كتب»** الذي أُنشئ بتاريخ 2026-12-03 03:04 داخل مجلد «ملفاتي». لا يُستخدم مجلد «كتب» القديم (أبريل 2026) داخل «المحاسبه pdf» — فهو مجموعة مختلفة (28 ملف PDF في المبيعات/المحاسبة).

**Important notes:**

- The category for all 5 books is **«رعب»** exactly as stored in Drive — even though book #5 looks miscategorised, it is kept as-is because the category comes from the Drive folder.
- Book #4's author is **unknown** — it is not in the filename, and no author was invented for it.
- Drive contains no book descriptions, page counts, or covers — descriptions in the UI are honest placeholders, and covers are typographic CSS, not real images.
- The library root is the NEW folder **«كتب»** created 2026-12-03 03:04 inside the folder «ملفاتي». Do NOT use the old April 2026 «كتب» folder inside «المحاسبه pdf» — that is a different nested collection (28 sales/accounting PDFs).

---

## البنية | Architecture

```
┌─────────────────────────┐
│  Frontend (Static)      │  HTML / CSS / JS — لا خطوة بناء (No build step)
│  GitHub Pages           │  بحث ضبابي محلي يعمل دون خادم
└───────────┬─────────────┘
            │  HTTP /api/*
            ▼
┌─────────────────────────┐
│  Backend (Node.js /     │
│  Express) — server/     │  REST API + بث الملفات + وسيط Gemini
└──┬──────────┬───────┬───┘
   │          │       │
   ▼          ▼       ▼
┌──────┐ ┌─────────┐ ┌──────────────────┐
│ DB   │ │ AI      │ │ Drive Integration│
│ data/│ │ Service │ │ + Sync Engine    │
│ books│ │ Gemini  │ │ Google Drive API │
│ .json│ │ (proxy) │ │ + manifest محلي │
└──────┘ └─────────┘ └──────────────────┘
                              │
                              ▼
                    ┌──────────────────┐
                    │ Auth             │
                    │ ADMIN_TOKEN      │
                    │ (لعمليات الإدارة │
                    │  والمزامنة فقط)  │
                    └──────────────────┘
```

- **Frontend:** واجهة ثابتة قابلة للنشر على GitHub Pages. تستدعي نقاط `/api/*` في الخادم؛ وعندما يكون الخادم غير متصل تعمل بشكل مستقل بالبحث المحلي.
- **Backend:** خادم Node.js/Express في `server/` — مزامنة Drive + وسيط Gemini + بث الملفات.
- **DB:** قاعدة بيانات ملف JSON في `data/books.json`.
- **AI Service:** Gemini عبر الخادم فقط (المفتاح في متغيرات البيئة، لا يصل إلى المتصفح أبدًا).
- **Drive Integration / Sync Engine:** مزامنة مجلد Drive مع قاعدة البيانات، مع منع التكرار (Dedupe) وحذف آمن وملف Manifest محلي فقط (لا يُرفع إلى Git).
- **Auth:** رمز إدارة `ADMIN_TOKEN` لعمليات الإدارة والمزامنة فقط.

- **Frontend:** static site, deployable to GitHub Pages. It calls the backend's `/api/*` endpoints; when the backend is offline it works standalone with local fuzzy search.
- **Backend:** Node.js/Express server in `server/` — Drive sync + Gemini proxy + file streaming.
- **DB:** JSON file database at `data/books.json`.
- **AI Service:** Gemini via the server only (key in environment variables, never reaches the browser).
- **Drive Integration / Sync Engine:** syncs the Drive folder with the database, with deduplication, safe-delete, and a local-only manifest (never committed to Git).
- **Auth:** an `ADMIN_TOKEN` for admin and sync operations only.

---

## التشغيل | How to Run

### الواجهة وحدها (بدون خادم) | Frontend alone (no backend)

```bash
# من جذر المشروع / from the project root
python3 -m http.server 8000
# ثم افتح / then open: http://localhost:8000
```

أي خادم ثابت يكفي (مثل `npx serve` أو أي استضافة ثابتة). البحث المحلي يعمل دون خادم؛ أما الملخصات والمزامنة فتتطلب الخادم.
Any static server works (e.g. `npx serve` or any static host). Local search works without a server; summaries and sync require the backend.

### الخادم | Backend

```bash
cd server
npm install
cp .env.example .env
# املأ في .env: GEMINI_API_KEY و DRIVE_ROOT_FOLDER_ID و ADMIN_TOKEN
# Fill in .env: GEMINI_API_KEY, DRIVE_ROOT_FOLDER_ID, ADMIN_TOKEN
npm run dev
```

مزامنة لمرة واحدة (One-shot sync):

```bash
cd server
npm run sync
```

> ⚠️ لا تلتزم ملف `.env` أبدًا في Git. المفاتيح في متغيرات البيئة فقط.
> ⚠️ Never commit `.env` to Git. Keys live in environment variables only.

---

## إعداد Google Drive | Drive Setup

1. أنشئ حساب خدمة (Service Account) في Google Cloud، أو استخدم OAuth — حسب إعداد الخادم في `server/`.
2. شارك مجلد المكتبة في Drive مع حساب الخدمة (أو امنح وصول OAuth).
3. ضع معرّف مجلد المكتبة في متغير البيئة `DRIVE_ROOT_FOLDER_ID`.
4. مجلد المكتبة هو المجلد الجديد «كتب» (داخل «ملفاتي») — وليس مجلد «كتب» القديم داخل «المحاسبه pdf».

1. Create a Service Account in Google Cloud, or use OAuth — per the server setup in `server/`.
2. Share the Drive library folder with the service account (or grant OAuth access).
3. Put the library folder ID in the `DRIVE_ROOT_FOLDER_ID` environment variable.
4. The library folder is the NEW «كتب» folder (inside «ملفاتي») — not the old «كتب» folder inside «المحاسبه pdf».

## إعداد Gemini | Gemini Setup

1. احصل على مفتاح Gemini من Google AI Studio.
2. ضعه في متغير البيئة `GEMINI_API_KEY` فقط — لا تضعه أبدًا في كود الواجهة أو في أي ملف يُرفع إلى Git.
3. النموذج الافتراضي: `gemini-3.5-flash-lite`.

1. Get a Gemini API key from Google AI Studio.
2. Put it in the `GEMINI_API_KEY` environment variable only — never in frontend code or any file committed to Git.
3. Default model: `gemini-3.5-flash-lite`.

---

## النشر | Deployment

| الجزء | أين | ملاحظات |
|------|-----|---------|
| الواجهة (Frontend) | GitHub Pages | موقع ثابت، بلا خطوة بناء |
| الخادم (Backend) | Vercel / Render / Railway | ضع متغيرات البيئة في لوحة تحكم المنصة، لا في الكود |

- الواجهة تُنشر على GitHub Pages كموقع ثابت.
- الخادم يُنشر على Vercel أو Render أو Railway مع ضبط متغيرات البيئة (`GEMINI_API_KEY`، `DRIVE_ROOT_FOLDER_ID`، `ADMIN_TOKEN`) في إعدادات المنصة.
- لا تلتزم `.env` أبدًا، ولا ملفات اعتماد (Service Account JSON) أبدًا، ولا ملفات كتب (PDF/EPUB/MOBI) أبدًا.

- Frontend deploys to GitHub Pages as a static site.
- Backend deploys to Vercel, Render, or Railway with environment variables (`GEMINI_API_KEY`, `DRIVE_ROOT_FOLDER_ID`, `ADMIN_TOKEN`) set in the platform dashboard.
- Never commit `.env`, credential files (Service Account JSON), or book files (PDF/EPUB/MOBI).

---

## واجهة برمجة التطبيقات | API Endpoints

> نقاط `/api/*` يقدّمها الخادم في `server/`. التفاصيل النهائية (المعاملات والاستجابات) في كود الخادم.

| الطريقة | المسار | الوصف |
|--------|-------|-------|
| `GET` | `/api/books` | قائمة الكتب (مع بحث/تصفية حسب التصنيف) |
| `GET` | `/api/books/:id` | تفاصيل كتاب واحد |
| `GET` | `/api/books/:id/file` | بث ملف الكتاب (PDF) |
| `GET` | `/api/books/:id/summary` | ملخص الكتاب بالذكاء الاصطناعي (Gemini) |
| `GET` | `/api/recommendations` | توصيات كتب بالذكاء الاصطناعي |
| `GET` | `/api/categories` | قائمة التصنيفات |
| `POST` | `/api/sync` | تشغيل مزامنة Drive (يتطلب `ADMIN_TOKEN`) |
| `GET` | `/api/health` | حالة الخادم |

---

## بنية المشروع | Project Structure

```
smart-digital-library/
├── README.md
├── LICENSE
├── .gitignore
├── .github/
│   └── workflows/
│       └── ci.yml
├── data/
│   ├── books.json          # قاعدة بيانات الكتب (JSON)
│   └── SYNC_REPORT.md      # تقرير المزامنة والمخزون
├── server/                 # خادم Node.js/Express
│   ├── src/                # كود الخادم
│   ├── scripts/            # سكربتات (منها المزامنة)
│   ├── .env.example        # قالب متغيرات البيئة (بلا قيم حقيقية)
│   └── package.json
└── (frontend files)        # ملفات الواجهة الثابتة (HTML/CSS/JS)
```

ملاحظة: ملفات الكتب وملف `data/drive-manifest.local.json` وملف `.env` لا توجد في المستودع أبدًا (انظر `.gitignore`).
Note: book files, `data/drive-manifest.local.json`, and `.env` are never in the repo (see `.gitignore`).

---

## المساهمة والأمان | Contribution & Security

- **لا ترفع ملفات كتب إلى المستودع أبدًا** — الكتب نسخ خاصة بالمستخدم للاستخدام الشخصي فقط، ولا تُعاد توزيعها، ولا تُضمَّن في هذا المستودع (انظر `LICENSE`).
- **لا تضع أي سر في أي ملف يُرفع إلى Git:** لا مفاتيح Gemini، لا معرّفات/روابط Drive، لا رموز إدارة، لا ملفات اعتماد JSON. الأسرار في متغيرات البيئة فقط.
- **لا تخترع بيانات:** إن لم تكن معلومة (مؤلف، وصف، عدد صفحات، غلاف) موجودة في Drive، اتركها فارغة أو كعبارة تمهيدية صادقة — لا تخترعها.
- **فحص الأسرار:** يفحص CI المستودع بحثًا عن روابط Drive ومفاتيح API (انظر `.github/workflows/ci.yml`)، ويفشل البناء عند العثور عليها.
- للإبلاغ عن ثغرة أمنية: لا تنشرها علنًا؛ أبلغ مالك المستودع مباشرة.

- **Never commit book files to the repo** — books are the user's private copies for personal use only, not redistributed, and not included in this repo (see `LICENSE`).
- **Never put any secret in any committed file:** no Gemini keys, no Drive IDs/links, no admin tokens, no credential JSON files. Secrets live in environment variables only.
- **Do not invent data:** if a fact (author, description, page count, cover) is not in Drive, leave it empty or as an honest placeholder — do not invent it.
- **Secret scanning:** CI scans the repo for Drive links and API keys (see `.github/workflows/ci.yml`) and fails the build if any are found.
- To report a security issue: do not disclose it publicly; contact the repo owner directly.
