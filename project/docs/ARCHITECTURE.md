# المعمارية — المكتبة الرقمية الذكية (إعادة البناء)

> موثقة من الكود الفعلي، 2026-12-09. القرارات الكبرى من `CONTRACT.md §0`
> (بحث 2026-12-08) — هنا أسبابها كما تنعكس في الكود.

## 1. الصورة العامة

```
┌──────────────────────────── GitHub Pages (ستاتيك) ────────────────────────────┐
│  22 صفحة HTML + assets/css/{design,reader,chat}.css                         │
│  assets/js/{config,core,reader,social,librarian,admin}.js                   │
│  data/books.json (كتالوج عام) + data/overrides.json (فارغ {})               │
└──────────────┬───────────────────────────────┬──────────────────────────────┘
               │ fetch(apiUrl(...))            │ تحميل مباشر (fallback)
               │ JSON / multipart              │ data/books.json
┌──────────────▼───────────────┐   ┌────────────▼─────────────┐
│  Render Free — Express       │   │  Google Drive (خاص)     │
│  server/src/index.js + 12    │◄──│  مجلد «كتب» (PDFs)       │
│  وحدة + scripts/sync.js     │   │  sdl-app-data.json       │
└──────────────┬───────────────┘   └──────────────────────────┘
               │ REST (fetch، بلا SDK)
               ▼
        Google Gemini (gemini-3.5-flash-lite)
```

## 2. القرارات المعمارية وأسبابها

### D-01: Vanilla static frontend — بلا build، بلا إطار

- **القرار:** HTML/CSS/JS عادي؛ 22 صفحة، 6 ملفات JS، 3 ملفات CSS.
- **السبب:** Render Free (512MB RAM / أقل من 1 CPU) + GitHub Pages ستاتيك؛
  لا خطوة بناء = أعطال أقل؛ مستخدم واحد؛ موقع قراءة صغير لا يحتاج
  React/Next.js (build + حجم + تعقيد بلا فائدة).
- **الدليل في الكود:** لا `package.json` في الجذر، لا bundler،
  `<script src="assets/js/...">` مباشرة في كل صفحة.

### D-02: Node/Express backend — ملف واحد لكل مسؤولية

- **القرار:** 13 وحدة في `server/src/`، كل وحدة بوظيفة واحدة:
  `index` (توجيه + تقديم ستاتيك)، `env`، `db` (كتالوج/أوفررايدز/مانيفست)،
  `drive` (مزامنة)، `files` (بث PDF)، `upload`، `accounts` (حسابات/دعوات/
  صلاحيات)، `auth` (توكن الأدمن المشترك)، `appdata` (مخزن JSON + نسخة
  Drive)، `social` (شات)، `progress` (مهام/إنجازات/إشارات)، `achievements`
  (كتالوج الـ 50)، `gemini` (أمين المكتبة).
- **السبب:** قابلية القراءة والاختبار بلا إطار ثقيل؛ كل وحدة تُحمَّل
  وتُختبر مستقلة (اختبارات المنطق تستورد `achievements.js` و`appdata.js`
  مباشرة).
- **ملاحظة:** `auth.js` يحوي تعليقاً قديماً («لا توجد حسابات مستخدمين
  بعد») — الحسابات موجودة فعلاً في `accounts.js`. انحراف توثيقي في
  التعليق، لا في السلوك.

### D-03: مخزن JSON ملفي بدل قاعدة بيانات

- **القرار:** ملف واحد `data/app-data.local.json` للحسابات والشات والمهام
  والإنجازات والإشارات؛ و`data/books.json` للكتالوج؛
  و`data/overrides.json` للأوفررايدز؛ و`data/sync-log.json` لسجل المزامنة؛
  و`data/drive-manifest.local.json` لربط ids Drive الداخلية.
