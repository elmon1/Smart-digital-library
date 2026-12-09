# تقرير تدقيق القدرات — إعادة بناء المكتبة الرقمية الذكية
التاريخ: 2026-12-09 — المرحلة 1 من v2.0 (INITIAL CAPABILITY DISCOVERY)

تم التحقق فعلياً بالأوامر في هذه البيئة (ليست ادعاءات):

| القدرة | التصنيف | الدليل |
|---|---|---|
| Terminal / تنفيذ أوامر | AVAILABLE | bash؛ node v24.22.1؛ npm 10.9.4؛ git 2.43.0؛ Python 3.12.3 |
| قراءة/كتابة ملفات محلية | AVAILABLE | مساحة العمل `~/workspace/` قابلة للقراءة والكتابة |
| إقلاع سيرفر Node محلياً + اختبار HTTP | AVAILABLE | `server/node_modules` موجودة (110 حزمة) من الأصل — تُنسخ للاختبار بلا تثبيت |
| GitHub قراءة | AVAILABLE | موصّل (elmon1) — غير مستخدم في هذه المهمة بقرار |
| GitHub كتابة/دفع/PR | REQUIRES USER AUTHORIZATION | موافقة جديدة لكل ملف؛ وممنوعة في هذه المهمة (بناء محلي فقط) |
| npm registry | PARTIALLY AVAILABLE | `npm ping` غير حاسم خلال المهلة؛ لا يُعتمد عليه — لا `npm install` |
| Playwright / Chromium محلي | NOT AVAILABLE | لا binary لـ Chromium ولا كاش Playwright؛ تنزيل المتصفح أعاد 403 سابقاً (2026-12-08) |
| فحص بصري بمتصفح حي | NOT AVAILABLE | الوكلاء الفرعيون بلا متصفح حي؛ الفحص البصري يتم عبر الوكيل الأب أو CI |
| نشر Render | REQUIRES USER AUTHORIZATION | نشر يدوي من اللوحة؛ ممنوع في هذه المهمة — يحتاج موافقة مينا الصريحة لاحقاً |
| وصول حي لـ Google Drive | NOT AVAILABLE | ممنوع لمس ملف `sdl-app-data.json` الحي؛ لا بيانات اعتماد حية في هذه البيئة |
| توليد فيديو | NOT AVAILABLE | 403 دائم لهذا الحساب/المنطقة |

## تبعات القرارات

- **الاختبارات البصرية (375/430/768/1440/1920)**: تُكتب كملفات Playwright specs في
  `tests/` لكنها **NOT VERIFIED محلياً** — تُشغَّل عبر CI بعد موافقة مينا.
- **اختبارات المنطق والـ API**: تُنفَّذ فعلياً محلياً (node + curl) وتُسجَّل نتائجها.
- **لا نشر**: كل المخرجات محلية في `~/workspace/smart-digital-library-rebuild/`.
- **لا تثبيت حزم جديد**: تُعاد استخدام `node_modules` المنسوخة من الأصل.
