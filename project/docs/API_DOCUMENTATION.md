# توثيق الـ API — المكتبة الرقمية الذكية

> **44 مساراً** — من الكود الفعلي (`server/src/*.js`)، تحقّق منها
> `tests/logic.test.js` (§4: كل مسارات العقد موجودة، ولا مسارات زائدة،
> وكل استخدام في الواجهة — 46 استخداماً — مطابق).
> الأساس: `http://localhost:3000` محلياً (أو `SDL_API_BASE` عند النشر).
> كل الأخطاء JSON: `{error: "..."}` بلا stack traces أبداً.
> حدود الجسم: JSON ≤256KB؛ PDF ≤100MB؛ صورة شات ≤5MB.
> المصادقة: `Authorization: Bearer <token>` و/أو `x-admin-token: <ADMIN_TOKEN>`.

## 1. عام (بلا مصادقة)

| المسار | الرد / الملاحظات |
|---|---|
| `GET /api/health` | `{status:"ok", geminiConfigured, driveConfigured, driveFolderConfigured, adminConfigured}` — **مُتحقق 200** |
| `GET /api/books?q&category&author` | كتالوج عام (بلا حقول Drive)؛ `q` يطابق العنوان/المؤلف/التصنيف بـ `includes` — **مُتحقق: 5 كتب، q=جمنون→b3، author→b2، category→5، q=زقزوق→0** |
| `GET /api/books/:id` | كتاب واحد؛ 404 `{error:"Book not found."}` — **مُتحقق** |
| `GET /api/categories` | `[{name,count}]` — **مُتحقق: رعب ×5** |
| `GET /api/authors` | `[{name,count}]` — **مُتحقق: 4 مؤلفين** (b4 مؤلفه null فلا يظهر) |
| `GET /api/books/:id/file` | بث PDF من Drive (206 مع Range أو 200)؛ 404 بلا مانيفست/بلا Drive — **مُتحقق 404 صادقة بلا Drive** |
| `GET /api/achievements` | كتالوج الـ 50 + حالة المستخدم لو أرسل توكناً (اختياري) — **مُتحقق: 50 (25+25)** |
| `GET /api/sync/status` | `{synced:false}` أو `{synced:true, timestamp, added, updated, removed, total, errors}` — **مُتحقق** |

## 2. أمين المكتبة

| المسار | الرد / الملاحظات |
|---|---|
| `POST /api/librarian` `{message}` | `{answer, citedBookIds}`؛ بلا مفتاح → **503 مُتحقق**؛ حد 20/IP/15د → **429 مُتحقق** (مع `Retry-After`) |

## 3. المصادقة والحسابات

| المسار | الرد / الملاحظات |
|---|---|
| `POST /api/auth/register` `{name,email,password,inviteCode?}` | 201 `{user, message}`؛ أول مستخدم = admin بلا دعوة؛ كلمة ≥6 أحرف؛ بريد صالح وفريد؛ كود مستخدم → 400 — **مُتحقق كاملاً في الـ sweep** |
| `POST /api/auth/login` `{email,password}` | `{token, user}`؛ توكن 64 حرف hex؛ pending → 403؛ خطأ → 401 — **مُتحقق** |
| `GET /api/auth/me` | `requireUser`؛ بلا توكن → **401 مُتحقق** |
| `POST /api/auth/logout` | `requireUser`؛ يُبطل التوكن الحالي؛ بعده `me` → **401 مُتحقق** |

## 4. الأدمن — دعوات ومستخدمون وصلاحيات

