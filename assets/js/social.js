// ============================================================
// social.js — الجانب الاجتماعي (واجهة فقط)
// المصادقة (توكن Bearer في localStorage)، الشات، المهام،
// الإنجازات، الإشارات المرجعية. كل استدعاء يمر عبر apiGet/apiPost
// مع ترويسة Authorization؛ التوكن لا يوضع في رابط أبداً.
// ============================================================

function getToken(){ try{ return localStorage.getItem("sdl_token") || ""; }catch(e){ return ""; } }
function setToken(t){ try{ if(t) localStorage.setItem("sdl_token", t); else localStorage.removeItem("sdl_token"); }catch(e){} }
function authHeaders(extra){
  const h = {"Content-Type":"application/json", ...(extra || {})};
  const t = getToken();
  if(t) h["Authorization"] = "Bearer " + t;
  return h;
}
async function apiCall(path, opts){
  opts = opts || {};
  const r = await fetch(apiUrl(path), {...opts, headers:authHeaders(opts.headers)});
  let d = null; try{ d = await r.json(); }catch(e){}
  if(!r.ok) throw new Error((d && d.error) || ("HTTP " + r.status));
  return d;
}
async function apiGet(path){ return apiCall(path, {method:"GET"}); }
async function apiPost(path, body){ return apiCall(path, {method:"POST", body:JSON.stringify(body || {})}); }
async function apiDelete(path){ return apiCall(path, {method:"DELETE"}); }
async function currentUser(){
  if(!getToken()) return null;
  try{ const d = await apiGet("/api/auth/me"); return d.user || null; }catch(e){ return null; }
}
function requireLogin(){
  if(!getToken()){ location.href = "auth.html"; return false; }
  return true;
}

// الهيدر في كل الصفحات: اسم المسجّل + زرار خروج، أو رابط الدخول.
async function updateHeaderAuth(){
  const area = document.getElementById("authArea");
  if(!area) return;
  const user = await currentUser();
  if(!user){ area.innerHTML = '<a class="btn ghost small" href="auth.html">الدخول</a>'; return; }
  area.innerHTML = '<span class="muted">👋 ' + esc(user.name) + '</span> '
    + '<button class="btn ghost small" type="button" id="logoutBtn">خروج</button>';
  const b = document.getElementById("logoutBtn");
  if(b) b.onclick = async () => {
    try{ await apiPost("/api/auth/logout", {}); }catch(e){}
    setToken(""); location.reload();
  };
}

// ============================================================
// صفحة الدخول (auth)
// ============================================================
async function initAuth(){
  const me = await currentUser();
  if(me){
    document.getElementById("authLoggedIn").hidden = false;
    document.getElementById("authForms").hidden = true;
    document.getElementById("authName").textContent = me.name;
    document.getElementById("authStatus").textContent =
      me.status === "approved" ? "حساب موافق عليه"
      : me.status === "pending" ? "بانتظار موافقة الأدمن" : "مرفوض";
    document.getElementById("authLogoutBtn").onclick = async () => {
      try{ await apiPost("/api/auth/logout", {}); }catch(e){}
      setToken(""); location.reload();
    };
    return;
  }
  document.getElementById("loginBtn").onclick = async () => {
    const m = document.getElementById("loginMsg"); m.textContent = "جارٍ الدخول…";
    try{
      const d = await apiPost("/api/auth/login", {
        email:document.getElementById("loginEmail").value.trim(),
        password:document.getElementById("loginPass").value});
      setToken(d.token);
      m.textContent = "أهلاً " + d.user.name + "!";
      setTimeout(() => location.href = "index.html", 600);
    }catch(e){ m.textContent = e.message; }
  };
  document.getElementById("regBtn").onclick = async () => {
    const m = document.getElementById("regMsg"); m.textContent = "جارٍ إنشاء الحساب…";
    try{
      const d = await apiPost("/api/auth/register", {
        name:document.getElementById("regName").value.trim(),
        email:document.getElementById("regEmail").value.trim(),
        password:document.getElementById("regPass").value,
        inviteCode:document.getElementById("regInvite").value.trim()});
      m.textContent = d.message || "تم إنشاء الحساب.";
    }catch(e){ m.textContent = e.message; }
  };
}