- **السبب:** قرار مالك المشروع — بيانات الحسابات تعيش في ملف JSON على
  Drive؛ تغيير المخزن (Firebase/Supabase) = هجرة بيانات محظورة المخاطرة.
  الحجم صغير (مكتبة شخصية)، والكتابة شبه ذرية (ملف `.tmp` ثم rename)
  في `db.js` و`appdata.js`.
- **الثمن:** لا استعلامات ولا معاملات؛ التزامن = كتابة ملف كامل في كل
  طلب. مقبول لمستخدم واحد + أدمنين، وموثق كخطر في `SECURITY_MODEL.md`.

### D-04: الكتب خاصة على Drive — الباك إند هو البوابة الوحيدة للملفات

- **القرار:** لا PDF في الريبو (`.gitignore` يحظر `*.pdf`)؛ لا Drive IDs
  ولا روابط Drive في أي رد API (قائمة `INTERNAL_FIELDS` في `db.js`
  تُزال من كل رد عام)؛ البث عبر `GET /api/books/:id/file` فقط، ويحلّ
  id ملف Drive من المانيفست المحلي.
- **السبب:** الخصوصية + منع إعادة التوزيع؛ والمانيفست المحلي
  (`drive-manifest.local.json`, gitignored) هو الجسر الوحيد بين
  ids الكتب الداخلية (b1..b5) وids ملفات Drive.

### D-05: النسخة الاحتياطية على Drive (لأن Render Free نظام ملفاته مؤقت)

- **القرار:** كل كتابة في المخزن تجدول نسخاً لـ Drive بعد ثانيتين
  (debounce)، وحلقة إعادة كل 5 دقائق لو فيه تغييرات معلّقة؛ عند التشغيل
  يُستعاد من Drive لو الملف المحلي مفقود (`restoreFromDrive`).
- **السبب:** إعادة التشغيل/النشر على Render Free تمسح الملفات المحلية؛
  الحسابات وأكواد الدعوات يجب ألا تُفقد أبداً.
- **التنفيذ:** `appdata.js` (`scheduleBackup`, `startBackupLoop`,
  `backupToDrive`, `getBackupStatus`) — والفشل لا يكسر أي طلب أبداً
  (الأخطاء تُسجَّل في `backupState` فقط).

### D-06: أمين المكتبة — أدوات محلية + تأريض بالكتالوج

- **القرار:** Gemini عبر REST fetch عادي (بلا SDK)؛ النموذج لا يرى إلا
  الكتالوج المحلي + 7 أدوات تعمل على البيانات المحلية فقط؛ حتى 5 جولات
  أدوات؛ الإجابة تعيد `citedBookIds`.
- **السبب:** يمنع اختراع كتب/روابط نهائياً — النموذج لا يستطيع الوصول
  لأي مصدر غير الكتالوج.
- **الحد:** 20 طلب/IP كل 15 دقيقة في الذاكرة (يُصفَّر بإعادة التشغيل).

### D-07: البحث الضبابي العربي في الواجهة (بلا خادم)

- **القرار:** `normAr` (أ/إ/آ/ٱ→ا، ة→ه، ى→ي، إزالة التشكيل والتطويل)
  + `fuzzyScore` (100 تام / 90 بادئة / 75 تضمين / 40–90 كلمات جزئية)
  في `core.js`؛ والباك إند يبحث بـ `includes` بسيط على `q`.
- **السبب:** كتالوج 5 كتب — البحث في الواجهة فوري وبلا رحلة شبكة؛
  والنسخة الاحتياطية المضمّنة `BOOKS_FALLBACK` تجعل الموقع يعمل
  حتى بلا باك إند وبلا `data/books.json`.

### D-08: ثلاث طبقات تحميل للكتالوج في الواجهة

- **القرار:** `loadBooks()`: الباك إند أولاً (لو `SDL_API_BASE` مضبوط)
  → `data/books.json` → نسخة مضمّنة `BOOKS_FALLBACK`؛ وفوق أي مصدر
  تُطبَّق أوفررايدز localStorage المحلية.
