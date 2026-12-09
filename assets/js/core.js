// ============================================================
// core.js — قلب الواجهة المحلي
// تحميل الكتب (باك إند أولاً ثم data/books.json ثم نسخة مضمّنة)،
// بحث ضبابي عربي بلا خادم، مفضلات/قائمة قراءة/سجل/رفوف
// (localStorage)، أغلفة CSS حتمية، wakeBackend، رفع الكتاب،
// المظهر، وتنبيهات Toast. بلا أي أسرار أو معرّفات خارجية.
// ============================================================

// نسخة احتياطية مضمّنة = نفس الكتب الخمسة في data/books.json
// (تُستخدم فقط لو تعذّر تحميل الملف والباك إند معاً).
const BOOKS_FALLBACK = [
  {id:"b1",title:"العهد الأخير",author:"لؤي فائز فلمبان",category:"رعب",categoryPath:"كتب/رعب",format:"pdf",sizeBytes:16418081,driveModifiedTime:null,addedAt:"2026-12-03",description:null,descriptionNote:"الوصف غير متوفر في Drive — يمكن تعديله من لوحة الإدارة",language:"ar",pages:266},
  {id:"b2",title:"مخطوطة بن إسحاق - مدينة الموتى",author:"حسن الجندي",category:"رعب",categoryPath:"كتب/رعب",format:"pdf",sizeBytes:1458129,driveModifiedTime:null,addedAt:"2026-12-03",description:null,descriptionNote:"الوصف غير متوفر في Drive — يمكن تعديله من لوحة الإدارة",language:"ar",pages:185},
  {id:"b3",title:"جمنون",author:"نادية الشهري",category:"رعب",categoryPath:"كتب/رعب",format:"pdf",sizeBytes:5105235,driveModifiedTime:null,addedAt:"2026-12-03",description:null,descriptionNote:"الوصف غير متوفر في Drive — يمكن تعديله من لوحة الإدارة",language:"ar",pages:476},
  {id:"b4",title:"اكتب حتى لا أصاب بالجنون",author:null,category:"رعب",categoryPath:"كتب/رعب",format:"pdf",sizeBytes:3730121,driveModifiedTime:null,addedAt:"2026-12-03",description:null,descriptionNote:"الوصف غير متوفر في Drive — يمكن تعديله من لوحة الإدارة",language:"ar",pages:256},
  {id:"b5",title:"ليطمئن قلبي",author:"أدهم شرقاوي",category:"رعب",categoryPath:"كتب/رعب",format:"pdf",sizeBytes:976126,driveModifiedTime:null,addedAt:"2026-12-03",description:null,descriptionNote:"الوصف غير متوفر في Drive — يمكن تعديله من لوحة الإدارة",language:"ar",pages:338}
];
let BOOKS = [];

// تعديلات الأدمن المحلية (localStorage) تُطبَّق فوق أي مصدر.
function getOverrides(){ try{ return JSON.parse(localStorage.getItem("sdl_overrides") || "{}"); }catch(e){ return {}; } }
function applyOverrides(list){ const o = getOverrides(); return list.map(b => o[b.id] ? {...b, ...o[b.id]} : b); }

// الباك إند أولاً (لو مضبوط في config.js) ثم data/books.json ثم النسخة المضمّنة.
async function loadBooks(){
  try{
    if(typeof apiUrl === "function" && window.SDL_API_BASE){
      const r = await fetch(apiUrl("/api/books"));
      if(r.ok){ BOOKS = applyOverrides(await r.json()); return BOOKS; }
    }
    const r = await fetch("data/books.json");
    if(!r.ok) throw 0;
    BOOKS = applyOverrides(await r.json());
  }catch(e){ BOOKS = applyOverrides(BOOKS_FALLBACK); }
  return BOOKS;
}

