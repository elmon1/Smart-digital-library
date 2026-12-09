// ============================================================
// admin.js — لوحة الإدارة (واجهة فقط)
// الدخول: حساب أدمن مسجّل، أو توكن الأدمن المشترك ADMIN_TOKEN
// يُكتب مرة هنا ويُحفظ في sessionStorage فقط (لا يُكتب في أي ملف).
// الأقسام: نظرة عامة، مزامنة، تعديل بيانات الكتب (محلياً +
// تصدير JSON)، دعوات، موافقات، رقابة شات، إعدادات الموقع.
// ============================================================

function adminHeaders(){
  const h = authHeaders();
  const t = sessionStorage.getItem("sdl_admin_token");
  if(t) h["x-admin-token"] = t;
  return h;
}
async function adminCall(path, opts){
  opts = opts || {};
  const r = await fetch(apiUrl(path), {...opts, headers:adminHeaders()});
  let d = null; try{ d = await r.json(); }catch(e){}
  if(!r.ok) throw new Error((d && d.error) || ("HTTP " + r.status));
  return d;
}

async function loadSocialAdmin(){
  // حالة النسخة الاحتياطية (Drive) — الحسابات والأكواد لا تُمسح أبداً.
  try{
    const bs = await adminCall("/api/admin/backup/status", {method:"GET"});
    document.getElementById("backupStatus").textContent = bs.configured
      ? (bs.lastBackupAt
          ? ("✅ آخر نسخة احتياطية: " + new Date(bs.lastBackupAt).toLocaleString("ar-EG") + " — الحسابات والأكواد محفوظة ولن تضيع.")
          : "⏳ النسخة الاحتياطية جاهزة — ستُحفظ تلقائياً عند أول تغيير.")
      : "⚠️ النسخة الاحتياطية غير مفعّلة (Drive غير موصّل).";
  }catch(e){
    document.getElementById("backupStatus").textContent = "تعذّر فحص النسخة الاحتياطية.";
  }
  // الدعوات
  try{
    const inv = await adminCall("/api/admin/invites", {method:"GET"});
    document.getElementById("invList").innerHTML = inv.length
      ? inv.map(i => '<p><code>' + esc(i.code) + '</code> — ' + (i.role === "assistant-admin" ? '🛡️ أدمن مساعد' : 'قارئ')
          + ' — ' + (i.usedBy ? ('مُستخدم بواسطة ' + esc(i.usedBy) + ' ✓') : 'متاح ✓')
          + ' <button class="btn ghost small" type="button" data-inv-del="' + esc(i.code) + '">حذف</button></p>').join("")
      : '<p class="muted">لا توجد أكواد دعوة بعد.</p>';
    document.querySelectorAll("[data-inv-del]").forEach(b => b.onclick = async () => {
      try{ await adminCall("/api/admin/invites/" + b.dataset.invDel, {method:"DELETE"}); await loadSocialAdmin(); }
      catch(e){ showToast(e.message); }
    });
  }catch(e){
    document.getElementById("invList").innerHTML = '<p class="muted">' + esc(e.message) + '</p>';
  }
  // المستخدمون (موافقة/رفض فقط — الصلاحيات في قسم «صلاحيات المساعدين» أدناه).
  try{
    const users = await adminCall("/api/admin/users", {method:"GET"});
    document.getElementById("usersList").innerHTML = users.length
      ? users.map(u => {
          let row = '<p><strong>' + esc(u.name) + '</strong> (' + esc(u.email) + ') — '
            + (u.role === "admin" ? "👑 أدمن" : u.role === "assistant-admin" ? "🛡️ أدمن مساعد" : "قارئ")
            + ' / ' + esc(u.status);
          if(u.status === "pending")
            row += ' <button class="btn small" type="button" data-approve="' + u.id + '">موافقة</button>'
              + ' <button class="btn ghost small" type="button" data-reject="' + u.id + '">رفض</button>';
          return row + '</p>';
        }).join("")
      : '<p class="muted">لا يوجد مستخدمون بعد.</p>';
    document.querySelectorAll("[data-approve]").forEach(b => b.onclick = async () => {
      try{ await adminCall("/api/admin/users/" + b.dataset.approve + "/approve", {method:"POST", body:"{}"}); await loadSocialAdmin(); await loadAssistantsPerms(); }
      catch(e){ showToast(e.message); }
    });
    document.querySelectorAll("[data-reject]").forEach(b => b.onclick = async () => {
      try{ await adminCall("/api/admin/users/" + b.dataset.reject + "/reject", {method:"POST", body:"{}"}); await loadSocialAdmin(); await loadAssistantsPerms(); }
      catch(e){ showToast(e.message); }
    });
  }catch(e){
    document.getElementById("usersList").innerHTML = '<p class="muted">' + esc(e.message) + '</p>';
  }
  // رقابة الشات: آخر الرسائل (حذف) + الصور بانتظار الموافقة.
  try{
    const msgs = await adminCall("/api/chat/messages", {method:"GET"});
    document.getElementById("modMessages").innerHTML = msgs.length
      ? msgs.slice(-20).reverse().map(m =>
          '<p><strong>' + esc(m.userName) + '</strong>: ' + esc(m.text)
          + ' <span class="muted">(' + esc(m.status) + ')</span>'
          + ' <button class="btn ghost small" type="button" data-msg-del="' + m.id + '">حذف</button></p>').join("")
      : '<p class="muted">لا توجد رسائل بعد.</p>';
    document.querySelectorAll("[data-msg-del]").forEach(b => b.onclick = async () => {
      try{ await adminCall("/api/admin/chat/messages/" + b.dataset.msgDel + "/delete", {method:"POST", body:"{}"}); await loadSocialAdmin(); }
      catch(e){ showToast(e.message); }
    });
  }catch(e){
    document.getElementById("modMessages").innerHTML = '<p class="muted">' + esc(e.message) + '</p>';
  }
  try{
    const ups = await adminCall("/api/admin/chat/uploads", {method:"GET"});
    const pend = ups.filter(u => u.status === "pending");
    document.getElementById("modUploads").innerHTML = pend.length
      ? pend.map(u =>
          '<p><a href="' + apiUrl("/api/chat/uploads/" + u.id) + '" target="_blank" rel="noopener">معاينة الصورة</a> — '
          + esc(u.userName) + ' (' + esc(u.filename) + ')'
          + ' <button class="btn small" type="button" data-up-ok="' + u.id + '">موافقة</button>'
          + ' <button class="btn ghost small" type="button" data-up-del="' + u.id + '">حذف</button></p>').join("")
      : '<p class="muted">لا توجد صور بانتظار الموافقة.</p>';
    document.querySelectorAll("[data-up-ok]").forEach(b => b.onclick = async () => {
      try{ await adminCall("/api/admin/chat/uploads/" + b.dataset.upOk + "/approve", {method:"POST", body:"{}"}); await loadSocialAdmin(); }
      catch(e){ showToast(e.message); }
    });
    document.querySelectorAll("[data-up-del]").forEach(b => b.onclick = async () => {
      try{ await adminCall("/api/admin/chat/uploads/" + b.dataset.upDel + "/delete", {method:"POST", body:"{}"}); await loadSocialAdmin(); }
      catch(e){ showToast(e.message); }
    });
  }catch(e){
    document.getElementById("modUploads").innerHTML = '<p class="muted">' + esc(e.message) + '</p>';
  }
}

