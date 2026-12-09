# سجل التغييرات — المكتبة الرقمية الذكية (إعادة البناء)

> التواريخ بتوقيت القاهرة. «الأصل» = `~/workspace/smart-digital-library/`
> (لا يُلمس). هذا السجل يوثّق إعادة البناء فقط.

## 2026-12-09 — المرحلة 2: إصلاح الأدمن + التوثيق + الاختبارات

### إصلاح فجوة مطابقة في الأدمن (قبل التوثيق)

- **`assets/js/admin.js` + `admin.html`:**
  - قسم جديد «🛡️ صلاحيات المساعدين» (`#assistantsPerms`):
    يجلب قائمة الصلاحيات الأربع من `GET /api/admin/permissions`
    (أدمن رئيسي فقط — 403 يخفي القسم كاملاً)، ويعرض 4 checkboxes
    لكل أدمن مساعد، والتبديل عبر `POST /api/admin/users/:id/permissions`.
    نُقلت checkboxes الصلاحيات من قائمة المستخدمين إلى هذا القسم
    (قائمة المستخدمين الآن موافقة/رفض فقط).
  - قسم جديد «🗄️ أوفررايدز الخادم» (`#srvOverrides`):
    عرض `GET /api/admin/overrides` + مسح (`patch:null`) + زر
    «حفظ على الخادم» (`#edSaveServer`) في قسم التعديل.
  - حالة آخر مزامنة (`#syncStatus`) تُجلب من `GET /api/sync/status`
    عند فتح اللوحة وتُحدَّث بعد كل مزامنة ناجحة أو فاشلة.
  - تأكيد: عرض حالة النسخة الاحتياطية (`#backupStatus` عبر
    `GET /api/admin/backup/status`) كان موجوداً فعلاً — لم يُضف،
    وتأكد وجوده.
- `node --check` لكل ملفات JS: ناجح.

### التوثيق (13 وثيقة في `project/docs/`)

- OVERVIEW, REQUIREMENTS, ARCHITECTURE, DATABASE_SCHEMA,
  API_DOCUMENTATION, DESIGN_SYSTEM, USER_JOURNEYS, SECURITY_MODEL,
  DEPLOYMENT_GUIDE, TEST_PLAN, ROADMAP, CHANGELOG, PROJECT_MEMORY —
  كلها مكتوبة من الكود الفعلي (لا نسخ حرفي للعقد)، مع تسجيل
  ما هو NOT VERIFIED بصراحة.

### الاختبارات

- `tests/logic.test.js` (جديد): 31 فحصاً — **31/31 ناجحة**
  (بحث عربي، إنجازات 50، صيغة مخزن، جرد API 44 مساراً).
- `tests/playwright/visual.spec.js` + `admin.spec.js` (جديدة):
  مكتوبة، **لم تُشغَّل (NOT VERIFIED)** — لا Chromium هنا.
- `tests/README.md`: كيف تُشغَّل كل مجموعة.
- sweep كامل بـ curl على سيرفر محلي (منفذ 3101، مخزن `/tmp` فقط
  ثم مُسح): health/كتب/تصنيفات/مؤلفون/إنجازات/أمين مكتبة 503/
  تحديد معدل 429/دورة حسابات كاملة/صلاحيات/أوفررايدز/رقابة صور —
  كلها ناجحة (التفاصيل في `TEST_PLAN.md §3`).
- تحقق grep: لا أسرار ولا Drive IDs ولا PDF؛ و`data/books.json`
  مطابق للأصل (SHA256 `aa808c93...fb0cf44`).

### ملاحظات/انحرافات وُجدت أثناء التحقق (موثقة لا مخفية)

- `chatSeen` في العقد مختصر بـ «lastMessageIndex» لكن الصيغة الحية
  `{lastId, at}` (توافقية — أُبقيت الحية).
- العقد يكتب «GET/POST /api/admin/permissions» اختصاراً؛ التنفيذ
  الفعلي: `GET /api/admin/permissions` + `POST /api/admin/users/:id/permissions`.
- تعليق قديم في `auth.js` («لا توجد حسابات مستخدمين بعد») — الحسابات
  موجودة في `accounts.js`.
- ثغرات موثقة في `SECURITY_MODEL.md`: رفع PDF بلا مصادقة (S-01 — **أُصلحت
  بعد التحقق، انظر §2026-12-09 أدناه**)، المساعد لا يرى الرسائل المعلّقة (S-02)،
  بلا تحديد معدل عام (S-03)، سباق كتابة (S-04).
- حذف الإشارة لا يُنقص عدّاد الإشارات (سلوك موثق).

## 2026-12-09 — إصلاح S-01 بعد التحقق (تكامل المنسّق)

- `POST /api/books/upload` صار يتطلب `requirePermission('manageBooks')` قبل
  `upload.single` (الرفض قبل تحليل الملف)، والواجهة تمنع الرفع بلا دخول.
- تحقق حي على نسخة `/tmp` (ثم مُسحت): بلا توكن → 403؛ قارئ موافَق بلا
  الصلاحية → 403 «Permission required.»؛ أدمن → 503 (وصل للمعالج).
- `SECURITY_MODEL.md §4` حدّثت S-01 إلى «أُصلحت ومُتحققة»؛ جاهزية النشر
  ترتفع من PARTIAL بسبب S-01 إلى PARTIAL بسبب البنود غير المتحققة فقط
  (Drive حي / Gemini حي / فحص بصري).

## 2026-12-08 — المرحلة 1: القرارات والبناء (من `CONTRACT.md` و`CAPABILITY_AUDIT.md`)

- قرارات معتمدة: Vanilla + Express (بلا build)؛ Playwright dev-only؛
  Biome dev-only للسيرفر؛ بلا GSAP/Rive/Sentry/PostHog/Storybook/Turborepo.
- البناء الكامل: 22 صفحة + 6 JS + 3 CSS + سيرفر Express
  (13 وحدة + سكربت مزامنة) + `data/books.json` منسوخ حرفياً من الأصل.
- `CAPABILITY_AUDIT.md`: تدقيق قدرات موثق بالأوامر (Chromium NOT AVAILABLE،
  نشر Render يحتاج موافقة، وصول Drive الحي ممنوع).
- `CONTRACT.md` (مجمّد): مصدر الحقيقة الوحيد للبناء.