// ---------- أدوات عامة ----------
function fmtSize(n){
  if(n == null) return "غير معروف";
  if(n < 1024) return n + " بايت";
  if(n < 1048576) return (n / 1024).toFixed(1) + " ك.ب";
  return (n / 1048576).toFixed(2) + " م.ب";
}
function esc(s){ return String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
function qs(k){ return new URLSearchParams(location.search).get(k); }

// ---------- البحث الضبابي العربي (بلا خادم) ----------
// التطبيع: أ/إ/آ/ٱ → ا، ة → ه، ى → ي، إزالة التشكيل والتطويل.
function normAr(s){
  return String(s || "").replace(/[أإآٱ]/g,"ا").replace(/ة/g,"ه").replace(/ى/g,"ي")
    .replace(/[ً-ٖٓ-ٰٟ]/g,"").replace(/ـ/g,"").trim().toLowerCase();
}
function stripAl(s){ return normAr(s).replace(/^ال/,""); }
function fuzzyScore(q, text){
  q = normAr(q); text = normAr(text);
  if(!q) return 0;
  if(text === q) return 100;
  if(text.startsWith(q)) return 90;
  if(text.includes(q)) return 75;
  const qw = q.split(/\s+/).filter(Boolean);
  const hit = qw.filter(w => text.includes(w) || stripAl(text).includes(w)).length;
  if(hit) return Math.round(40 + 50 * hit / qw.length);
  return 0;
}
function searchBooks(q, books){
  books = books || BOOKS;
  if(!q.trim()) return books.map(b => ({book:b, score:100}));
  return books.map(b => {
    const fields = [b.title, b.author || "", b.category, b.categoryPath];
    const s = Math.max(...fields.map(f => fuzzyScore(q, f)));
    return {book:b, score:s};
  }).filter(r => r.score > 0).sort((a,b) => b.score - a.score);
}

// ---------- localStorage ----------
function lsGet(k, d){ try{ return JSON.parse(localStorage.getItem(k)) ?? d; }catch(e){ return d; } }
function lsSet(k, v){ localStorage.setItem(k, JSON.stringify(v)); }

// ---------- المفضلة / اقرأ لاحقاً / السجل / الرفوف / التقييمات ----------
function getFavs(){ return lsGet("sdl_favorites", []); }
function isFav(id){ return getFavs().includes(id); }
function toggleFav(id, btn){
  let f = getFavs();
  f = f.includes(id) ? f.filter(x => x !== id) : [...f, id];
  lsSet("sdl_favorites", f);
  if(btn) btn.textContent = f.includes(id) ? "♥ في المفضلة" : "♡ أضف للمفضلة";
  document.dispatchEvent(new CustomEvent("sdl:fav", {detail:{id, favs:f}}));
  return f.includes(id);
}
function getList(){ return lsGet("sdl_reading_list", []); }
function toggleList(id, btn){
  let l = getList();
  l = l.includes(id) ? l.filter(x => x !== id) : [...l, id];
  lsSet("sdl_reading_list", l);
  if(btn) btn.textContent = l.includes(id) ? "✓ في قائمة «اقرأ لاحقاً»" : "＋ اقرأ لاحقاً";
  return l.includes(id);
}
function getHistory(){ return lsGet("sdl_history", []); }
function logHistory(id, page){
  let h = getHistory().filter(x => x.id !== id);
  h.unshift({id, page:page || 1, at:new Date().toISOString()});
  lsSet("sdl_history", h.slice(0, 100));
}
function getReadCounts(){ return lsGet("sdl_read_counts", {}); }
function incRead(id){ const c = getReadCounts(); c[id] = (c[id] || 0) + 1; lsSet("sdl_read_counts", c); }
function getShelves(){ return lsGet("sdl_shelves", []); }
function bookTags(b){
  const t = [b.category];
  if(/مخطوط|مدينة/.test(b.title)) t.push("غموض");
  if(/قلب|يطمئن/.test(b.title)) t.push("روحاني");
  return [...new Set(t)];
}
function bookOfDay(books){
  const d = new Date();
  const doy = Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 86400000);
  return books[doy % books.length];
}
function siteName(){ return lsGet("sdl_site_settings", {}).name || "المكتبة الرقمية الذكية"; }