const PERM_LABELS = {invites:"إنشاء الدعوات", approveUsers:"الموافقة على الحسابات",
  moderateChat:"رقابة الشات", manageBooks:"إدارة الكتب والمزامنة"};

/**
 * قسم «صلاحيات المساعدين» (أدمن رئيسي فقط):
 * GET /api/admin/permissions يعيد مفاتيح الصلاحيات الأربع القانونية؛
 * GET /api/admin/users يعيد المساعدين وصلاحياتهم الحالية؛
 * التبديل POST /api/admin/users/:id/permissions.
 * إن رفض الخادم (403 — لست الأدمن الرئيسي) يُخفى القسم كاملاً.
 */
async function loadAssistantsPerms(){
  const box = document.getElementById("assistantsPerms");
  const section = box ? box.closest("section") : null;
  try{
    const perms = await adminCall("/api/admin/permissions", {method:"GET"});
    const keys = (perms && perms.permissions) || [];
    const users = await adminCall("/api/admin/users", {method:"GET"});
    const assistants = users.filter(u => u.role === "assistant-admin");
    if(!assistants.length){
      box.innerHTML = '<p class="muted">لا يوجد أدمن مساعد بعد — أنشئ كود دعوة «أدمن مساعد» من قسم الدعوات.</p>';
      return;
    }
    box.innerHTML = assistants.map(u =>
      '<p><strong>' + esc(u.name) + '</strong> (' + esc(u.email) + ') — ' + esc(u.status) + '<br>'
      + keys.map(p =>
          '<label class="inline" style="margin-inline-end:10px"><input type="checkbox" data-perm="' + esc(p) + '" data-user="' + u.id + '"'
          + ((u.permissions && u.permissions[p]) ? " checked" : "") + '> ' + esc(PERM_LABELS[p] || p) + '</label>').join("")
      + '</p>').join("");
    box.querySelectorAll("[data-perm]").forEach(cb => cb.onchange = async () => {
      try{
        const patch = {}; patch[cb.dataset.perm] = cb.checked;
        await adminCall("/api/admin/users/" + cb.dataset.user + "/permissions",
          {method:"POST", body:JSON.stringify({permissions:patch})});
        showToast("تم تحديث الصلاحية.");
      }catch(e){ showToast(e.message); cb.checked = !cb.checked; }
    });
  }catch(e){
    // 403 = لست الأدمن الرئيسي: القسم ليس لك — أخفه بدل عرض خطأ.
    if(section) section.hidden = true;
    else if(box) box.innerHTML = '<p class="muted">' + esc(e.message) + '</p>';
  }
}

