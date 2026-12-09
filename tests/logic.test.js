'use strict';
/**
 * tests/logic.test.js — اختبارات منطق Node (بلا متصفح، بلا شبكة).
 * تُشغَّل بـ:  node tests/logic.test.js
 * تخرج بـ 0 عند النجاح، و1 عند أي فشل. كل قسم يطبع عدّاداته.
 *
 * الأقسام:
 *  1. تطبيع البحث العربي + درجات المطابقة (من assets/js/core.js الفعلي،
 *     يُحمَّل في صندوق vm مع بدائل للمتصفح).
 *  2. كتالوج الإنجازات = 50 بالظبط (25 قارئ مسيطر + 25 قارئ هادئ).
 *  3. تحقق صيغة مخزن البيانات (defaultData + عينة مخزن كاملة).
 *  4. جرد مسارات API: كل مسارات العقد موجودة في الباك إند، وكل مسار
 *     تستخدمه الواجهة موجود في الباك إند.
 */
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
let passed = 0;
let failed = 0;
const failures = [];

function check(name, fn) {
  try {
    fn();
    passed += 1;
  } catch (err) {
    failed += 1;
    failures.push(`${name}: ${err.message}`);
    console.error(`  ✗ ${name}\n    ${err.message}`);
  }
}

// ---------------------------------------------------------------------------
// 1. البحث العربي — تحميل core.js الفعلي في صندوق vm
// ---------------------------------------------------------------------------
console.log('== 1. Arabic search (assets/js/core.js, loaded via vm) ==');
const coreSrc = fs.readFileSync(path.join(ROOT, 'assets/js/core.js'), 'utf8');
const sandbox = {
  console,
  setTimeout,
  clearTimeout,
  JSON,
  Math,
  Date,
  Array,
  Object,
  String,
  Number,
  URL,
  URLSearchParams,
  CustomEvent: class CustomEvent { constructor() {} },
  Blob: class Blob {},
  FormData: class FormData { append() {} },
  fetch: async () => { throw new Error('no network in tests'); },
  localStorage: {
    _m: new Map(),
    getItem(k) { return this._m.has(k) ? this._m.get(k) : null; },
    setItem(k, v) { this._m.set(k, String(v)); },
    removeItem(k) { this._m.delete(k); },
  },
  navigator: {},
  location: { search: '', href: 'http://localhost/', origin: 'http://localhost', protocol: 'http:', pathname: '/index.html' },
  document: {
    addEventListener() {},
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: () => ({ style: {}, appendChild() {}, addEventListener() {} }),
    dispatchEvent() {},
    body: { appendChild() {}, dataset: {} },
    documentElement: { setAttribute() {}, getAttribute: () => 'dark' },
  },
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(coreSrc, sandbox, { filename: 'core.js' });
const { normAr, stripAl, fuzzyScore, searchBooks, coverClass, fmtSize, esc } = sandbox;

check('normAr: أ/إ/آ/ٱ → ا', () => {
  assert.strictEqual(normAr('أحمد إبراهيم آدم ٱبن'), 'احمد ابراهيم ادم ابن');
});
check('normAr: ة → ه، ى → ي', () => {
  assert.strictEqual(normAr('مكتبة عربية مصطفى'), 'مكتبه عربيه مصطفي');
});
check('normAr: إزالة التشكيل والتطويل', () => {
  assert.strictEqual(normAr('مُخْطُوطَة'), 'مخطوطه');
  assert.strictEqual(normAr('كـتـاب'), 'كتاب');
});
check('normAr: تقليم ومسافات', () => {
  assert.strictEqual(normAr('  جمنون  '), 'جمنون');
  assert.strictEqual(normAr(''), '');
  assert.strictEqual(normAr(null), '');
});
check('stripAl: إزالة «ال» البادئة', () => {
  assert.strictEqual(stripAl('العهد'), 'عهد');
  assert.strictEqual(stripAl('جمنون'), 'جمنون');
});
check('fuzzyScore: تطابق تام = 100', () => {
  assert.strictEqual(fuzzyScore('جمنون', 'جمنون'), 100);
});
check('fuzzyScore: بادئة = 90', () => {
  assert.strictEqual(fuzzyScore('جمن', 'جمنون'), 90);
});
check('fuzzyScore: تضمين = 75', () => {
  assert.strictEqual(fuzzyScore('منون', 'جمنون'), 75);
});
check('fuzzyScore: كلمات جزئية 40–90', () => {
  const s = fuzzyScore('العهد الاخير', 'العهد الأخير');
  assert.ok(s >= 90, `expected >=90, got ${s}`);
  const s2 = fuzzyScore('العهد شيء', 'العهد الأخير');
  assert.strictEqual(s2, 65); // كلمة واحدة من اثنتين: 40 + 50*1/2
});
check('fuzzyScore: لا تطابق = 0، واستعلام فارغ = 0', () => {
  assert.strictEqual(fuzzyScore('زقزوق', 'جمنون'), 0);
  assert.strictEqual(fuzzyScore('', 'جمنون'), 0);
});
check('fuzzyScore: متسامح مع الهمزات والتاء المربوطة', () => {
  assert.strictEqual(fuzzyScore('مخطوطه بن اسحاق', 'مخطوطة بن إسحاق'), 100);
});
check('searchBooks: يجد بالعنوان والمؤلف والتصنيف، مرتباً بالدرجة', () => {
  const books = [
    { id: 'b1', title: 'العهد الأخير', author: 'لؤي فائز فلمبان', category: 'رعب', categoryPath: 'كتب/رعب' },
    { id: 'b2', title: 'مخطوطة بن إسحاق - مدينة الموتى', author: 'حسن الجندي', category: 'رعب', categoryPath: 'كتب/رعب' },
    { id: 'b3', title: 'جمنون', author: 'نادية الشهري', category: 'رعب', categoryPath: 'كتب/رعب' },
  ];
  const r = searchBooks('اسحاق', books);
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].book.id, 'b2');
  assert.ok(r[0].score >= 75);
  const all = searchBooks('رعب', books);
  assert.strictEqual(all.length, 3);
  const none = searchBooks('زقزوق', books);
  assert.strictEqual(none.length, 0);
  const empty = searchBooks('   ', books);
  assert.strictEqual(empty.length, 3);
  assert.ok(empty.every((x) => x.score === 100));
});
check('coverClass: حتمي من id الكتاب (نفس id = نفس اللون)', () => {
  const a = coverClass({ id: 'b1', title: 'x' });
  const b = coverClass({ id: 'b1', title: 'y' });
  const c = coverClass({ id: 'b2', title: 'x' });
  assert.strictEqual(a, b);
  assert.ok(/^p[0-4]$/.test(a), `unexpected class ${a}`);
  assert.ok(/^p[0-4]$/.test(c));
});
check('fmtSize: تنسيق الأحجام', () => {
  assert.strictEqual(fmtSize(null), 'غير معروف');
  assert.strictEqual(fmtSize(500), '500 بايت');
  assert.strictEqual(fmtSize(2048), '2.0 ك.ب');
  assert.strictEqual(fmtSize(16418081), '15.66 م.ب');
});
check('esc: هروب HTML', () => {
  assert.strictEqual(esc('<a href="x">&\'y'), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;y');
});

// ---------------------------------------------------------------------------
// 2. كتالوج الإنجازات
// ---------------------------------------------------------------------------
console.log('== 2. Achievements catalog (server/src/achievements.js) ==');
const { ACHIEVEMENTS, COUNTER_TYPES, emptyCounters } = require(path.join(ROOT, 'server/src/achievements.js'));

check('الإجمالي = 50 إنجازاً بالظبط', () => {
  assert.strictEqual(ACHIEVEMENTS.length, 50);
});
check('25 قارئ مسيطر + 25 قارئ هادئ', () => {
  const m = ACHIEVEMENTS.filter((a) => a.track === 'قارئ مسيطر').length;
  const h = ACHIEVEMENTS.filter((a) => a.track === 'قارئ هادئ').length;
  assert.strictEqual(m, 25);
  assert.strictEqual(h, 25);
});
check('ids فريدة وبالنمط m01–m25 / h01–h25', () => {
  const ids = ACHIEVEMENTS.map((a) => a.id);
  assert.strictEqual(new Set(ids).size, 50);
  const mIds = ids.filter((i) => i.startsWith('m')).sort();
  const hIds = ids.filter((i) => i.startsWith('h')).sort();
  assert.deepStrictEqual(mIds, Array.from({ length: 25 }, (_, i) => `m${String(i + 1).padStart(2, '0')}`));
  assert.deepStrictEqual(hIds, Array.from({ length: 25 }, (_, i) => `h${String(i + 1).padStart(2, '0')}`));
});
check('كل إنجاز: عنوان + وصف + شرط نوعه من COUNTER_TYPES وعتبته > 0', () => {
  for (const a of ACHIEVEMENTS) {
    assert.ok(a.title && typeof a.title === 'string', `${a.id} بلا عنوان`);
    assert.ok(a.description && typeof a.description === 'string', `${a.id} بلا وصف`);
    assert.ok(COUNTER_TYPES.includes(a.condition.type), `${a.id} نوع شرط غير معروف: ${a.condition.type}`);
    assert.ok(Number.isFinite(a.condition.threshold) && a.condition.threshold > 0, `${a.id} عتبة غير صالحة`);
  }
});
check('العتبات متصاعدة داخل كل مجموعة (نوع + مسار)', () => {
  const groups = {};
  for (const a of ACHIEVEMENTS) {
    const k = `${a.track}:${a.condition.type}`;
    (groups[k] = groups[k] || []).push(a.condition.threshold);
  }
  for (const [k, ts] of Object.entries(groups)) {
    const sorted = [...ts].sort((x, y) => x - y);
    assert.deepStrictEqual(ts, sorted, `العتبات غير متصاعدة في ${k}: ${ts}`);
  }
});
check('emptyCounters: 8 عدّادات كلها صفر', () => {
  const c = emptyCounters();
  assert.deepStrictEqual(Object.keys(c).sort(), [...COUNTER_TYPES].sort());
  assert.ok(Object.values(c).every((v) => v === 0));
});

// ---------------------------------------------------------------------------
// 3. صيغة مخزن البيانات
// ---------------------------------------------------------------------------
console.log('== 3. App-data store schema (server/src/appdata.js) ==');
const appdata = require(path.join(ROOT, 'server/src/appdata.js'));

function validateStore(data) {
  const errors = [];
  const topKeys = ['users', 'sessions', 'invites', 'chatMessages', 'chatUploads', 'chatSeen', 'tasks', 'counters', 'achievements', 'bookmarks', 'seq'];
  for (const k of topKeys) {
    if (!(k in data)) errors.push(`مفتاح علوي مفقود: ${k}`);
  }
  for (const u of data.users || []) {
    for (const f of ['id', 'name', 'email', 'passwordHash', 'role', 'status', 'createdAt']) {
      if (!(f in u)) errors.push(`مستخدم ${u.id || '?'} يفتقد ${f}`);
    }
    if (!['admin', 'assistant-admin', 'user'].includes(u.role)) errors.push(`دور غير صالح: ${u.role}`);
    if (!['approved', 'pending', 'rejected'].includes(u.status)) errors.push(`حالة غير صالحة: ${u.status}`);
    if (u.permissions) {
      for (const p of ['invites', 'approveUsers', 'moderateChat', 'manageBooks']) {
        if (typeof u.permissions[p] !== 'boolean') errors.push(`صلاحية ${p} ليست boolean للمستخدم ${u.id}`);
      }
    }
  }
  for (const s of data.sessions || []) {
    if (!s.tokenHash || !s.userId) errors.push('جلسة بلا tokenHash/userId');
  }
  for (const i of data.invites || []) {
    if (!i.code || !['user', 'assistant-admin'].includes(i.role)) errors.push(`دعوة غير صالحة: ${JSON.stringify(i)}`);
  }
  for (const m of data.chatMessages || []) {
    if (!['approved', 'pending', 'deleted'].includes(m.status)) errors.push(`رسالة بحالة غير صالحة: ${m.status}`);
  }
  for (const u of data.chatUploads || []) {
    if (!['pending', 'approved', 'deleted'].includes(u.status)) errors.push(`رفع بحالة غير صالحة: ${u.status}`);
  }
  for (const [uid, rec] of Object.entries(data.chatSeen || {})) {
    if (!rec.lastId) errors.push(`chatSeen[${uid}] بلا lastId`);
  }
  for (const [uid, days] of Object.entries(data.tasks || {})) {
    for (const [day, entry] of Object.entries(days)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) errors.push(`يوم مهمة بصيغة خاطئة: ${day}`);
      for (const [tid, t] of Object.entries(entry)) {
        if (tid === 'progress') continue;
        if (typeof t.completed !== 'boolean') errors.push(`مهمة ${tid} بلا completed boolean`);
      }
    }
  }
  for (const [uid, c] of Object.entries(data.counters || {})) {
    for (const t of COUNTER_TYPES) {
      if (typeof c[t] !== 'number') errors.push(`عدّاد ${t} مفقود/غير رقمي للمستخدم ${uid}`);
    }
  }
  for (const b of data.bookmarks || []) {
    if (!['3d', 'paper'].includes(b.style)) errors.push(`إشارة بأسلوب غير صالح: ${b.style}`);
  }
  return errors;
}