// ---------- الأغلفة والبطاقات ----------
// لوحة لونية حتمية من id الكتاب (تجزئة بسيطة) — نفس الكتاب
// يأخذ نفس اللون دائماً مهما تغيّر ترتيب القائمة.
function coverClass(b){
  let h = 0; const s = String(b.id || b.title);
  for(let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return "p" + (h % 5);
}
function coverHTML(b){
  return '<div class="cover ' + coverClass(b) + '" aria-hidden="true">'
    + '<span class="cc">المكتبة الرقمية الذكية • PDF</span>'
    + '<span class="ct">' + esc(b.title) + '</span>'
    + '<span class="ca">' + esc(b.author || "مؤلف غير معروف") + '</span></div>';
}
function cardHTML(b){
  const i = BOOKS.indexOf(b);
  return '<article class="card">' + coverHTML(b)
    + '<div class="card-body"><h3><a href="book.html?id=' + b.id + '">' + esc(b.title) + '</a></h3>'
    + '<p class="muted">' + (b.author
        ? '<a href="author.html?author=' + encodeURIComponent(b.author) + '">' + esc(b.author) + '</a>'
        : "مؤلف غير معروف")
    + ' • ' + esc(b.category) + ' • ' + fmtSize(b.sizeBytes) + '</p>'
    + '<p>' + bookTags(b).map(t => '<span class="tag">' + esc(t) + '</span>').join("") + '</p>'
    + '<div class="card-actions">'
    + '<a class="btn small" href="reader.html?id=' + b.id + '">اقرأ الآن</a>'
    + '<a class="btn ghost small" href="book.html?id=' + b.id + '">التفاصيل</a>'
    + '<button class="btn ghost small" type="button" onclick="toggleFav(\'' + b.id + '\',this)">'
    + (isFav(b.id) ? "♥ في المفضلة" : "♡ مفضلة") + '</button>'
    + '</div></div></article>';
}
function renderInto(el, books, emptyMsg){
  if(!el) return;
  el.innerHTML = books.length ? books.map(cardHTML).join("")
    : '<div class="empty">' + (emptyMsg || "لا توجد كتب هنا بعد.") + '</div>';
}
function skeleton(el, n){
  if(el) el.innerHTML = Array.from({length:n || 5}, () => '<div class="skeleton"></div>').join("");
}

// ---------- تنبيه عائم (مشترك بين كل الملفات) ----------
function showToast(msg){
  let t = document.getElementById("toast");
  if(!t){ t = document.createElement("div"); t.id = "toast"; document.body.appendChild(t); }
  t.textContent = msg; t.classList.add("show");
  clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove("show"), 5000);
}

// ---------- إيقاظ الخادم النائم ----------
// Render المجاني ينام بعد ~15 دقيقة خمول؛ نستطلع /api/health
// حتى ~75 ثانية قبل الرفع والمزامنة وأسئلة أمين المكتبة،
 // حتى لا يفشل أول طلب بسبب البداية الباردة.
async function wakeBackend(timeoutMs){
  if(typeof apiUrl !== "function" || !window.SDL_API_BASE) return false;
  const end = Date.now() + (timeoutMs || 75000);
  while(Date.now() < end){
    try{ const r = await fetch(apiUrl("/api/health")); if(r.ok) return true; }catch(e){}
    await new Promise(res => setTimeout(res, 2500));
  }
  return false;
}
window.wakeBackend = wakeBackend;

