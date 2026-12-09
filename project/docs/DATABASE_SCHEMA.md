# مخطط قاعدة البيانات — المكتبة الرقمية الذكية

> الصيغة **مجمّدة** — توافقية كاملة مع النسخة الحية. منسوخة حرفياً من
> `server/src/appdata.js` و`server/src/db.js` و`CONTRACT.md §2`،
> وتحقق منها اختبار `tests/logic.test.js` (§3) على `defaultData()` وعينة كاملة.

## 1. الملفات

| الملف | المحتوى | يُنشر؟ |
|---|---|---|
| `data/books.json` | الكتالوج (5 كتب) | نعم (عام، بلا حقول Drive) |
| `data/overrides.json` | أوفررايدز الأدمن `{bookId: patch}` | نعم (بلا أسرار) |
| `data/sync-log.json` | نتيجة آخر مزامنة | نعم |
| `data/app-data.local.json` | **المخزن الاجتماعي كاملاً** (حسابات/شات/مهام/...) | **لا** — gitignored، يحوي passwordHash + tokenHash |
| `data/drive-manifest.local.json` | ربط ids ملفات Drive الداخلية بـ ids الكتب | **لا** — gitignored، لا يُقدَّم عبر HTTP أبداً |
| `data/app-data-drive-id.local.json` | كاش id ملف النسخة على Drive | **لا** — gitignored |
| `server/data/chat-uploads/` | صور الشات المرفوعة (ملفات) | **لا** — gitignored |

## 2. مخزن البيانات الاجتماعي (`data/app-data.local.json`)

```json
{
  "users":        [{ "id", "name", "email", "passwordHash", "role", "status",
                     "createdAt", "streak", "lastLoginDate", "points",
                     "permissions?" }],
  "sessions":     [{ "tokenHash", "userId", "createdAt" }],
  "invites":      [{ "code", "role", "createdBy", "createdAt", "usedBy", "usedAt" }],
  "chatMessages": [{ "id", "userId", "userName", "text", "bookId", "imageId",
                     "status", "createdAt" }],
  "chatUploads":  [{ "id", "userId", "userName", "filename", "mimeType", "size",
                     "status", "createdAt" }],
  "chatSeen":     { "[userId]": { "lastId", "at" } },
  "tasks":        { "[userId]": { "[YYYY-MM-DD]": { "[taskId]": { "completed", "at" },
                     "progress": { "pages": 0 } } } },
  "counters":     { "[userId]": { "streak_days", "pages_read", "books_finished",
                     "tasks_done", "chat_messages", "bookmarks", "favorites",
                     "night_reads" } },
  "achievements": { "[userId]": ["achievementId", "..."] },
  "bookmarks":    [{ "id", "userId", "bookId", "page", "style", "note", "createdAt" }],
  "seq":          { "user": 0, "message": 0, "upload": 0, "bookmark": 0 }
}
```

### 2.1 `users`

| الحقل | النوع | ملاحظات |
|---|---|---|
| `id` | string `u<n>` | تسلسلي من `seq.user` (`nextId`) |
| `name` | string ≤100 | مقصوص عند التسجيل |
| `email` | string | صغير الحروف، فريد، بصيغة بريد صالحة |
| `passwordHash` | string | bcrypt (cost 10) — **لا يظهر في أي رد API أبداً** |
| `role` | `admin` \| `assistant-admin` \| `user` | أول مسجَّل = `admin` |
| `status` | `approved` \| `pending` \| `rejected` | الأدمن والمساعد موافَقان فوراً |
| `createdAt` | ISO 8601 | |
| `streak` | number | ستريك دخول يومي (يُزامَن مع `counters.streak_days`) |
| `lastLoginDate` | `YYYY-MM-DD` \| null | |
| `points` | number | مجموع نقاط المهام |
| `permissions?` | `{invites, approveUsers, moderateChat, manageBooks}` booleans | للمساعد فقط؛ المفقود = ON (توافقية رجعية)؛ الأدمن الرئيسي: كل شيء ON ضمناً |

### 2.2 `sessions`

- `tokenHash`: SHA-256 للتوكن (التوكن نفسه: 32 بايت hex عشوائي، 64 حرفاً) — **التوكن الخام لا يُخزَّن أبداً**.
- تُحذف الجلسة عند `POST /api/auth/logout`.

### 2.3 `invites`