check('defaultData: كل المفاتيح العلوية الـ 11 موجودة وأنواعها صحيحة', () => {
  const d = appdata.defaultData();
  const errs = validateStore(d);
  assert.deepStrictEqual(errs, []);
  assert.deepStrictEqual(d.users, []);
  assert.deepStrictEqual(d.seq, { user: 0, message: 0, upload: 0, bookmark: 0 });
});
check('validateStore: عينة مخزن كاملة صالحة', () => {
  const sample = {
    users: [
      { id: 'u1', name: 'أدمن', email: 'a@x.com', passwordHash: '$2b$10$xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx', role: 'admin', status: 'approved', createdAt: '2026-12-09T00:00:00.000Z', streak: 3, lastLoginDate: '2026-12-09', points: 40 },
      { id: 'u2', name: 'مساعد', email: 'b@x.com', passwordHash: '$2b$10$yyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyy', role: 'assistant-admin', status: 'approved', createdAt: '2026-12-09T00:00:00.000Z', streak: 1, lastLoginDate: '2026-12-09', points: 0, permissions: { invites: true, approveUsers: false, moderateChat: true, manageBooks: false } },
      { id: 'u3', name: 'قارئ', email: 'c@x.com', passwordHash: '$2b$10$zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz', role: 'user', status: 'pending', createdAt: '2026-12-09T00:00:00.000Z', streak: 0, lastLoginDate: null, points: 0 },
    ],
    sessions: [{ tokenHash: 'ab'.repeat(32), userId: 'u1', createdAt: '2026-12-09T00:00:00.000Z' }],
    invites: [{ code: 'ABCD1234', role: 'assistant-admin', createdBy: 'u1', createdAt: '2026-12-09T00:00:00.000Z', usedBy: 'u2', usedAt: '2026-12-09T00:00:00.000Z' }],
    chatMessages: [{ id: 'm1', userId: 'u1', userName: 'أدمن', text: 'أهلاً', bookId: null, imageId: null, status: 'approved', createdAt: '2026-12-09T00:00:00.000Z' }],
    chatUploads: [{ id: 'up1', userId: 'u1', userName: 'أدمن', filename: 'up1.jpg', mimeType: 'image/jpeg', size: 1234, status: 'pending', createdAt: '2026-12-09T00:00:00.000Z' }],
    chatSeen: { u2: { lastId: 'm1', at: '2026-12-09T00:00:00.000Z' } },
    tasks: { u1: { '2026-12-09': { login: { completed: true, at: '2026-12-09T00:00:00.000Z' }, progress: { pages: 10 } } } },
    counters: { u1: { streak_days: 3, pages_read: 10, books_finished: 0, tasks_done: 1, chat_messages: 1, bookmarks: 0, favorites: 0, night_reads: 0 } },
    achievements: { u1: ['m01', 'm06'] },
    bookmarks: [{ id: 'bm1', userId: 'u1', bookId: 'b1', page: 42, style: '3d', note: null, createdAt: '2026-12-09T00:00:00.000Z' }],
    seq: { user: 3, message: 1, upload: 1, bookmark: 1 },
  };
  assert.deepStrictEqual(validateStore(sample), []);
});
check('validateStore: يكشف مخزناً فاسداً (دور غير صالح + أسلوب إشارة خاطئ)', () => {
  const bad = appdata.defaultData();
  bad.users.push({ id: 'u9', name: 'x', email: 'x@x.com', passwordHash: 'h', role: 'superuser', status: 'approved', createdAt: '2026-12-09T00:00:00.000Z' });
  bad.bookmarks.push({ id: 'bm9', userId: 'u9', bookId: 'b1', page: 1, style: 'gold', note: null, createdAt: '2026-12-09T00:00:00.000Z' });
  const errs = validateStore(bad);
  assert.ok(errs.length >= 2, `expected >=2 errors, got ${errs.length}`);
});
check('nextId: تسلسل ids', () => {
  const d = appdata.defaultData();
  assert.strictEqual(appdata.nextId(d, 'user', 'u'), 'u1');
  assert.strictEqual(appdata.nextId(d, 'user', 'u'), 'u2');
  assert.strictEqual(appdata.nextId(d, 'message', 'm'), 'm1');
});
check('todayStr/yesterdayStr: صيغة YYYY-MM-DD', () => {
  assert.match(appdata.todayStr(), /^\d{4}-\d{2}-\d{2}$/);
  assert.match(appdata.yesterdayStr(), /^\d{4}-\d{2}-\d{2}$/);
  assert.notStrictEqual(appdata.todayStr(), appdata.yesterdayStr());
});