// ============================================================
// الشات — واجهة واتساب بثيم ذهبي
// polling كل 5 ثوانٍ، تمرير تلقائي، إبلاغ seen بعد كل تحميل،
// ✓ مرسلة / ✓✓ زرقاء عند المشاهدة (seenBy > 0).
// ============================================================
let chatTimer = null, myId = null, lastCount = 0;
function waTime(iso){
  try{
    const d = new Date(iso);
    return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  }catch(e){ return ""; }
}
function waDateChip(iso){
  const d = new Date(iso); const today = new Date();
  if(d.toDateString() === today.toDateString()) return "اليوم";
  const y = new Date(today); y.setDate(y.getDate() - 1);
  if(d.toDateString() === y.toDateString()) return "أمس";
  return d.toLocaleDateString("ar-EG");
}
function bubbleHTML(m){
  const out = m.userId === myId;
  // لون ثابت لكل مستخدم من id (حتمي — نفس الشخص نفس اللون دائماً).
  const colors = ["#c2185b", "#7b1fa2", "#303f9f", "#00796b", "#e65100", "#5d4037", "#8a6d00"];
  let ci = 0; const uid = String(m.userId || "");
  for(let i = 0; i < uid.length; i++) ci = (ci * 31 + uid.charCodeAt(i)) % colors.length;
  let inner = "";
  if(!out) inner += '<div class="wa-name" style="color:' + colors[ci] + '">' + esc(m.userName) + '</div>';
  if(m.text) inner += '<div class="wa-text">' + esc(m.text) + '</div>';
  if(m.imageId) inner += '<a href="' + apiUrl("/api/chat/uploads/" + m.imageId) + '" target="_blank" rel="noopener">'
    + '<img class="wa-img" src="' + apiUrl("/api/chat/uploads/" + m.imageId) + '" alt="صورة من الشات" loading="lazy"></a>';
  if(m.bookId) inner += '<a class="wa-book" href="book.html?id=' + esc(m.bookId) + '">📖 غلاف: ' + esc(m.bookTitle || m.bookId) + '</a>';
  const ticks = out
    ? '<span class="wa-ticks' + ((m.seenBy > 0) ? ' seen' : '') + '">' + ((m.seenBy > 0) ? '✓✓' : '✓') + '</span>'
    : '';
  inner += '<span class="wa-time">' + waTime(m.createdAt) + ' ' + ticks + '</span>';
  return '<div class="wa-msg' + (out ? ' out' : '') + '">' + inner + '</div>';
}
async function loadChat(scroll){
  try{
    const msgs = await apiGet("/api/chat/messages");
    const el = document.getElementById("chatList");
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    let html = "", lastDay = "";
    for(const m of msgs){
      const day = (m.createdAt || "").slice(0, 10);
      if(day !== lastDay){ html += '<div class="wa-day">' + esc(waDateChip(m.createdAt)) + '</div>'; lastDay = day; }
      html += bubbleHTML(m);
    }
    el.innerHTML = msgs.length ? html : '<div class="empty">لا توجد رسائل بعد — كن أول من يرحّب!</div>';
    if(scroll || nearBottom || msgs.length !== lastCount) el.scrollTop = el.scrollHeight;
    lastCount = msgs.length;
    document.getElementById("waStatus").textContent = "غرفة جماعية • " + msgs.length + " رسالة • بلا أرقام";
    // إيصال القراءة: نبلغ الخادم أننا عرضنا حتى آخر رسالة.
    if(msgs.length && myId){
      const last = msgs[msgs.length - 1];
      apiPost("/api/chat/seen", {lastId:last.id}).catch(() => {});
    }
  }catch(e){ document.getElementById("chatNote").textContent = e.message; }
}
async function initChat(){
  if(!getToken()){
    document.getElementById("chatNeedLogin").hidden = false;
    document.getElementById("chatBox").hidden = true;
    return;
  }
  const me = await currentUser();
  myId = me && me.id;
  await loadBooks();
  const sel = document.getElementById("chatBook");
  BOOKS.forEach(b => {
    const o = document.createElement("option"); o.value = b.id; o.textContent = "📖 " + b.title;
    sel.appendChild(o);
  });
  await loadChat(true);
  chatTimer = setInterval(() => loadChat(false), 5000);
  const send = async () => {
    const t = document.getElementById("chatText").value;
    if(!t.trim()) return;
    if(/[0-9٠-٩]/.test(t)){
      document.getElementById("chatNote").textContent = "⚠ الرسائل لا تقبل الأرقام — احذف الأرقام أولاً.";
      return;
    }
    try{
      await apiPost("/api/chat/messages", {text:t, bookId:sel.value || undefined});
      document.getElementById("chatText").value = ""; sel.value = "";
      document.getElementById("chatNote").textContent = "";
      await loadChat(true);
    }catch(e){ document.getElementById("chatNote").textContent = e.message; }
  };
  document.getElementById("chatSend").onclick = send;
  document.getElementById("chatText").addEventListener("keydown", e => { if(e.key === "Enter") send(); });
  document.getElementById("waRulesBtn").onclick = () => {
    const r = document.getElementById("waRules");
    r.style.display = r.style.display === "none" ? "block" : "none";
  };
  // زر 📎 يفتح قايمة المرفقات (غلاف كتاب / رفع صورة).
  document.getElementById("chatAttachBtn").onclick = () => {
    const t = document.getElementById("waTools");
    t.style.display = t.style.display === "none" ? "flex" : "none";
  };
  document.getElementById("chatBook").onchange = () => {
    if(document.getElementById("chatBook").value) document.getElementById("chatText").focus();
  };
  document.getElementById("chatUploadBtn").onclick = async () => {
    const f = document.getElementById("chatFile").files[0];
    const m = document.getElementById("chatUploadMsg");
    if(!f){ m.textContent = "اختر صورة أولاً."; return; }
    if(f.size > 5 * 1024 * 1024){ m.textContent = "الصورة أكبر من 5 ميجا."; return; }
    const fd = new FormData(); fd.append("file", f);
    try{
      const r = await fetch(apiUrl("/api/chat/upload"), {
        method:"POST", headers:{Authorization:"Bearer " + getToken()}, body:fd});
      const d = await r.json(); if(!r.ok) throw new Error(d.error || ("HTTP " + r.status));
      m.textContent = "تم الرفع — الصورة بانتظار موافقة الأدمن قبل ظهورها.";
      document.getElementById("chatFile").value = "";
    }catch(e){ m.textContent = e.message; }
  };
}

