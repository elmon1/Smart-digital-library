# خطة الاختبار — المكتبة الرقمية الذكية

> آخر تنفيذ: **2026-12-09** (وكيل التوثيق/الجودة). كل نتيجة أدناه
> بورقة أمر وناتج فعلي؛ ما لم يُنفذ يُسجَّل **NOT VERIFIED** بصراحة.

## 1. اختبارات المنطق (Node — تُنفَّذ فعلاً)

**الأمر:** `node tests/logic.test.js` (بلا اعتماديات خارجية، Node ≥ 20)

**النتيجة: 31/31 ناجحة** (2026-12-09).

| القسم | الفحوصات | النتيجة |
|---|---|---|
| 1. البحث العربي (`core.js` الفعلي عبر `vm`) | `normAr` (همزات/تاء/تشكيل/تطويل/تقليم)، `stripAl`، `fuzzyScore` (100/90/75/65/0)، `searchBooks` (عنوان/مؤلف/تصنيف/بلا نتائج/استعلام فارغ)، `coverClass` (حتمي p0–p4)، `fmtSize`، `esc` | 17 فحصاً — كلها ناجحة |
| 2. كتالوج الإنجازات | 50 بالظبط، 25+25، ids فريدة m01–m25/h01–h25، شروط من عدّادات معروفة وعتبات >0، عتبات متصاعدة، `emptyCounters` (8 عدّادات صفر) | 6 فحوصات — ناجحة |
| 3. صيغة مخزن البيانات | `defaultData()` (11 مفتاحاً علوياً)، عينة مخزن كاملة صالحة، مخزن فاسد يُكشَف (دور غير صالح + أسلوب إشارة خاطئ)، `nextId`، `todayStr/yesterdayStr` | 5 فحوصات — ناجحة |
| 4. جرد مسارات API | كل مسارات العقد الـ 44 في الباك إند، لا مسارات زائدة، كل استخدام في الواجهة (46 استخداماً) مطابق للباك إند، المسارات الثلاثة المُصلَحة مستخدمة في `admin.js` + عناصرها في `admin.html`، `books.json` (5 كتب، رعب، b4 مؤلفه null، بلا حقول Drive، 1521 صفحة) | 5 فحوصات — ناجحة |

## 2. فحص الصياغة

**الأمر:** `node --check` لكل ملفات JS في المشروع (واجهة + سيرفر + سكربتات + اختبارات).

**النتيجة: ناجح لكل الملفات** — `assets/js/*.js` (6)، `server/src/*.js` (13)،
`server/scripts/sync.js`، `tests/logic.test.js`، `tests/playwright/*.spec.js`.

## 3. إقلاع السيرفر + sweep كامل بـ curl (نُفِّذ فعلاً)

**الإعداد:** نسخة من المشروع في `/tmp/sdl-test` (node_modules مربوطة
برمزية)، المنفذ 3101، `ADMIN_TOKEN` اختباري محلي فقط، بلا `GEMINI_API_KEY`
وبلا Drive. **بعد الاختبار: أُوقف السيرفر ومُسح مخزن الاختبار كاملاً**
(3 مستخدمين، 3 دعوات، رسالة، رفع صورة، 6 جلسات — كلها في `/tmp` فقط).
الريبو الحقيقي لم يُلمس (لا `data/app-data.local.json` فيه؛
`data/overrides.json` بقي `{}`).

### 3.1 المسارات العامة