// ---------------------------------------------------------------------------
// 4. جرد مسارات API
// ---------------------------------------------------------------------------
console.log('== 4. API route inventory (backend vs contract vs frontend) ==');
function scanBackendRoutes() {
  const routes = new Set();
  for (const file of fs.readdirSync(path.join(ROOT, 'server/src')).filter((f) => f.endsWith('.js'))) {
    const src = fs.readFileSync(path.join(ROOT, 'server/src', file), 'utf8');
    const re = /(?:app|router)\.(get|post|delete|put|patch)\s*\(\s*'([^']+)'/g;
    let m;
    while ((m = re.exec(src))) routes.add(`${m[1].toUpperCase()} ${m[2]}`);
  }
  return routes;
}
function scanFrontendApiLiterals() {
  // كل السلاسل النصية "/api/..." في الواجهة + هل بعدها "+" (قالب ديناميكي).
  const hits = [];
  for (const file of fs.readdirSync(path.join(ROOT, 'assets/js')).filter((f) => f.endsWith('.js'))) {
    const src = fs.readFileSync(path.join(ROOT, 'assets/js', file), 'utf8');
    const re = /"(\/api\/[^"]*)"/g;
    let m;
    while ((m = re.exec(src))) {
      const after = src.slice(re.lastIndex).trimStart();
      hits.push({ file, literal: m[1], dynamic: after.startsWith('+') });
    }
  }
  return hits;
}
function backendRegex(routePath) {
  return new RegExp('^' + routePath.replace(/:[^/]+/g, '[^/]+') + '$');
}