// ---------- رفع كتاب ----------
// الزرار في الهيدر <label> حقيقية حول مدخل الملف (في HTML نفسه)،
// فيفتح منتقي الملفات أصلياً على الموبايل. هنا نربط حدث التغيير فقط.
async function handleUploadFile(file){
  if(!file) return;
  // الرفع إدارة كتب — يحتاج دخولاً وصلاحية manageBooks (إصلاح S-01).
  if(!(typeof getToken === "function" && getToken())){ showToast("سجّل دخولك أولاً لرفع كتاب."); location.href = "auth.html"; return; }
  if(!/\.pdf$/i.test(file.name)){ showToast("الملف لازم يكون PDF."); return; }
  if(file.size > 100 * 1024 * 1024){ showToast("الملف أكبر من 100 ميجا — الحد المسموح."); return; }
  const cat = (prompt("التصنيف (اسم المجلد على Drive)؟", "رعب") || "").trim() || "رعب";
  showToast("جارٍ إيقاظ الخادم…");
  const awake = await wakeBackend();
  if(!awake){ showToast("الخادم غير متصل حالياً — تأكد من الإنترنت وحاول مجدداً."); return; }
  showToast("جارٍ رفع «" + file.name + "» إلى Drive…");
  try{
    const fd = new FormData(); fd.append("file", file); fd.append("category", cat);
    const headers = {};
    const tok = (typeof getToken === "function") ? getToken() : "";
    if(tok) headers["Authorization"] = "Bearer " + tok;
    const r = await fetch(apiUrl("/api/books/upload"), {method:"POST", headers, body:fd});
    let d = null; try{ d = await r.json(); }catch(e){}
    if(!r.ok) throw new Error((d && d.error) || ("HTTP " + r.status));
    await loadBooks();
    showToast("اترفع بنجاح: «" + (d.title || file.name) + "» — بقى في المكتبة وعلى Drive.");
    setTimeout(() => location.reload(), 1200);
  }catch(e){ showToast("تعذّر الرفع: " + (e.message || "الخادم غير متصل حالياً.")); }
}
function wireUpload(){
  const input = document.getElementById("uploadInput");
  if(!input) return;
  input.addEventListener("change", async () => {
    const file = input.files && input.files[0];
    input.value = "";
    await handleUploadFile(file);
  });
}

// ---------- المظهر والقائمة ----------
function wireTheme(){
  const b = document.getElementById("themeToggle");
  if(!b) return;
  b.onclick = () => {
    const cur = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", cur);
    try{ localStorage.setItem("sdl_theme", cur); }catch(e){}
  };
}
function wireNav(){
  const t = document.querySelector(".nav-toggle");
  const nav = document.getElementById("mainNav");
  if(t && nav) t.addEventListener("click", () => nav.classList.toggle("open"));
}

// ============================================================
// تهيئة الصفحات المحلية (تُستدعى حسب data-page في <body>)
// ============================================================
function initIndex(){
  const ng = document.getElementById("newGrid"); skeleton(ng, 5);
  renderInto(ng, [...BOOKS].sort((a,b) => b.addedAt.localeCompare(a.addedAt)).slice(0, 5));
  renderInto(document.getElementById("picksGrid"), BOOKS.slice(0, 3));
  renderInto(document.getElementById("recoGrid"), [...BOOKS].reverse().slice(0, 3));
  renderInto(document.getElementById("latestGrid"), BOOKS.slice(0, 5));
  const bod = bookOfDay(BOOKS);
  document.getElementById("bookOfDay").innerHTML = cardHTML(bod);
  const counts = getReadCounts();
  const most = [...BOOKS].sort((a,b) => (counts[b.id] || 0) - (counts[a.id] || 0));
  renderInto(document.getElementById("mostGrid"), most.slice(0, 3));
  document.getElementById("mostNote").textContent = Object.values(counts).reduce((a,b) => a + b, 0)
    ? "حسب عدد مرات فتح الكتب على جهازك."
    : "لم تقرأ بعد — افتح أي كتاب وسيظهر هنا.";
  const hist = getHistory();
  if(hist.length){
    const last = hist[0]; const b = BOOKS.find(x => x.id === last.id);
    if(b){
      document.getElementById("continueSec").hidden = false;
      document.getElementById("continueBox").innerHTML =
        '<p>آخر كتاب فتحته: <strong>' + esc(b.title) + '</strong> — صفحة ' + (last.page || 1)
        + '. <a class="btn small" href="reader.html?id=' + b.id + '">أكمل من صفحة ' + (last.page || 1) + '</a></p>';
    }
  }
  const goal = lsGet("sdl_goal", null);
  const readThisMonth = new Set(hist.map(h => h.id)).size;
  document.getElementById("goalBox").innerHTML = goal
    ? '<p>هدفك: ' + goal + ' كتاب/شهر — قرأت ' + readThisMonth + ' كتاباً هذا الشهر.</p>'
      + '<div class="progress"><i style="width:' + Math.min(100, readThisMonth / goal * 100) + '%"></i></div>'
      + '<p><a href="history.html">تعديل الهدف من صفحة السجل</a></p>'
    : '<p>لم تحدد هدف قراءة بعد. <a href="history.html">حدد هدفك (كتب/شهر)</a></p>';
  const shelves = getShelves();
  document.getElementById("shelfBox").innerHTML = shelves.length
    ? shelves.map(s => '<p>📚 <strong>' + esc(s.name) + '</strong> — ' + s.books.length + ' كتاب</p>').join("")
    : '<p class="muted">لا رفوف بعد. أنشئ رفاً من <a href="books.html">صفحة الكتب</a>.</p>';
  const hs = document.getElementById("heroSearch");
  hs.addEventListener("input", () => {
    const q = hs.value.trim(); const box = document.getElementById("heroResults");
    if(!q){ box.innerHTML = ""; return; }
    renderInto(box, searchBooks(q).map(r => r.book).slice(0, 3));
  });
  hs.addEventListener("keydown", e => {
    if(e.key === "Enter") location.href = "search.html?q=" + encodeURIComponent(hs.value);
  });
  document.getElementById("heroSearchBtn").onclick = () => {
    location.href = "search.html?q=" + encodeURIComponent(hs.value);
  };
}