| المسار | الصلاحية | الرد / الملاحظات |
|---|---|---|
| `POST /api/admin/invites` `{role?}` | `invites` | 201 كود 8 أحرف؛ `role` إما `user` أو `assistant-admin` — **مُتحقق** |
| `GET /api/admin/invites` | `invites` | الأكواد + الدور + usedBy (الأحدث أولاً) |
| `DELETE /api/admin/invites/:code` | `invites` | `{ok:true, deleted}`؛ غير موجود → 404 |
| `GET /api/admin/users` | `approveUsers` | كل المستخدمين (بلا passwordHash) — **مُتحقق** |
| `POST /api/admin/users/:id/approve` | `approveUsers` | `status → approved` — **مُتحقق** |
| `POST /api/admin/users/:id/reject` | `approveUsers` | `status → rejected` |
| `GET /api/admin/permissions` | **الأدمن الرئيسي فقط** | `{permissions:["invites","approveUsers","moderateChat","manageBooks"]}` — **مُتحقق 200 للأدمن / 403 للقارئ** |
| `POST /api/admin/users/:id/permissions` `{permissions}` | **الأدمن الرئيسي فقط** | ضبط مفاتيح boolean لمساعد واحد؛ غير مساعد → 400 — **مُتحقق: إيقاف `invites` جعل المساعد يُرفض بـ 403 عند إنشاء دعوة** |

## 5. الأدمن — كتب ومزامنة ونسخة احتياطية

| المسار | الصلاحية | الرد / الملاحظات |
|---|---|---|
| `POST /api/sync` | `manageBooks` | يشغّل `drive.sync()`؛ بلا Drive → **500 JSON عامة مُتحققة** |
| `GET /api/admin/overrides` | `manageBooks` | `{bookId: patch}` — **مُتحقق: `{}` ثم بعد الضبط** |
| `POST /api/admin/overrides` `{id, patch}` | `manageBooks` | `patch` كائن للدمج أو `null` للمسح؛ كتاب غير موجود → 404 — **مُتحقق: ضبط عنوان b1 ظهر في `GET /api/books/b1`، والمسح أعاده** |
| `GET /api/admin/backup/status` | `manageBooks` | `{configured, driveFileName:"sdl-app-data.json", driveFileId, lastBackupAt, lastError, pendingChanges}` — **مُتحقق: configured:false بلا Drive** |
| `POST /api/admin/backup` | `manageBooks` | `{ok, ...status}`؛ بلا Drive → `{ok:false}` مع 200 — **مُتحقق** |
| `POST /api/books/upload` (multipart: `file` + `category`) | `requirePermission('manageBooks')` — بلا توكن → 403، وقارئ بلا الصلاحية → 403 (إصلاح S-01 في 2026-12-09؛ الأصل كان بلا مصادقة) | 201 كتاب عام؛ PDF فقط ≤100MB؛ العنوان من اسم الملف (`عنوان - مؤلف.pdf`) |

## 6. الشات

| المسار | الصلاحية | الرد / الملاحظات |
|---|---|---|
| `GET /api/chat/messages` | موافَق عليه | آخر 100 + `seenBy` لكل رسالة؛ الأدمن (`role=admin`) يرى المعلّقة أيضاً — **مُتحقق** |
| `POST /api/chat/messages` `{text, bookId?}` | موافَق عليه | 201؛ أي رقم (لاتيني/عربي) → **400 مُتحقق**؛ >1000 حرف → 400؛ `bookId` غير موجود → 400 |
| `POST /api/chat/seen` `{lastId}` | موافَق عليه | `{ok:true}` — **مُتحقق** |
| `POST /api/chat/upload` (multipart `file`) | موافَق عليه | 201 رفع `pending`؛ صورة فقط (JPEG/PNG/WebP/GIF) ≤5MB — **مُتحقق: PNG 1×1 قُبل، وملف نصي رُفض 400** |
| `GET /api/chat/uploads/:id` | عام مع قيد | معلّقة: أدمن فقط (وإلا 404)؛ موافَق عليها: الكل — **مُتحقق: 404 للقارئ قبل الموافقة، 200 image/png بعدها** |
| `GET /api/admin/chat/uploads` | `moderateChat` | كل الرفوعات (الأحدث أولاً) — **مُتحقق** |
| `POST /api/admin/chat/messages/:id/approve` | `moderateChat` | يعيد الرسالة |
| `POST /api/admin/chat/messages/:id/delete` | `moderateChat` | `{ok:true, deleted}` — **مُتحقق** |
| `POST /api/admin/chat/uploads/:id/approve` | `moderateChat` | يحوّل الصورة لرسالة صورة في التدفق — **مُتحقق** |
| `POST /api/admin/chat/uploads/:id/delete` | `moderateChat` | يحذف السجل والملف |

