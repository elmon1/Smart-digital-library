# عقد إعادة بناء «المكتبة الرقمية الذكية» — CONTRACT (مجمّد)

> هذا الملف هو مصدر الحقيقة الوحيد لوكلاء البناء. أي تعارض بينه وبين الكود القديم
> يُحسم لصالح هذا العقد. لا تغيّر أي مسار API ولا أي حقل في مخزن البيانات بدون
> الرجوع للمنسّق. البناء محلي فقط — ممنوع النشر أو لمس الريبو/السيرفر الحي.

## 0. القرارات المعمارية (موثقة، من بحث 2026-12-08)

- **الستاك يبقى كما هو: Vanilla static frontend (لا build) + Node/Express backend.**
  السبب: Render Free (512MB RAM / أقل من 1 CPU) + GitHub Pages static؛ لا خطوة
  بناء = أعطال أقل؛ فريق مستخدم واحد؛ نفس قرار إعادة بناء fcai-hub (85 ملفاً).
  البدائل المرفوضة: Next.js/React (build + حجم + تعقيد بلا فائدة لموقع قراءة)،
  Firebase/Supabase (بيانات الحسابات تعيش في ملف JSON على Drive بقرار مالك
  المشروع — تغيير المخزن = هجرة بيانات محظورة المخاطرة)، Turborepo/Storybook
  (لا monorepo ولا component system).
- **Playwright: dev-only للاختبارات البصرية** (قرار معتمد 2026-12-08) — ملفات
  الاختبار تُكتب هنا، لكن التشغيل المحلي محظور (لا Chromium في هذه البيئة،
  تنزيل المتصفح 403) — يُشغَّل عبر CI بعد موافقة مينا، ويُسجَّل NOT VERIFIED محلياً.
- **Biome: dev-only للسيرفر** (قرار معتمد) — إعدادات فقط، بلا إعادة تنسيق عمياء.
- **GSAP/Rive: لا تركيب** — الحركة بـ CSS فقط (أخف، ويحترم prefers-reduced-motion).
- **Sentry/PostHog: لا تركيب** (خصوصية + قيمة منخفضة لمكتبة قراءة صغيرة).

## 1. الكتب (حقيقة ثابتة — لا تخترع كتاباً ولا رابطاً)

- التصنيف الوحيد: **رعب**. 5 كتب فقط في `data/books.json` (منسوخ حرفياً من الأصل،
  SHA256 مطابق): b1 العهد الأخير — لؤي فائز فلمبان — 266 ص؛ b2 مخطوطة بن إسحاق -
  مدينة الموتى — حسن الجندي — 185 ص؛ b3 جمنون — نادية الشهري — 476 ص؛
  b4 اكتب حتى لا أصاب بالجنون — المؤلف null (لا تخترعه؛ غلاف الكتاب نفسه يقول
  مريم الحيسي لكن الكتالوج يبقى null حتى يطلب مينا التغيير) — 256 ص؛
  b5 ليطمئن قلبي — أدهم شرقاوي — 338 ص.
- الكتب خاصة على Google Drive — **ممنوع أي PDF في الريبو** (`.gitignore` يحظر
  `*.pdf`). لا Drive IDs ولا روابط Drive ولا مفاتيح في أي ملف يُنشر.

## 2. مخزن البيانات (مجمّد — توافقية كاملة مع النسخة الحية)

ملف واحد: `data/app-data.local.json` (gitignored) + نسخته الاحتياطية على Drive
باسم `sdl-app-data.json` في مجلد «كتب». **أي حساب أو كود دعوة اتعمل ممنوع
يتمسح أبداً.** الباك إند الجديد يقرأ نفس الصيغة حرفياً؛ الهجرة (لو لزم تحويل)
تُجرَّب على نسخة فقط، ولا يُلمس ملف Drive الحي أبداً، ولا أي فحص تسجيل حي.

```json
{
  "users":        [{ "id","name","email","passwordHash","role","status","createdAt","permissions?": {"invites","approveUsers","moderateChat","manageBooks"} }],
  "sessions":     [{ "tokenHash","userId","createdAt" }],
  "invites":      [{ "code","role":"user|assistant-admin","createdBy","createdAt","usedBy","usedAt" }],
  "chatMessages": [{ "id","userId","userName","text","bookId","imageId","status":"approved|pending|deleted","createdAt" }],
  "chatUploads":  [{ "id","userId","userName","filename","mimeType","size","status":"pending|approved|deleted","createdAt" }],
  "chatSeen":     { "[userId]": { "lastId","at" } },
  "tasks":        { "[userId]": { "[YYYY-MM-DD]": { "[taskId]": { "completed","at" } } } },
  "counters":     { "[userId]": { "streak_days","pages_read","books_finished","tasks_done","chat_messages","bookmarks","favorites","night_reads" } },
  "achievements": { "[userId]": ["achievementId", "..."] },
  "bookmarks":    [{ "id","userId","bookId","page","style":"3d|paper","note","createdAt" }]
}
```