function initBooks(){
  const grid = document.getElementById("booksGrid"); skeleton(grid, 5);
  const authSel = document.getElementById("fAuthor");
  [...new Set(BOOKS.map(b => b.author).filter(Boolean))].forEach(a => {
    const o = document.createElement("option"); o.textContent = a; authSel.appendChild(o);
  });
  function draw(){
    let list = [...BOOKS];
    const c = document.getElementById("fCat").value, a = authSel.value,
          q = document.getElementById("fQ").value.trim(), s = document.getElementById("fSort").value;
    if(c) list = list.filter(b => b.category === c);
    if(a) list = list.filter(b => b.author === a);
    if(q) list = searchBooks(q, list).map(r => r.book);
    if(s === "title") list.sort((x,y) => x.title.localeCompare(y.title, "ar"));
    if(s === "size") list.sort((x,y) => y.sizeBytes - x.sizeBytes);
    if(s === "newest") list.sort((x,y) => y.addedAt.localeCompare(x.addedAt));
    renderInto(grid, list, "لا توجد كتب مطابقة للفلترة.");
  }
  ["fCat","fAuthor","fSort","fQ"].forEach(id => document.getElementById(id).addEventListener("input", draw));
  draw();
  function drawShelves(){
    const sh = getShelves();
    document.getElementById("shelfList").innerHTML = sh.length
      ? sh.map((s,i) => '<p>📚 ' + esc(s.name) + ' — ' + s.books.length + ' كتاب '
          + '<select data-shelf="' + i + '" aria-label="أضف كتاباً للرف"><option value="">+ أضف كتاباً…</option>'
          + BOOKS.map(b => '<option value="' + b.id + '">' + esc(b.title) + '</option>').join("") + '</select></p>').join("")
      : "<span class='muted'>لا رفوف بعد.</span>";
    document.querySelectorAll("[data-shelf]").forEach(sel => sel.onchange = () => {
      const i = +sel.dataset.shelf, id = sel.value; if(!id) return;
      const sh2 = getShelves();
      if(!sh2[i].books.includes(id)) sh2[i].books.push(id);
      lsSet("sdl_shelves", sh2); drawShelves();
    });
  }
  document.getElementById("shelfAddBtn").onclick = () => {
    const n = document.getElementById("shelfName").value.trim();
    if(!n){ document.getElementById("shelfMsg").textContent = "اكتب اسم الرف أولاً."; return; }
    const sh = getShelves(); sh.push({name:n, books:[]}); lsSet("sdl_shelves", sh);
    document.getElementById("shelfName").value = "";
    document.getElementById("shelfMsg").textContent = "تم إنشاء الرف.";
    drawShelves();
  };
  drawShelves();
}