## 7. المهام والإنجازات والتقدم والإشارات

| المسار | الصلاحية | الرد / الملاحظات |
|---|---|---|
| `GET /api/tasks/daily` | موافَق عليه | `{date, streak, points, tasks:[{id,title,description,points,type,completed,completedAt}]}` — **مُتحقق: 6 مهام** |
| `POST /api/tasks/:id/complete` `{bookId?, rating?}` | موافَق عليه | يتحقق من شرط المهمة (قراءة 10 صفحات / رسالة اليوم / إشارة اليوم...)؛ مرة يومياً؛ يعيد `{task, points, newlyEarned}` — **مُتحقق: مهمة chat منحت 15 نقطة + m01 + m22** |
| `POST /api/me/progress` `{type, amount?}` | موافَق عليه | يزيد عدّاداً (8 أنواع)؛ amount 1–1000 |
| `POST /api/me/read` `{bookId, page, pagesRead?}` | موافَق عليه | يزيد `pages_read`، و`night_reads` (22:00–05:00 بتوقيت السيرفر)، و`books_finished` عند بلوغ آخر صفحة، وتقدم صفحات اليوم — **مُتحقق: 10 صفحات + إنهاء b1 منح m06, m13, h15** |
| `POST /api/bookmarks` `{bookId, page, style, note?}` | موافَق عليه | 201؛ `style` إما `3d` أو `paper` — **مُتحقق** |
| `GET /api/bookmarks` | موافَق عليه | إشارات المستخدم مع عناوين الكتب — **مُتحقق** |
| `DELETE /api/bookmarks/:id` | موافَق عليه | `{ok:true, deleted}` — **مُتحقق** (لا يُنقص العدّاد — انظر `DATABASE_SCHEMA.md §2.5`) |

## 8. نموذج الصلاحيات (ملخص)

```
requireUser          — توكن Bearer صالح (أي حالة)
requireApprovedUser  — + status = approved
requirePermission(p) — الأدمن الرئيسي، أو x-admin-token صالح،
                       أو أدمن مساعد موافَق عليه وصلاحيته p = ON
requireSiteAdmin     — الأدمن الرئيسي فقط (حساب admin أو x-admin-token)
```

- الأدمن الرئيسي يمرّ من كل `requirePermission` ضمناً.
- المساعد بصلاحية OFF يُرفض بـ 403: `This permission is switched off for your account.`
- بلا مصادقة: 401 (`Not signed in`) أو 403 (`Permission/Admin access required`).

## 9. حالات الخطأ المُتحققة في الـ sweep (2026-12-09)

| الحالة | المسار | النتيجة |
|---|---|---|
| 400 | شات برقم | `Messages may not contain numbers.` |
| 400 | رفع ملف غير صورة | `Only image files (JPEG, PNG, WebP, GIF) are accepted.` |
| 401 | `/api/auth/me` بلا توكن | `Not signed in. Please log in first.` |
| 401 | `/api/auth/me` بعد logout | نفس الرسالة |
| 403 | دخول حساب pending | `Your account is waiting for admin approval.` |
| 403 | قارئ يقرأ `/api/admin/permissions` | `Admin access required.` |
| 403 | مساعد بلا صلاحية دعوات ينشئ دعوة | `This permission is switched off for your account.` |
| 404 | كتاب غير موجود | `Book not found.` |
| 404 | صورة معلّقة لقارئ عادي | 404 (إخفاء متعمد) |
| 404 | أوفررايد لكتاب غير موجود | `Book not found.` |
| 404 | بث كتاب بلا Drive | `This book has no file linked yet. Run a Drive sync first.` |
| 429 | أمين مكتبة بعد 20 طلباً | 429 + `Retry-After` |
| 500 | مزامنة بلا Drive | `Internal server error.` (بلا stack) |
| 503 | أمين مكتبة بلا مفتاح | `The AI librarian is not configured on this server...` |