- **السبب:** الموقع يبقى مقروءاً على GitHub Pages حتى والباك إند نائم
  أو متوقف؛ والأوفررايدز المحلية تتيح للأدمن معاينة تعديل قبل رفعه
  للخادم (زر «حفظ على الخادم» يرفعها عبر `POST /api/admin/overrides`).

### D-09: إيقاظ الخادم النائم (wakeBackend)

- **القرار:** قبل الرفع والمزامنة وأسئلة أمين المكتبة، poll على
  `/api/health` كل 2.5 ثانية حتى ~75 ثانية.
- **السبب:** Render Free ينام بعد ~15 دقيقة خمول؛ أول طلب بلا إيقاظ
  يفشل بالبداية الباردة.

### D-10: Playwright dev-only + Biome dev-only (قرارات معتمدة)

- **Playwright:** ملفات specs تُكتب في `tests/playwright/`، لكن التشغيل
  المحلي محظور (لا Chromium، تنزيل المتصفح 403) — تُشغَّل عبر CI بعد
  موافقة مينا، وتُسجَّل NOT VERIFIED محلياً.
- **Biome:** إعدادات فقط للسيرفر، بلا إعادة تنسيق عمياء.
- **GSAP/Rive/Sentry/PostHog:** لا تركيب — الحركة بـ CSS فقط (أخف،
  ويحترم `prefers-reduced-motion`)، والخصوصية أولاً.

## 3. تدفقات البيانات الرئيسية

### 3.1 قراءة كتاب

```
reader.html → GET /api/books/:id/file (أو رابط مباشر)
  → files.js: الكتاب من db → المانيفست → driveFileId
  → (إن غاب: linkBookFile يطابق بالعنوان+الحجم ويكتب المانيفست)
  → Drive stream (alt=media) مع دعم Range → 206/200 PDF
  → PDF.js يرسم بـ DPR≤3 → reportRead() → POST /api/me/read
```

### 3.2 تسجيل حساب جديد

```
auth.html → POST /api/auth/register {name,email,password,inviteCode}
  → أول مستخدم: admin/approved بلا دعوة
  → دعوة assistant-admin: موافَق فوراً + 4 صلاحيات ON
  → دعوة user: pending حتى POST /api/admin/users/:id/approve
  → bcrypt.hash(password, 10) → writeAppData → scheduleBackup (2s)
```

### 3.3 رسالة شات

```
chat.html → POST /api/chat/messages {text, bookId?}
  → requireApprovedUser → رفض أي رقم (400) → status=approved
  → counters.chat_messages+1 → checkAchievements → writeAppData
  → القارئون يرونها في GET /api/chat/messages (آخر 100)
  → seen: POST /api/chat/seen {lastId} → seenBy يُحسب من chatSeen
```

### 3.4 مزامنة Drive

```
admin.html → wakeBackend() → POST /api/sync (manageBooks)
  → drive.sync(): سرد Drive (PDF فقط، عمق مستوى واحد)
  → مطابقة بالمانيفست، ثم بالعنوان+الحجم للنشر الجديد
  → writeBooks + writeManifest + writeSyncLog (added/updated/removed/total)
```

## 4. الاعتماديات (من `server/package.json`)

| الحزمة | الاستخدام |
|---|---|
| express ^4.21.2 | السيرفر والتوجيه |
| googleapis ^144.0.0 | Drive v3 (مزامنة/بث/رفع/نسخة احتياطية) |
| bcryptjs ^2.4.3 | hashes كلمات المرور |
| multer ^1.4.5-lts.1 | رفع PDF (ذاكرة، 100MB) وصور الشات (ذاكرة، 5MB) |
| cors ^2.8.5 | CORS حسب `FRONTEND_ORIGIN` |

الواجهة: PDF.js 3.11.174 عبر cdnjs (القارئ فقط) + Google Fonts
(Amiri + IBM Plex Sans Arabic). لا اعتماديات واجهة أخرى.