function initBook(){
  const id = qs("id"); const b = BOOKS.find(x => x.id === id);
  const box = document.getElementById("bookBox");
  if(!b){
    box.innerHTML = '<div class="empty"><h2>الكتاب غير موجود</h2><p>تحقق من الرابط أو <a href="books.html">تصفح كل الكتب</a>.</p></div>';
    return;
  }
  document.title = b.title + " — المكتبة الرقمية الذكية";
  const sameCat = BOOKS.filter(x => x.category === b.category && x.id !== b.id);
  const sameAuthor = b.author ? BOOKS.filter(x => x.author === b.author && x.id !== b.id) : [];
  const ratings = lsGet("sdl_ratings", {}); const my = ratings[b.id] || {};
  box.innerHTML =
    '<div class="book-detail">' + coverHTML(b) + '<div>'
    + '<h1>' + esc(b.title) + '</h1>'
    + '<p>' + (b.author ? 'المؤلف: <a href="author.html?author=' + encodeURIComponent(b.author) + '">' + esc(b.author) + '</a>' : "المؤلف: غير معروف") + '</p>'
    + '<p class="muted">التصنيف: <a href="category.html?cat=' + encodeURIComponent(b.category) + '">' + esc(b.category) + '</a>'
    + ' • المسار: ' + esc(b.categoryPath) + ' • الصيغة: PDF • الحجم: ' + fmtSize(b.sizeBytes)
    + ' • أُضيف: ' + esc(b.addedAt) + ' • اللغة: العربية • عدد الصفحات: ' + (b.pages ? esc(String(b.pages)) : "غير متوفر") + '</p>'
    + '<div class="note">' + (b.description ? esc(b.description) : esc(b.descriptionNote || "الوصف غير متوفر في Drive — يمكن تعديله من لوحة الإدارة")) + '</div>'
    + '<p>' + bookTags(b).map(t => '<span class="tag">' + esc(t) + '</span>').join("") + '</p>'
    + '<div style="display:flex;gap:8px;flex-wrap:wrap">'
    + '<a class="btn" href="reader.html?id=' + b.id + '">📖 اقرأ الآن</a>'
    + '<a class="btn ghost" href="' + apiUrl("/api/books/" + b.id + "/file") + '" download>⬇ تنزيل PDF</a>'
    + '<button class="btn ghost" type="button" id="favBtn">' + (isFav(b.id) ? "♥ في المفضلة" : "♡ أضف للمفضلة") + '</button>'
    + '<button class="btn ghost" type="button" id="listBtn">' + (getList().includes(b.id) ? "✓ في قائمة «اقرأ لاحقاً»" : "＋ اقرأ لاحقاً") + '</button>'
    + '<button class="btn ghost" type="button" id="shareBtn">🔗 مشاركة</button></div>'
    + '<p class="muted" id="dlNote">التنزيل يعمل عندما يكون الخادم الخلفي شغالاً — إن كان متوقفاً فلن يعمل الرابط، وهذا متوقع وليس خطأ في الصفحة.</p>'
    + '<h2>⭐ تقييمك ومراجعتك</h2><p class="muted">محفوظة على جهازك فقط.</p>'
    + '<label for="rateSel">تقييمك (١–٥)</label><select id="rateSel"><option value="">—</option>'
    + [1,2,3,4,5].map(n => '<option' + (my.stars == n ? " selected" : "") + '>' + n + '</option>').join("") + '</select>'
    + '<label for="reviewTxt">مراجعتك</label><textarea id="reviewTxt" rows="3" placeholder="اكتب رأيك…">' + esc(my.text || "") + '</textarea>'
    + '<button class="btn" type="button" id="saveRate">حفظ التقييم</button> <span id="rateMsg" class="muted">' + (my.stars ? 'تقييمك الحالي: ' + my.stars + '/٥' : "") + '</span>'
    + '<h2>📚 كتب مشابهة (نفس التصنيف)</h2><div class="grid">' + (sameCat.map(cardHTML).join("") || "<p class='muted'>لا كتب أخرى.</p>") + '</div>'
    + (sameAuthor.length ? '<h2>✍️ من نفس المؤلف</h2><div class="grid">' + sameAuthor.map(cardHTML).join("") + '</div>' : "")
    + '</div></div>';
  document.getElementById("favBtn").onclick = e => toggleFav(b.id, e.target);
  document.getElementById("listBtn").onclick = e => toggleList(b.id, e.target);
  document.getElementById("shareBtn").onclick = async () => {
    const url = location.origin + location.pathname.replace(/[^/]*$/, "") + "book.html?id=" + b.id;
    const full = location.protocol.startsWith("http") ? url : "book.html?id=" + b.id;
    try{ if(navigator.share){ await navigator.share({title:b.title, url:full}); return; } throw 0; }
    catch(e){
      try{ await navigator.clipboard.writeText(full); showToast("تم نسخ رابط الكتاب."); }
      catch(_){ prompt("انسخ رابط الكتاب:", full); }
    }
  };
  document.getElementById("saveRate").onclick = () => {
    const r = lsGet("sdl_ratings", {});
    r[b.id] = {stars:parseInt(document.getElementById("rateSel").value || "0", 10) || null,
               text:document.getElementById("reviewTxt").value.trim()};
    lsSet("sdl_ratings", r);
    document.getElementById("rateMsg").textContent = "تم حفظ تقييمك على جهازك.";
  };
  const ld = {"@context":"https://schema.org","@type":"Book","name":b.title,
    "author":b.author ? {"@type":"Person","name":b.author} : undefined,
    "inLanguage":"ar","bookFormat":"https://schema.org/EBook","genre":b.category,"datePublished":b.addedAt};
  const s = document.createElement("script"); s.type = "application/ld+json";
  s.textContent = JSON.stringify(ld);
  document.getElementById("bookJsonLd").appendChild(s);
}