const EXPECTED_CONTRACT_ROUTES = [
  'GET /api/health', 'GET /api/books', 'GET /api/books/:id', 'GET /api/categories',
  'GET /api/authors', 'GET /api/books/:id/file', 'POST /api/librarian', 'POST /api/sync',
  'GET /api/sync/status', 'GET /api/admin/overrides', 'POST /api/admin/overrides',
  'GET /api/admin/backup/status', 'POST /api/admin/backup', 'POST /api/books/upload',
  'POST /api/auth/register', 'POST /api/auth/login', 'GET /api/auth/me', 'POST /api/auth/logout',
  'POST /api/admin/invites', 'GET /api/admin/invites', 'DELETE /api/admin/invites/:code',
  'GET /api/admin/users', 'POST /api/admin/users/:id/approve', 'POST /api/admin/users/:id/reject',
  'GET /api/admin/permissions', 'POST /api/admin/users/:id/permissions',
  'GET /api/chat/messages', 'POST /api/chat/messages', 'POST /api/chat/seen',
  'POST /api/chat/upload', 'GET /api/chat/uploads/:id', 'GET /api/admin/chat/uploads',
  'POST /api/admin/chat/messages/:id/approve', 'POST /api/admin/chat/messages/:id/delete',
  'POST /api/admin/chat/uploads/:id/approve', 'POST /api/admin/chat/uploads/:id/delete',
  'GET /api/tasks/daily', 'POST /api/tasks/:id/complete', 'GET /api/achievements',
  'POST /api/me/progress', 'POST /api/me/read', 'POST /api/bookmarks', 'GET /api/bookmarks',
  'DELETE /api/bookmarks/:id',
];

