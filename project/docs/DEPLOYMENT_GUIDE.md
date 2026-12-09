# دليل النشر — المكتبة الرقمية الذكية

> **لم يُنفَّذ أي نشر في هذه المهمة** (ممنوع — بناء محلي فقط).
> هذا الدليل من الكود الفعلي (`render.yaml` + `server/.env.example` +
> `assets/js/config.js` + `CONTRACT.md`)، وخطواته لم تُجرَّب حياً —
> **NOT VERIFIED** حتى يوافق مينا وينفَّذ النشر.

## 1. المكونان

| المكون | المضيف | المصدر |
|---|---|---|
| الواجهة الستاتيك | GitHub Pages | جذر الريبو (22 صفحة + `assets/` + `data/`) |
| الباك إند | Render Free (Web Service) | `server/` عبر `render.yaml` (Blueprint) |

## 2. قبل النشر — قائمة فحص

- [ ] `node tests/logic.test.js` — 31/31 ناجحة.
- [ ] `node --check` لكل ملفات JS.
- [ ] grep أسرار/PDF/Drive IDs نظيف (انظر `TEST_PLAN.md §5`).
- [ ] `data/books.json` مطابق للأصل (SHA256 في `OVERVIEW.md`).
- [ ] موافقة مينا الصريحة على النشر (إلزامية — لا نشر تلقائي).
- [ ] **قبل النشر العام:** إصلاح S-01 (مصادقة `POST /api/books/upload`)
      في `SECURITY_MODEL.md`، وتقييد CORS (الافتراضي `*` للتطوير فقط).

## 3. الباك إند على Render (يدوي — لا نشر تلقائي من push)

**Render لا ينشر تلقائياً من pushات GitHub** — أي تحديث يحتاج **نشراً
يدوياً** من لوحة Render (Manual Deploy).

1. في Render: **New → Blueprint** → اربط الريبو → يقرأ `render.yaml`:
   - الخدمة: `smart-digital-library`، نوع `web`، خطة `free`،
     `rootDir: server`، `buildCommand: npm install`، `startCommand: npm start`.
   - `PORT: 10000`، `NODE_ENV: production`، `FRONTEND_ORIGIN: https://elmon1.github.io`،
     `GEMINI_MODEL: gemini-3.5-flash-lite`.
2. **الأسرار تُضبط في لوحة Render فقط، أبداً في أي ملف** (كلها `sync: false`
   في `render.yaml`):
   - `GEMINI_API_KEY` — من Google AI Studio (أمين المكتبة؛ بلا مفتاح
     يجيب 503 — الموقع يعمل بدونه).
   - `DRIVE_ROOT_FOLDER_ID` — id مجلد «كتب» على Drive.
   - `GOOGLE_OAUTH_CLIENT_ID` / `GOOGLE_OAUTH_CLIENT_SECRET` /
     `GOOGLE_OAUTH_REFRESH_TOKEN` — **الخيار المفضل** (الرفع يجب أن يكون
     مملوكاً لحساب المالك؛ حساب الخدمة بلا حصة تخزين فيرفع بـ 403).
   - `GOOGLE_SERVICE_ACCOUNT_JSON` — بديل للقراءة فقط (مسار ملف أو JSON خام؛
     و`GOOGLE_SERVICE_ACCOUNT_JSON_CONTENT` مقبول أيضاً).
   - `ADMIN_TOKEN` — سلسلة عشوائية طويلة (يولّدها Render تلقائياً إن لم
     تُضبط: `generateValue: true`).
3. بعد أول تشغيل: السيرفر يستعيد `data/app-data.local.json` من نسخة Drive
   (`sdl-app-data.json`) إن وُجدت وكان الملف المحلي مفقوداً.
4. **ملاحظة Render Free:** الخدمة تنام بعد ~15 دقيقة خمول؛ الواجهة
   توقظها عبر `wakeBackend()` (poll على `/api/health` حتى ~75 ثانية).
   نظام الملفات مؤقت — لذلك النسخة الاحتياطية على Drive إلزامية.

## 4. الواجهة على GitHub Pages

1. **الخطوة الوحيدة التي تتغير عند النشر:** ملء `assets/js/config.js`:
   ```js
   window.SDL_API_BASE = "https://smart-digital-library.onrender.com";
   ```
   يُسلَّم الملف **بقيمة فارغة عمداً** محلياً؛ خطوة النشر تملؤه.
   ممنوع وضع أي مفاتيح أو توكنات فيه أبداً.
2. انشر جذر الريبو على Pages (فرع `main`). لا خطوة بناء.
3. **تحذير:** رابط Render يبقى نائماً حتى أول إيقاظ؛ أول زيارة للواجهة
   قد تتأخر ~75 ثانية قبل أن تعمل المزايا الخلفية (الكتب نفسها تُحمَّل
   من `data/books.json` المحلي فوراً كبديل).

## 5. متغيرات البيئة (الأسماء فقط — لا قيم أبداً في الكود)

| المتغير | الغرض | إلزامي؟ |
|---|---|---|
| `GEMINI_API_KEY` | أمين المكتبة | لا (503 بدونه) |
| `GEMINI_MODEL` | الموديل (افتراضي `gemini-3.5-flash-lite`) | لا |
| `DRIVE_ROOT_FOLDER_ID` | مجلد «كتب» | نعم للمزامنة/البث/الرفع |
| `GOOGLE_OAUTH_CLIENT_ID/SECRET/REFRESH_TOKEN` | مصادقة Drive المفضلة | نعم للرفع |
| `GOOGLE_SERVICE_ACCOUNT_JSON` (+`_CONTENT`) | بديل قراءة | لا |
| `ADMIN_TOKEN` | توكن الأدمن المشترك | لا (الدخول بالحسابات أساسي) |
| `FRONTEND_ORIGIN` | CORS (افتراضي `*` للتطوير فقط) | نعم في الإنتاج |
| `PORT` | منفذ السيرفر (افتراضي 3000؛ Render 10000) | لا |

القالب الكامل: `server/.env.example` (انسخه إلى `.env` محلياً —
`.env` في `.gitignore`، ولا يُرفع أبداً).

## 6. التشغيل المحلي (للتطوير والاختبار فقط)

```sh
cd server
npm install          # أو أعد استخدام node_modules الموجودة
cp .env.example .env # واملأ القيم محلياً (لا تُرفع)
npm start            # أو: node src/index.js  (PORT=3000)
```

- السيرفر يقدّم الواجهة الستاتيك من جذر الريبو أيضاً (لراحة التطوير
  المحلي فقط) — ويحظر `/server` و`/data` والملفات النقطية.
- مزامنة لمرة واحدة من سطر الأوامر: `npm run sync` (من `server/`)
  أو `node scripts/sync.js` — يخرج 0 عند النجاح و1 عند الخطأ.

## 7. التراجع

- الواجهة: أعد `SDL_API_BASE` فارغاً أو أعد نشر النسخة السابقة من Pages.
- الباك إند: Manual Deploy لإصدار سابق من لوحة Render.
- **لا تمسح أبداً:** `sdl-app-data.json` على Drive (فيه hashes كلمات
  المرور) ولا `data/drive-manifest.local.json` المحلي.
- إعادة النشر التي تفعّل نظام النسخة تمسح النسخة المؤقتة مرة واحدة
  أخيرة (موثق في قرارات المشروع) — بعدها أول مسجَّل = الأدمن.