| الفحص | النتيجة |
|---|---|
| `GET /api/health` | 200 `{status:"ok", geminiConfigured:false, driveConfigured:false, driveFolderConfigured:false, adminConfigured:true}` |
| `GET /api/books` | 5 كتب b1–b5 بالعناوين الصحيحة |
| `GET /api/books/b4` | author:null كما يجب |
| `GET /api/books/b99` | 404 `Book not found.` |
| `GET /api/categories` | `[{رعب, 5}]` |
| `GET /api/authors` | 4 مؤلفين (كل واحد ×1) |
| `GET /api/achievements` (بلا توكن) | 50 (25 مسيطر + 25 هادئ) |
| `GET /api/books?q=جمنون` / `?author=حسن الجندي` / `?category=رعب` / `?q=زقزوق` | b3 / b2 / 5 / 0 |
| `GET /api/books/b1/file` (بلا Drive) | 404 `This book has no file linked yet. Run a Drive sync first.` |
| `GET /api/sync/status` | `{synced:false, "No sync has run yet."}` |
| `GET /` و`/admin.html` (تقديم ستاتيك) | 200 |
| `GET /server/` و`/data/books.json` و`/.env` | 404 (محظورة) |
| ترويسة CORS | `Access-Control-Allow-Origin: *` (افتراضي التطوير) |

### 3.2 أمين المكتبة وتحديد المعدل

| الفحص | النتيجة |
|---|---|
| `POST /api/librarian` بلا مفتاح | **503** `The AI librarian is not configured...` |
| 21 طلباً متتالياً | أول 20: 503 (تمرّ الحد)، ثم **429** + `Retry-After` — الحد يعمل |

### 3.3 دورة الحسابات الكاملة

| الخطوة | النتيجة |
|---|---|
| تسجيل أول مستخدم (بلا دعوة) | 201 — `u1`, `admin`, `approved` |
| دخول الأدمن | توكن 64 حرفاً |
| إنشاء دعوة قارئ | كود `MLURXHBW` |
| تسجيل قارئ بالدعوة | 201 — `u2`, `user`, `pending` |
| دخول القارئ قبل الموافقة | **403** `waiting for admin approval` |
| سرد المستخدمين | `u1:admin:approved \| u2:user:pending` |
| موافقة الأدمن على `u2` | 200 — `approved` |
| دخول القارئ بعد الموافقة | توكن 64 حرفاً |
| رسالة شات فيها أرقام | **400** `Messages may not contain numbers.` |
| رسالة شات سليمة | 201 — `m1` |
| `POST /api/chat/seen` | `{ok:true}` |
| قراءة الشات كأدمن | رسالة واحدة، `seenBy: 0` (المرسِل نفسه لا يُحتسب)، `approved` |
| `GET /api/tasks/daily` | 6 مهام؛ `login:true` والباقي false؛ ستريك 1؛ نقاط 0 |
| إنجاز مهمة `chat` | 200 — +15 نقطة + إنجازان جديدان `m01`, `m22` |
| `POST /api/me/read` (b1، صفحة 266، 10 صفحات) | عدّادات صحيحة + إنجازات جديدة `m06, m13, h15` |
| إشارة مرجعية 3D + حذفها | 201 `bm1` ثم 200 `{ok:true, deleted:"bm1"}` |
| `GET /api/achievements` للقارئ | الممنوحة: `m01, m22, m06, m13, h15, h06` |

### 3.4 الأدمن المساعد والصلاحيات والأوفررايدز

| الخطوة | النتيجة |
|---|---|
| `GET /api/admin/permissions` كأدمن | 200 — المفاتيح الأربع |
| `GET /api/admin/permissions` كقارئ | **403** `Admin access required.` |
| دعوة أدمن مساعد + تسجيله | 201 — `u3`, `assistant-admin`, `approved` فوراً، الصلاحيات الأربع ON |
| المساعد ينشئ دعوة (صلاحية ON) | 201 |
| الأدمن يوقف `invites` للمساعد | 200 — `invites:false` والباقي ON |
| المساعد ينشئ دعوة بعد الإيقاف | **403** `This permission is switched off for your account.` |
| قارئ يحاول ضبط صلاحيات | **403** |
| `GET /api/admin/overrides` | `{}` |
| `POST /api/admin/overrides` (عنوان b1) | 200 — وظهر العنوان الجديد في `GET /api/books/b1` |
| `POST /api/admin/overrides` (`patch:null`) | 200 — وعاد العنوان الأصلي |
| أوفررايد لكتاب غير موجود | **404** |
| أوفررايدات كقارئ | **403** |
| `GET /api/admin/backup/status` | `configured:false`, `driveFileName:"sdl-app-data.json"`, `pendingChanges:true` |
| `POST /api/admin/backup` (بلا Drive) | 200 `{ok:false, ...}` |
| `POST /api/sync` (بلا Drive) | **500** `Internal server error.` (بلا stack) |
| تسجيل خروج القارئ ثم `me` | 200 `{ok:true}` ثم **401** |