- الأدوار: `admin` (أول مسجّل على مخزن فارغ)، `assistant-admin` (يسجّل بكود دعوة
  بدور assistant-admin → موافَق فوراً + كل الصلاحيات الأربع ON افتراضياً)،
  `user` (يسجّل بكود دعوة → بانتظار موافقة أدمن).
- الصلاحيات الأربع: `invites` (إنشاء دعوات)، `approveUsers` (موافقة مستخدمين)،
  `moderateChat` (رقابة شات)، `manageBooks` (مزامنة/رفع/أوفررايدز/نسخة احتياطية).
  الأدمن الرئيسي وحده يغيّر صلاحيات مساعد (`GET/POST /api/admin/permissions`).
- كلمات المرور: bcryptjs فقط؛ التوكنات: Bearer، ويُخزَّن SHA-256 منها فقط.
- النسخة الاحتياطية: كل كتابة في المخزن تجدول نسخاً لـ Drive بعد ثانيتين
  (debounce)، وحلقة إعادة كل 5 دقائق لو فيه تغييرات معلّقة؛ عند التشغيل يُستعاد
  من Drive لو الملف المحلي مفقود. حالة النسخة في `GET /api/admin/backup/status`.

## 3. الـ API (مجمّد — نفس المسارات والردود)

```
GET  /api/health                     {status, geminiConfigured, driveConfigured, driveFolderConfigured, adminConfigured}
GET  /api/books?q&category&author    كتالوج عام (بلا حقول Drive الداخلية)
GET  /api/books/:id
GET  /api/categories                 [{name,count}]
GET  /api/authors                    [{name,count}]
GET  /api/books/:id/file             بث PDF من Drive (يصلح manifest تلقائياً عبر linkBookFile)
POST /api/librarian                  Gemini (rate-limited؛ 503 لو بلا مفتاح؛ لا يخترع كتباً/روابط أبداً)
POST /api/sync                      requirePermission('manageBooks')
GET  /api/sync/status
GET  /api/admin/overrides            requirePermission('manageBooks')
POST /api/admin/overrides            requirePermission('manageBooks')
GET  /api/admin/backup/status        requirePermission('manageBooks')
POST /api/admin/backup               requirePermission('manageBooks')
POST /api/books/upload               requirePermission('manageBooks') — multipart PDF ≤100MB + category (label حول input في الواجهة) — أُصلحت S-01 في 2026-12-09 (الأصل كان بلا مصادقة)
POST /api/auth/register              {name,email,password,inviteCode?} — أول مستخدم = admin بلا دعوة
POST /api/auth/login                 {email,password} → Bearer token
GET  /api/auth/me                    requireUser
POST /api/auth/logout                requireUser
POST /api/admin/invites              requirePermission('invites') {role?}
GET  /api/admin/invites              requirePermission('invites')
DELETE /api/admin/invites/:code      requirePermission('invites')
GET  /api/admin/users                requirePermission('approveUsers')
POST /api/admin/users/:id/approve    requirePermission('approveUsers')
POST /api/admin/users/:id/reject     requirePermission('approveUsers')
GET  /api/admin/permissions          main-admin فقط
POST /api/admin/users/:id/permissions main-admin فقط
GET  /api/chat/messages              requireApprovedUser → رسائل + seenBy لكل رسالة
POST /api/chat/messages              requireApprovedUser {text?, bookId?} — أرقام (لاتينية وعربية) مرفوضة 400
POST /api/chat/seen                  requireApprovedUser {lastId}
POST /api/chat/upload                requireApprovedUser — صورة ≤5MB → رسالة pending بصورة
GET  /api/chat/uploads/:id           معلّقة: أدمن فقط؛ موافَق عليها: الكل
GET  /api/admin/chat/uploads         requirePermission('moderateChat')
POST /api/admin/chat/messages/:id/approve|delete   requirePermission('moderateChat')
POST /api/admin/chat/uploads/:id/approve|delete    requirePermission('moderateChat')
GET  /api/tasks/daily                requireApprovedUser
POST /api/tasks/:id/complete         requireApprovedUser
GET  /api/achievements               (عام: قائمة الـ 50 + حالة المستخدم لو مسجّل)
POST /api/me/progress                requireApprovedUser
POST /api/me/read                    requireApprovedUser {bookId,page,pagesRead} → يحدّث counters + إنجازات
POST /api/bookmarks                  requireApprovedUser {bookId,page,style:3d|paper}
GET  /api/bookmarks                  requireApprovedUser
DELETE /api/bookmarks/:id            requireApprovedUser
```

- الأخطاء دائماً JSON بلا stack traces. CORS: `FRONTEND_ORIGIN` (افتراضي `*` للتطوير فقط).
- متغيرات البيئة (أسماء فقط — لا قيم أبداً في الكود): `GEMINI_API_KEY`،
  `GEMINI_MODEL=gemini-3.5-flash-lite`، `DRIVE_ROOT_FOLDER_ID`،
  `GOOGLE_SERVICE_ACCOUNT_JSON` أو `GOOGLE_OAUTH_CLIENT_ID/SECRET/REFRESH_TOKEN`،
  `ADMIN_TOKEN`، `FRONTEND_ORIGIN`، `PORT`.