// ============================================================
// المهام اليومية
// ============================================================
async function loadTasks(){
  try{
    const d = await apiGet("/api/tasks/daily");
    document.getElementById("taskStreak").textContent = d.streak;
    document.getElementById("taskPoints").textContent = d.points;
    document.getElementById("tasksList").innerHTML = d.tasks.map(t =>
      '<article class="card"><div class="card-body"><h3>' + (t.completed ? "✅ " : "") + esc(t.title)
      + ' <span class="muted">(' + t.points + ' نقطة)</span></h3><p class="muted">' + esc(t.description) + '</p>'
      + (t.completed ? '<p class="muted">أُكملت اليوم ✓</p>'
          : '<button class="btn small" type="button" data-task="' + t.id + '">إكمال المهمة</button>')
      + '</div></article>').join("");
    document.querySelectorAll("[data-task]").forEach(b => b.onclick = async () => {
      const id = b.dataset.task; const body = {};
      if(id === "chapter" || id === "rate"){
        const books = await loadBooks();
        body.bookId = books[0] ? books[0].id : "";
        if(id === "rate") body.rating = 5;
      }
      try{
        const r = await apiPost("/api/tasks/" + id + "/complete", body);
        showToast("أُكملت المهمة! +" + r.task.points + " نقطة"
          + (r.newlyEarned && r.newlyEarned.length ? " — إنجاز جديد: " + r.newlyEarned.map(a => a.title).join("، ") : ""));
        await loadTasks();
      }catch(e){ showToast(e.message); }
    });
  }catch(e){ showToast(e.message); }
}
async function initTasks(){
  if(!getToken()){
    document.getElementById("tasksNeedLogin").hidden = false;
    return;
  }
  document.getElementById("tasksBox").hidden = false;
  await loadTasks();
}