function initCategory(){
  const cat = qs("cat") || "رعب";
  document.getElementById("catTitle").textContent = "تصنيف: " + cat;
  const list = BOOKS.filter(b => b.category === cat);
  document.getElementById("catMeta").textContent = list.length
    ? list.length + ' كتاب • المسار: كتب/' + cat
    : "لا توجد كتب في هذا التصنيف في المكتبة.";
  renderInto(document.getElementById("catGrid"), list,
    "هذا التصنيف فارغ — التصنيف الوحيد المتاح حالياً هو «رعب» (٥ كتب).");
}

function initAuthors(){
  const counts = {};
  BOOKS.forEach(b => { const k = b.author || "__unknown__"; counts[k] = (counts[k] || 0) + 1; });
  document.getElementById("authorsGrid").innerHTML = Object.entries(counts).map(([a,n]) => {
    const known = a !== "__unknown__";
    const href = known ? 'author.html?author=' + encodeURIComponent(a) : "author.html?author=unknown";
    return '<article class="card"><div class="card-body"><h3><a href="' + href + '">' + (known ? esc(a) : "مؤلف غير معروف") + '</a></h3>'
      + '<p class="muted">' + n + ' ' + (n === 1 ? "كتاب" : "كتب") + '</p>'
      + '<a class="btn small" href="' + href + '">عرض الكتب</a></div></article>';
  }).join("");
}

function initAuthor(){
  const a = qs("author");
  const list = a === "unknown" ? BOOKS.filter(b => !b.author) : BOOKS.filter(b => b.author === a);
  document.getElementById("authorTitle").textContent = a === "unknown" ? "مؤلف غير معروف" : "كتب: " + a;
  renderInto(document.getElementById("authorGrid"), list, "لا كتب لهذا المؤلف في المكتبة.");
}

function initSearch(){
  const sel = document.getElementById("sAuthor");
  [...new Set(BOOKS.map(b => b.author).filter(Boolean))].forEach(a => {
    const o = document.createElement("option"); o.textContent = a; sel.appendChild(o);
  });
  function run(){
    const q = document.getElementById("sq").value;
    const a = sel.value, c = document.getElementById("sCat").value;
    const list = BOOKS.filter(b => (!a || b.author === a) && (!c || b.category === c));
    const res = searchBooks(q, list);
    const box = document.getElementById("sResults");
    box.innerHTML = res.length
      ? res.map(r => cardHTML(r.book).replace("</div></article>",
          '<p>درجة المطابقة: <span class="score">' + r.score + '%</span></p></div></article>')).join("")
      : '<div class="empty">لا نتائج مطابقة.</div>';
  }
  document.getElementById("sBtn").onclick = run;
  document.getElementById("sq").addEventListener("input", run);
  sel.onchange = run; document.getElementById("sCat").onchange = run;
  const pre = qs("q");
  if(pre) document.getElementById("sq").value = pre;
  run();
}