- **wakeBackend**: الواجهة توقظ الباك إند النائم (poll على `/api/health` حتى ~75 ثانية)
  قبل الرفع والمزامنة وأسئلة أمين المكتبة.
- **أمين المكتبة (Gemini)**: عبر الباك إند فقط؛ يجيب من الكتالوج الحقيقي فقط؛
  الموديل `gemini-3.5-flash-lite` (2.5-flash متقاعد للمفاتيح الجديدة — لا تستخدمه).

## 4. خريطة الملفات (الواجهة — 22 صفحة، نفس الأصل)

```
index.html books.html book.html category.html authors.html author.html
search.html favorites.html history.html reading-list.html reader.html
auth.html chat.html tasks.html achievements.html bookmarks.html
admin.html librarian.html about.html contact.html privacy.html terms.html
assets/css/design.css        (توكنز + قاعدة + مكونات — ملف واحد منظم)
assets/css/reader.css        (القارئ وملء الشاشة)
assets/css/chat.css          (شات واتساب الذهبي)
assets/js/config.js          (SDL_API_BASE — فارغ محلياً، يُملأ عند النشر)
assets/js/core.js            (تحميل الكتب + بحث ضبابي عربي + wakeBackend + رفع label + توكن)
assets/js/reader.js          (PDF.js: DPR + fit-to-width + أسهم/سحب/كيبورد + زوم + ليلي + بوك مارك)
assets/js/social.js          (auth + chat + مهام + إنجازات + بوك مارك — واجهة)
assets/js/librarian.js       (أسئلة أمين المكتبة)
assets/js/admin.js           (لوحة الأدمن: دعوات/موافقات/رقابة/مزامنة/نسخة احتياطية)
data/books.json data/overrides.json
server/src/{index,env,db,drive,files,upload,accounts,auth,appdata,social,progress,achievements,gemini}.js
server/scripts/sync.js  server/.env.example  server/package.json
project/docs/ (13 وثيقة — يكتبها وكيل التوثيق/الجودة في المرحلة الثانية)
tests/ (اختبارات منطق Node + Playwright specs — تُكتب ولا تُدَّعى نتائجها)
```

## 5. التصميم (بوليش فاخر — «شغل فاخر م الاخر»)

- هوية: مكتبة عربية فاخرة دافئة — ذهبي `#c9a227` (داكن) / `#8a6d00` (فاتح)،
  حبر `#14100a`، ورق `#f7f2e7`، أسطح دافئة. لا قالب جاهز ولا تدرجات عشوائية.
- خطوط Google Fonts: العرض **Amiri** (عناوين/أسماء كتب — serif عربي أنيق)،
  الواجهة **IBM Plex Sans Arabic** أو Tajawal (نصوص). RTL أولاً، dir=rtl، lang=ar.
- أغلفة الكتب مولّدة بـ CSS (لا صور خارجية): تدرج دافئ + عنوان بخط Amiri +
  اسم المؤلف + زخرفة هندسية خفيفة؛ لوحة لونية حتمية من id الكتاب.
- حركة هادفة فقط بـ CSS (انتقالات، ظهور تدريجي، نبض الإنجاز) + احترام
  `prefers-reduced-motion`. كل زر يعمل فعلاً — لا أزرار زخرفية.
- القارئ: رسم بـ `devicePixelRatio` (حتى 3)، fit-to-width في العادي وملء الشاشة،
  تقليب بالأسهم الجانبية + سحب + كيبورد (في RTL: السهم الأيسر = التالي)، زوم +/−،
  وضع ليلي (invert)، حفظ الموضع في localStorage، بوك مارك 3D/ورق.
- الشات: نسخة واجهة واتساب بثيم ذهبي المكتبة: فقاعات، وقت الرسالة، ✓ مرسلة /
  ✓✓ زرقاء عند المشاهدة (seenBy>0)، زر 📎 يفتح قايمة مرفقات (صورة/غلاف كتاب)،
  تحديث كل 5 ثوانٍ، تمرير تلقائي.

## 6. قواعد صارمة لكل الوكلاء

1. لا تلمس `~/workspace/smart-digital-library/` (الأصل) ولا الريبو الحي ولا Render الحي.
2. لا PDF ولا أسرار ولا Drive IDs في أي ملف يُنشر. تحقق بـ grep قبل التسليم.
3. لا فحص تسجيل حي (live register probe) أبداً. اختبارات الحسابات على مخزن
   نسخة محلية فقط، وتُمسح بعد الاختبار.
4. لا تدّعِ اختباراً أو فحصاً بصرياً أو نشراً لم يُنفذ. كل نتيجة بورقة أمر وناتج.
5. `node --check` لكل ملف JS قبل التسليم. السيرفر لازم يشتغل محلياً ويرد على
   `/api/health` + `/api/books`.
6. اكتب الكود نظيفاً ومقسّماً (موديولات صغيرة بوظيفة واحدة) مع تعليقات عربية
   موجزة تشرح «لماذا» لا «ماذا».