/**
 * قسم «أوفررايدز الخادم»: GET /api/admin/overrides للعرض،
 * وPOST /api/admin/overrides مع patch:null للمسح.
 */
async function loadServerOverrides(){
  const box = document.getElementById("srvOverrides");
  if(!box) return;
  try{
    const ov = await adminCall("/api/admin/overrides", {method:"GET"});
    const ids = Object.keys(ov || {});
    box.innerHTML = ids.length
      ? ids.map(id => {
          const b = (typeof BOOKS !== "undefined" ? BOOKS.find(x => x.id === id) : null);
          const patch = ov[id] || {};
          return '<p><strong>' + esc(b ? b.title : id) + '</strong> <span class="muted">(' + esc(id) + ')</span><br>'
            + '<code>' + esc(JSON.stringify(patch)) + '</code> '
            + '<button class="btn ghost small" type="button" data-ov-del="' + esc(id) + '">مسح الأوفررايد</button></p>';
        }).join("")
      : '<p class="muted">لا توجد أوفررايدز على الخادم بعد.</p>';
    box.querySelectorAll("[data-ov-del]").forEach(btn => btn.onclick = async () => {
      try{
        await adminCall("/api/admin/overrides", {method:"POST",
          body:JSON.stringify({id:btn.dataset.ovDel, patch:null})});
        document.getElementById("srvOvMsg").textContent = "تم مسح الأوفررايد.";
        await loadServerOverrides(); await loadBooks();
      }catch(e){ document.getElementById("srvOvMsg").textContent = e.message; }
    });
  }catch(e){
    box.innerHTML = '<p class="muted">' + esc(e.message) + '</p>';
  }
}

