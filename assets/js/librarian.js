// ============================================================
// librarian.js — أمين المكتبة الذكي
// بحث محلي ضبابي أولاً (يعمل بلا خادم إطلاقاً)؛ وإن توفر
// الخادم يُسأل Gemini عبر /api/librarian بعد wakeBackend.
// لا يخترع كتباً أبداً: كل نتيجة من الكتالوج الحقيقي فقط.
// ============================================================

async function librarianSearch(q){
  const local = searchBooks(q).map(r => ({book:r.book, score:r.score, source:"local"}));
  try{
    // الخادم المجاني ينام بعد ~15 دقيقة — نوقظه أولاً حتى لا
    // يفشل أول سؤال بسبب البداية الباردة.
    if(typeof window.wakeBackend === "function") await window.wakeBackend();
    const res = await fetch(apiUrl("/api/librarian"), {
      method:"POST", headers:{"Content-Type":"application/json"},
      body:JSON.stringify({message:q})});
    if(!res.ok) throw 0;
    const data = await res.json();
    const note = document.getElementById("offlineNote");
    if(note) note.hidden = true;
    return {
      results:(data.results || []).map(r => ({
        book:BOOKS.find(b => b.id === r.id) || null,
        score:r.score ?? null, source:"api", answer:r.answer
      })).filter(r => r.book),
      online:true, answer:data.answer || null
    };
  }catch(e){
    const note = document.getElementById("offlineNote");
    if(note) note.hidden = false;
    return {results:local, online:false, answer:null};
  }
}

function renderLibrarianResults(list, box){
  if(!list.length){
    box.innerHTML = '<div class="empty">لم أجد كتاباً مطابقاً في المكتبة. جرّب كلمة أخرى — مثلاً «رعب» أو اسم مؤلف.</div>';
    return;
  }
  box.innerHTML = list.map(r =>
    '<article class="card" style="margin:10px 0"><div class="card-body"><h3><a href="book.html?id=' + r.book.id + '">'
    + esc(r.book.title) + '</a></h3><p class="muted">' + esc(r.book.author || "مؤلف غير معروف")
    + ' • ' + esc(r.book.category) + ' • ' + fmtSize(r.book.sizeBytes) + '</p>'
    + '<p>درجة المطابقة: <span class="score">' + (r.score ?? "—") + '%</span> '
    + (r.source === "api" ? "• عبر الخادم" : "• بحث محلي") + '</p>'
    + '<a class="btn small" href="reader.html?id=' + r.book.id + '">اقرأ الآن</a></div></article>').join("");
}

document.addEventListener("DOMContentLoaded", async () => {
  if(document.body.dataset.page !== "librarian") return;
  await loadBooks();
  const form = document.getElementById("libForm"),
        input = document.getElementById("libInput"),
        box = document.getElementById("libResults");
  if(!form) return;
  async function run(q){
    if(!q.trim()) return;
    box.innerHTML = '<div class="skeleton" style="height:120px"></div>';
    const r = await librarianSearch(q);
    if(r.answer){
      const d = document.createElement("div");
      d.className = "msg bot"; d.textContent = r.answer;
      box.prepend(d);
    }
    renderLibrarianResults(r.results, box);
  }
  form.addEventListener("submit", e => { e.preventDefault(); run(input.value); });
  document.querySelectorAll("[data-chip]").forEach(c =>
    c.addEventListener("click", () => { input.value = c.dataset.chip; run(input.value); }));
});