- `code`: 8 أحرف من `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (بلا أحرف ملتبسة).
- `role`: `user` أو `assistant-admin`.
- `usedBy`/`usedAt`: null حتى الاستخدام؛ الكود يُستخدم مرة واحدة.
- **لا يُحذف حساب أو كود دعوة مستخدم أبداً** (لا يوجد مسار حذف مستخدمين).

### 2.4 `chatMessages` / `chatUploads`

- `status`: رسالة `approved|pending|deleted` (النصية موافَق عليها تلقائياً
  بعد مرشح الأرقام)؛ رفع `pending|approved|deleted`.
- `imageId`: يربط رسالة صورة برفع موافَق عليه.
- حدود: الرسالة ≤1000 حرف؛ الغرفة تُقصّ لأحدث 500 رسالة؛
  القراءة تعيد آخر 100.
- **انحراف موثق بين العقد والكود:** العقد يختصر `chatSeen` بقيمة
  «lastMessageIndex»، لكن الصيغة الحية الفعلية هي كائن
  `{ lastId, at }` يعتمد عليه منطق `seenBy` في `social.js` —
  أُبقيت الصيغة الحية حرفياً للتوافقية (`appdata.js`).

### 2.5 `tasks` / `counters` / `achievements` / `bookmarks`

- `tasks[userId][YYYY-MM-DD][taskId] = {completed, at}` + `progress.pages`
  (صفحات اليوم لمهمة `read10`).
- `counters`: 8 عدّادات رقمية (انظر الجدول في §2)؛ تُهيأ كلها صفراً
  بـ `emptyCounters()`.
- `achievements[userId]`: مصفوفة ids (مثل `m01`, `h15`) — تُمنح تلقائياً
  ولا تُسحب.
- `bookmarks`: `style` إما `3d` أو `paper`؛ `note` ≤200 حرف أو null.
- **ملاحظة سلوكية مُتحقق منها:** حذف إشارة مرجعية لا يُنقص
  `counters.bookmarks` ولا يسحب إنجازاً مُنح بها (مثل `h06`).

## 3. الكتالوج (`data/books.json`)

مصفوفة عارية (أو كائن `{books: [...]}` — القراءات توحّد، والكتابات
تحافظ على الشكل الذي وُجد). حقول الكتاب:

```json
{
  "id": "b1", "title": "العهد الأخير", "author": "لؤي فائز فلمبان",
  "category": "رعب", "categoryPath": "كتب/رعب", "format": "pdf",
  "sizeBytes": 16418081, "driveModifiedTime": null,
  "addedAt": "2026-12-03", "description": null,
  "descriptionNote": "الوصف غير متوفر في Drive — يمكن تعديله من لوحة الإدارة",
  "language": "ar", "pages": 266, "removed": false
}
```

- `removed: true` = محذوف بأمان أثناء المزامنة (يخفيه `getBooks` عن
  الـ API العام؛ يعود إن عاد الملف).
- الحقول الداخلية (`driveFileId`, `driveId`, `fileId`, `driveUrl`,
  `webViewLink`, `webContentLink`, `downloadUrl`) **تُزال من كل رد API**
  عبر `toPublicBook()` — وتُحقق منها اختبارات المنطق على الكتب الخمسة.

## 4. الأوفررايدز (`data/overrides.json`)

```json
{ "b1": { "title": "...", "author": "...", "description": "..." } }
```

- تُدمج فوق `books.json` عند كل قراءة (`applyOverrides`)؛
  الحقل `id` نفسه لا يُعاد تعريفه أبداً.
- `patch: null` عبر API = مسح الأوفررايد كاملاً للكتاب.
- الحالة الحالية في الريبو: `{}` (فارغ).

## 5. سجل المزامنة (`data/sync-log.json`)

```json
{ "timestamp": "ISO", "added": 0, "updated": 0, "removed": 0,
  "total": 0, "errors": [] }
```

يُكتب في كل مزامنة ناجحة؛ ويُقرأ عبر `GET /api/sync/status`
(أو `{synced:false}` إن لم تجرِ مزامنة بعد).

## 6. مانيفست Drive (`data/drive-manifest.local.json`)

```json
{ "files": { "<driveFileId>": {
    "bookId": "b1", "name": "....pdf", "mimeType": "application/pdf",
    "size": 16418081, "modifiedTime": "ISO", "category": "رعب" } } }
```

محلي فقط، gitignored، لا يُقدَّم عبر HTTP أبداً.

## 7. ضمانات الكتابة

- كل كتابة ملف JSON: **ملف `.tmp` ثم `rename`** (استبدال شبه ذري،
  يمنع ملفات نصف مكتوبة) — في `db.js` و`appdata.js`.
- كل كتابة في مخزن الحسابات تجدول نسخة Drive بعد ثانيتين (debounce)
  + حلقة إعادة كل 5 دقائق للمعلّق.
- لا معاملات ولا قفل ملفات — التزامن المتزامن لطلبين كاتبين قد
  يفقد أحدهما تغييرات الآخر (read-modify-write). مقبول لمكتبة
  شخصية، وموثق كخطر في `SECURITY_MODEL.md`.