// ============================================================
// الإنجازات (50: قارئ مسيطر 25 + قارئ هادئ 25) — القائمة عامة،
// وحالة المستخدم تُعرض لو كان مسجّلاً.
// ============================================================
function achCard(a){
  const pct = Math.round((a.progress || 0) * 100);
  return '<article class="card' + (a.earned ? ' ach-earned' : '') + '" style="' + (a.earned ? '' : 'opacity:.75') + '">'
    + '<div class="card-body"><h3>' + (a.earned ? '🏆 ' : '🔒 ') + esc(a.title) + '</h3>'
    + '<p class="muted">' + esc(a.description) + '</p>'
    + '<p class="muted">الشرط: ' + esc(a.condition.type) + ' — ' + a.condition.threshold + '</p>'
    + '<div class="progress"><i style="width:' + pct + '%"></i></div><p class="muted">' + pct + '٪</p></div></article>';
}
async function initAchievements(){
  try{
    const d = await apiGet("/api/achievements");
    const m = d.achievements.filter(a => a.track === "قارئ مسيطر");
    const h = d.achievements.filter(a => a.track === "قارئ هادئ");
    document.getElementById("achMaster").innerHTML = m.map(achCard).join("");
    document.getElementById("achCalm").innerHTML = h.map(achCard).join("");
    document.getElementById("achCount").textContent = d.earned.length;
    document.getElementById("achM").textContent = m.filter(a => a.earned).length;
    document.getElementById("achH").textContent = h.filter(a => a.earned).length;
  }catch(e){ showToast(e.message); }
}

// ============================================================
// الإشارات المرجعية (3D / ورق)
// ============================================================
async function loadBM(){
  try{
    const list = await apiGet("/api/bookmarks");
    const el = document.getElementById("bmList");
    if(!list.length){
      el.innerHTML = '<div class="empty">لا توجد إشارات بعد — افتح كتاباً في القارئ واضغط «احفظ إشارة مرجعية».</div>';
      return;
    }
    const byBook = {};
    list.forEach(b => { (byBook[b.bookId] = byBook[b.bookId] || []).push(b); });
    el.innerHTML = Object.entries(byBook).map(([bid, items]) =>
      '<article class="card"><div class="card-body"><h3>📖 ' + esc(items[0].bookTitle || bid) + '</h3>'
      + items.map(b => '<p>' + (b.style === "3d" ? '🧊 <span class="tag">3D</span>' : '📄 <span class="tag">ورق</span>')
          + ' صفحة ' + b.page + (b.note ? ' — ' + esc(b.note) : '')
          + ' <a class="btn ghost small" href="reader.html?id=' + esc(b.bookId) + '&page=' + b.page + '">متابعة القراءة</a>'
          + ' <button class="btn ghost small" type="button" data-del="' + b.id + '">حذف</button></p>').join("")
      + '</div></article>').join("");
    document.querySelectorAll("[data-del]").forEach(btn => btn.onclick = async () => {
      try{ await apiDelete("/api/bookmarks/" + btn.dataset.del); await loadBM(); }
      catch(e){ showToast(e.message); }
    });
  }catch(e){ showToast(e.message); }
}
async function initBookmarks(){
  if(!getToken()){
    document.getElementById("bmNeedLogin").hidden = false;
    return;
  }
  await loadBM();
}

// ---------- نقطة الدخول ----------
document.addEventListener("DOMContentLoaded", () => {
  updateHeaderAuth();
  const page = document.body.dataset.page || "";
  const inits = {auth:initAuth, chat:initChat, tasks:initTasks,
    achievements:initAchievements, bookmarks:initBookmarks};
  if(inits[page]) inits[page]();
});