### 3.5 رقابة الصور

| الخطوة | النتيجة |
|---|---|
| رفع PNG 1×1 (70 بايت) | 201 — `up1`, `pending` |
| جلب الصورة المعلّقة كقارئ | **404** (مخفية) |
| سرد الأدمن للرفوعات المعلّقة | 1 رفع `pending` |
| موافقة الأدمن | 200 — أصبحت رسالة صورة في التدفق (`msgs: 2`, `imageId: up1`) |
| جلب الصورة بعد الموافقة | **200** `image/png` |
| رفع ملف نصي | **400** `Only image files...` |
| حذف رسالة شات كأدمن | 200 `{ok:true, deleted:"m1"}` |

## 4. فحص مطابقة `data/books.json`

```
sha256sum data/books.json
aa808c9318aac97591aba5922ed7ea6acc30e43cb5463ad14501c7559fb0cf44
```
مطابق للقيمة المجمّدة في العقد وللأصل — **مُتحقق**.

## 5. فحص الأسرار والملفات المحظورة

- grep لأنماط (`AIza...` / `AQ....` / `PRIVATE KEY` / `ghp_` / `sk-` /
  كلمات مرور نصية / `DRIVE_ROOT_FOLDER_ID=<قيمة>`): **لا شيء**.
- نمط شبيه بـ Drive ID: تطابقات في `server/package-lock.json` فقط —
  وهي **integrity hashes** (sha512 base64)، ليست Drive IDs.
- `find *.pdf` (باستثناء node_modules): **0 ملفات**.
- ملفات `.env`: **لا يوجد** (`.env.example` فقط).
- إجمالي ملفات المشروع (باستثناء node_modules و.git): **60 ملفاً**.

## 6. اختبارات Playwright البصرية — NOT VERIFIED

- الملفات: `tests/playwright/visual.spec.js` (11 صفحة × 5 عروض:
  375/430/768/1440/1920 — بلا overflow أفقي + المحتوى ظاهر) و
  `tests/playwright/admin.spec.js` (الأقسام الثلاثة المُصلَحة).
- **لم تُشغَّل أبداً هنا** — لا Chromium في هذه البيئة وتنزيل المتصفح 403.
- التشغيل (CI بعد موافقة مينا):
  ```sh
  npm i -D @playwright/test
  npx playwright install chromium
  PORT=3000 node server/src/index.js   # طرفية منفصلة
  npx playwright test tests/playwright/
  ```

## 7. ما لم يُختبر بعد (قائمة صريحة)

1. الفحص البصري على أي عرض أو جهاز حقيقي (Playwright + هاتف مينا).
2. مزامنة Drive الحية (سرد/إضافة/تحديث/حذف آمن) والنسخة الاحتياطية
   على Drive والاستعادة عند التشغيل.
3. بث PDF حقيقي (Range 206) عبر `linkBookFile` مع Drive فعلي.
4. رفع PDF حي إلى Drive (OAuth مقابل service account).
5. إجابات Gemini الحية (جودة التأريض، `citedBookIds`).
6. النشر على GitHub Pages + Render (يدوي، يحتاج موافقة).
7. أداء/حمل (لا قياسات زمن استجابة ولا اختبار تزامن).
8. تدقيق وصول (accessibility audit) بأداة.
9. سلوك `wakeBackend` مع Render نائم فعلي (75 ثانية).