function initFavorites(){
  const g = document.getElementById("favGrid");
  function draw(){ renderInto(g, BOOKS.filter(b => isFav(b.id)), "لا كتب مفضلة بعد — أضف من أي صفحة كتاب بزر ♡."); }
  draw(); document.addEventListener("sdl:fav", draw);
}

function initReadingList(){
  renderInto(document.getElementById("rlGrid"),
    BOOKS.filter(b => getList().includes(b.id)),
    "القائمة فارغة — أضف كتباً من صفحات الكتب بزر «اقرأ لاحقاً».");
}

function initHistory(){
  const box = document.getElementById("histBox");
  const h = getHistory();
  box.innerHTML = h.length
    ? '<div class="table-wrap"><table><tr><th>الكتاب</th><th>آخر صفحة</th><th>التاريخ</th><th></th></tr>'
      + h.map(x => {
          const b = BOOKS.find(y => y.id === x.id);
          return b ? '<tr><td><a href="book.html?id=' + b.id + '">' + esc(b.title) + '</a></td><td>' + (x.page || 1)
            + '</td><td>' + new Date(x.at).toLocaleDateString("ar") + '</td>'
            + '<td><a class="btn ghost small" href="reader.html?id=' + b.id + '">أكمل</a></td></tr>' : "";
        }).join("") + '</table></div>'
    : '<div class="empty">لا سجل قراءة بعد — افتح أي كتاب من القارئ وسيُسجل هنا.</div>';
  const g = lsGet("sdl_goal", null);
  if(g) document.getElementById("goalInput").value = g;
  function prog(){
    const goal = lsGet("sdl_goal", null);
    const done = new Set(getHistory().map(x => x.id)).size;
    document.getElementById("goalProg").innerHTML = goal
      ? '<p>قرأت ' + done + ' من ' + goal + ' كتب هذا الشهر.</p>'
        + '<div class="progress"><i style="width:' + Math.min(100, done / goal * 100) + '%"></i></div>'
      : "";
  }
  prog();
  document.getElementById("goalSave").onclick = () => {
    const v = parseInt(document.getElementById("goalInput").value, 10);
    if(!v){ document.getElementById("goalMsg").textContent = "اكتب رقماً صحيحاً."; return; }
    lsSet("sdl_goal", v);
    document.getElementById("goalMsg").textContent = "تم حفظ هدفك.";
    prog();
  };
  document.getElementById("clearHist").onclick = () => {
    if(confirm("مسح سجل القراءة نهائياً؟")){ localStorage.removeItem("sdl_history"); location.reload(); }
  };
}

function initContact(){
  function draw(){
    const m = lsGet("sdl_messages", []);
    document.getElementById("cList").innerHTML = m.length
      ? m.map(x => '<p>• <strong>' + esc(x.name) + '</strong> — ' + esc(x.msg)
          + ' <span class="muted">(' + new Date(x.at).toLocaleDateString("ar") + ')</span></p>').join("")
      : "<p class='muted'>لا رسائل محفوظة بعد.</p>";
  }
  draw();
  document.getElementById("contactForm").addEventListener("submit", e => {
    e.preventDefault();
    const m = lsGet("sdl_messages", []);
    m.unshift({name:document.getElementById("cName").value.trim(),
               msg:document.getElementById("cMsg").value.trim(),
               at:new Date().toISOString()});
    lsSet("sdl_messages", m);
    document.getElementById("cOk").hidden = false;
    e.target.reset(); draw();
  });
}

// ---------- نقطة الدخول ----------
document.addEventListener("DOMContentLoaded", async () => {
  wireTheme(); wireNav(); wireUpload();
  await loadBooks();
  const page = document.body.dataset.page || "";
  const inits = {index:initIndex, books:initBooks, book:initBook, category:initCategory,
    authors:initAuthors, author:initAuthor, search:initSearch, favorites:initFavorites,
    history:initHistory, "reading-list":initReadingList, contact:initContact};
  if(inits[page]) inits[page]();
});