/** حالة آخر مزامنة: GET /api/sync/status (عام، بلا مصادقة). */
async function loadSyncStatus(){
  const s = document.getElementById("syncStatus");
  if(!s) return;
  try{
    const r = await fetch(apiUrl("/api/sync/status"));
    const d = await r.json();
    if(!d.synced){
      s.textContent = "حالة المزامنة: لم تجرِ مزامنة بعد.";
      return;
    }
    s.textContent = "✅ آخر مزامنة: " + new Date(d.timestamp).toLocaleString("ar-EG")
      + " — أُضيف " + (d.added ?? 0) + "، حُدّث " + (d.updated ?? 0)
      + "، حُذف بأمان " + (d.removed ?? 0) + "، الإجمالي " + (d.total ?? 0) + " ملفاً."
      + ((d.errors && d.errors.length) ? " ⚠️ أخطاء: " + d.errors.join("; ") : "");
  }catch(e){
    s.textContent = "تعذّر فحص حالة المزامنة (الخادم غير متصل حالياً).";
  }
}

document.addEventListener("DOMContentLoaded", async () => {
  if(document.body.dataset.page !== "admin") return;
  await loadBooks();
  renderInto(document.getElementById("adminRecent"), BOOKS.slice(0, 5));
  const counts = getReadCounts();
  document.getElementById("stReads").textContent = Object.values(counts).reduce((a,b) => a + b, 0);

  // تعديل بيانات الكتب (محلياً) + تصدير JSON للخادم.
  const sel = document.getElementById("edBook");
  BOOKS.forEach(b => {
    const o = document.createElement("option"); o.value = b.id; o.textContent = b.title;
    sel.appendChild(o);
  });
  function fill(){
    const b = BOOKS.find(x => x.id === sel.value);
    document.getElementById("edTitle").value = b.title;
    document.getElementById("edAuthor").value = b.author || "";
    document.getElementById("edDesc").value = b.description || "";
  }
  sel.onchange = fill; fill();
  document.getElementById("edSave").onclick = () => {
    const o = getOverrides();
    o[sel.value] = {
      title:document.getElementById("edTitle").value.trim(),
      author:document.getElementById("edAuthor").value.trim() || null,
      description:document.getElementById("edDesc").value.trim() || null};
    lsSet("sdl_overrides", o);
    document.getElementById("edMsg").textContent = "تم الحفظ محلياً — أعد تحميل الصفحة لرؤية التعديل.";
  };
  document.getElementById("edExport").onclick = () => {
    const blob = new Blob([JSON.stringify(getOverrides(), null, 2)], {type:"application/json"});
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = "overrides.json"; a.click();
  };
  // حفظ التعديل على الخادم (أوفررايد رسمي يظهر لكل المستخدمين).
  document.getElementById("edSaveServer").onclick = async () => {
    const msg = document.getElementById("edMsg");
    const patch = {
      title:document.getElementById("edTitle").value.trim(),
      author:document.getElementById("edAuthor").value.trim() || null,
      description:document.getElementById("edDesc").value.trim() || null};
    try{
      await adminCall("/api/admin/overrides", {method:"POST",
        body:JSON.stringify({id:sel.value, patch})});
      msg.textContent = "تم الحفظ على الخادم — يظهر لكل المستخدمين.";
      await loadServerOverrides(); await loadBooks();
    }catch(e){ msg.textContent = "تعذّر الحفظ على الخادم: " + e.message; }
  };

  // المزامنة مع Drive (بعد إيقاظ الخادم النائم).
  document.getElementById("syncBtn").onclick = async () => {
    const m = document.getElementById("syncMsg"), s = document.getElementById("syncStatus");
    m.textContent = "جارٍ إيقاظ الخادم…";
    const awake = window.wakeBackend ? await window.wakeBackend() : true;
    if(!awake){
      m.textContent = "";
      s.textContent = "تعذّرت المزامنة: الخادم الخلفي غير متصل حالياً. تأكد من الإنترنت وحاول مجدداً.";
      return;
    }
    m.textContent = "جارٍ المزامنة…";
    try{
      const h = adminHeaders();
      const r = await fetch(apiUrl("/api/sync"), {method:"POST", headers:h});
      if(!r.ok){ const d = await r.json().catch(() => ({})); throw new Error(d.error || ("HTTP " + r.status)); }
      const d = await r.json();
      m.textContent = "";
      s.textContent = "تمت المزامنة بنجاح: " + JSON.stringify(d);
      await loadSyncStatus();
    }catch(e){
      m.textContent = "";
      s.textContent = "تعذّرت المزامنة: " + (e.message || "الخادم غير متصل حالياً.") + " حاول مجدداً.";
      await loadSyncStatus();
    }
  };
  // حالة آخر مزامنة عند فتح اللوحة (بلا انتظار ضغطة «مزامنة الآن»).
  loadSyncStatus();

  // النسخة الاحتياطية يدوياً.
  const backupBtn = document.getElementById("backupBtn");
  if(backupBtn) backupBtn.onclick = async () => {
    const s = document.getElementById("backupStatus");
    try{
      await adminCall("/api/admin/backup", {method:"POST", body:"{}"});
      s.textContent = "تم إنشاء نسخة احتياطية الآن.";
      await loadSocialAdmin();
    }catch(e){ showToast(e.message); }
  };

  // إعدادات الموقع (محلية).
  const ss = lsGet("sdl_site_settings", {});
  if(ss.name) document.getElementById("siteName").value = ss.name;
  if(ss.theme) document.getElementById("defaultTheme").value = ss.theme;
  document.getElementById("siteSave").onclick = () => {
    lsSet("sdl_site_settings", {
      name:document.getElementById("siteName").value.trim(),
      theme:document.getElementById("defaultTheme").value});
    localStorage.setItem("sdl_theme", document.getElementById("defaultTheme").value);
    document.getElementById("siteMsg").textContent = "تم حفظ الإعدادات.";
  };

  // توكن الأدمن المشترك (اختياري — يُحفظ في sessionStorage فقط).
  const box = document.createElement("div");
  box.className = "note";
  box.innerHTML = 'توكن الأدمن المشترك (اختياري — إن لم تكن مسجلاً بحساب أدمن): '
    + '<input id="adminTokenInput" type="password" placeholder="ADMIN_TOKEN" style="max-width:220px;display:inline-block"> '
    + '<button class="btn ghost small" type="button" id="adminTokenSave">حفظ للجلسة</button> '
    + '<span id="adminTokenMsg" class="muted"></span>';
  const first = document.querySelector("main section");
  if(first) first.before(box);
  const saved = sessionStorage.getItem("sdl_admin_token") || "";
  if(saved) document.getElementById("adminTokenInput").value = saved;
  document.getElementById("adminTokenSave").onclick = () => {
    sessionStorage.setItem("sdl_admin_token", document.getElementById("adminTokenInput").value.trim());
    document.getElementById("adminTokenMsg").textContent = "تم الحفظ للجلسة.";
    loadSocialAdmin();
  };

  document.getElementById("invCreate").onclick = async () => {
    try{
      const role = document.getElementById("invRole").value;
      const d = await adminCall("/api/admin/invites", {method:"POST", body:JSON.stringify({role})});
      document.getElementById("invMsg").textContent =
        "الكود الجديد (" + (role === "assistant-admin" ? "أدمن مساعد" : "قارئ") + "): " + d.code;
      await loadSocialAdmin();
    }catch(e){ document.getElementById("invMsg").textContent = e.message; }
  };
  loadSocialAdmin();
  loadAssistantsPerms();
  loadServerOverrides();
});