const backendRoutes = scanBackendRoutes();
const backendPaths = [...backendRoutes].map((r) => r.split(' ')[1]);

check('كل مسارات العقد الـ 44 موجودة في الباك إند', () => {
  assert.strictEqual(EXPECTED_CONTRACT_ROUTES.length, 44);
  const missing = EXPECTED_CONTRACT_ROUTES.filter((r) => !backendRoutes.has(r));
  assert.deepStrictEqual(missing, []);
});
check('لا مسارات API زائدة غير موثقة في العقد', () => {
  const extra = [...backendRoutes].filter((r) => !EXPECTED_CONTRACT_ROUTES.includes(r));
  assert.deepStrictEqual(extra, []);
});
check('كل مسار تستخدمه الواجهة موجود في الباك إند', () => {
  const hits = scanFrontendApiLiterals();
  assert.ok(hits.length > 0, 'لم يُعثر على أي مسار في الواجهة');
  const unmatched = [];
  for (const h of hits) {
    let ok;
    if (!h.dynamic) {
      // سلسلة كاملة: يجب أن تطابق مسار باك إند حرفياً (مع :param).
      ok = backendPaths.some((p) => backendRegex(p).test(h.literal));
    } else {
      // بادئة قالب ديناميكي: يجب أن يبدأ بها مسار باك إند واحد على الأقل.
      ok = backendPaths.some((p) => p.startsWith(h.literal) || backendRegex(p).test(h.literal + 'x'));
    }
    if (!ok) unmatched.push(`${h.file}: ${h.literal}${h.dynamic ? ' (+...)' : ''}`);
  }
  assert.deepStrictEqual(unmatched, []);
  console.log(`    (فحص ${hits.length} استخداماً لمسار API في الواجهة — كلها مطابقة)`);
});
check('المسارات الثلاثة المُصلَحة تُستخدم فعلاً في admin.js', () => {
  const adminJs = fs.readFileSync(path.join(ROOT, 'assets/js/admin.js'), 'utf8');
  for (const p of ['/api/admin/permissions', '/api/admin/overrides', '/api/sync/status', '/api/admin/backup/status']) {
    assert.ok(adminJs.includes(`"${p}"`), `admin.js لا يستخدم ${p}`);
  }
  const adminHtml = fs.readFileSync(path.join(ROOT, 'admin.html'), 'utf8');
  for (const id of ['assistantsPerms', 'srvOverrides', 'syncStatus', 'backupStatus', 'edSaveServer']) {
    assert.ok(adminHtml.includes(`id="${id}"`), `admin.html يفتقد العنصر ${id}`);
  }
});
check('data/books.json: 5 كتب، تصنيف واحد «رعب»، بلا حقول Drive داخلية', () => {
  const books = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/books.json'), 'utf8'));
  assert.strictEqual(books.length, 5);
  assert.deepStrictEqual(books.map((b) => b.id), ['b1', 'b2', 'b3', 'b4', 'b5']);
  assert.ok(books.every((b) => b.category === 'رعب'));
  assert.strictEqual(books.find((b) => b.id === 'b4').author, null);
  const internal = ['driveFileId', 'driveId', 'fileId', 'driveUrl', 'webViewLink', 'webContentLink', 'downloadUrl'];
  for (const b of books) {
    for (const f of internal) assert.ok(!(f in b), `${b.id} يحوي حقلاً داخلياً ${f}`);
  }
  assert.strictEqual(books.reduce((s, b) => s + (b.pages || 0), 0), 1521); // 266+185+476+256+338
});

// ---------------------------------------------------------------------------
console.log(`\nRESULT: ${passed} passed, ${failed} failed`);
if (failed) {
  console.error('FAILURES:');
  for (const f of failures) console.error(` - ${f}`);
  process.exit(1);
}
