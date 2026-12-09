// ============================================================
// reader.js — قارئ PDF.js
// رسم بـ devicePixelRatio (حتى 3)، fit-to-width، تقليب بالأسهم
// الجانبية + سحب + كيبورد (RTL: الأيسر = التالي)، زوم +/−،
// وضع ليلي، حفظ الموضع، بوك مارك 3D/ورق، بحث داخل الملف،
// فهرس إن وُجد، وإبلاغ تقدّم القراءة للخادم (debounce).
// ============================================================

let pdfDoc = null, curPage = 1, scale = 1.2, totalPages = 0, bookId = null, night = true;
// شاشات الهواتف فيها 2–3 بكسل فيزيائي لكل بكسل CSS؛ نرسم
// الصورة النقطية بهذه الكثافة حتى لا تتداخل حروف العربية.
const DPR = Math.min(window.devicePixelRatio || 1, 3);

// مقياس يجعل الصفحة بعرض حاويتها بالظبط — كقارئ PDF حقيقي:
// صفحة بعرض الشاشة، تمرير عمودي، بلا أشرطة سوداء على الجانبين.
// في ملء الشاشة الحاوية هي الشاشة نفسها.
async function fitWidthScale(){
  if(!pdfDoc) return scale;
  const page = await pdfDoc.getPage(curPage);
  const w = page.getViewport({scale:1}).width;
  const wrap = document.getElementById("pdfWrap");
  const avail = wrap.clientWidth - (document.fullscreenElement ? 0 : 48);
  return Math.max(0.3, avail / w);
}
function lastKey(id){ return "sdl_last_page_" + id; }

async function initReader(){
  await loadBooks();
  bookId = qs("id");
  const book = BOOKS.find(b => b.id === bookId);
  const titleEl = document.getElementById("readerTitle");
  if(!book){
    document.getElementById("readerEmpty").hidden = false;
    document.getElementById("readerEmpty").innerHTML =
      "<h2>كتاب غير موجود</h2><p>الرابط لا يشير إلى كتاب من الكتب الخمسة في المكتبة. <a href='books.html'>تصفح كل الكتب</a></p>";
    return;
  }
  titleEl.textContent = book.title + " — " + (book.author || "مؤلف غير معروف");
  document.getElementById("bookLink").href = "book.html?id=" + book.id;
  const saved = parseInt(localStorage.getItem(lastKey(bookId)) || "1", 10);
  const jumpPage = parseInt(qs("page") || "0", 10);
  curPage = jumpPage > 0 ? jumpPage : (isNaN(saved) ? 1 : saved);
  lastReportedPage = curPage - 1;
  document.getElementById("jumpInput").value = curPage;
  try{
    if(typeof pdfjsLib === "undefined") throw new Error("PDF.js لم يُحمّل");
    pdfjsLib.GlobalWorkerOptions.workerSrc =
      "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
    const url = apiUrl("/api/books/" + bookId + "/file");
    const task = pdfjsLib.getDocument(url);
    pdfDoc = await task.promise;
    totalPages = pdfDoc.numPages;
    document.getElementById("totalPages").textContent = totalPages;
    document.getElementById("readerEmpty").hidden = true;
    document.getElementById("readerControls").hidden = false;
    // الفهرس إن وُجد في الملف.
    try{
      const outline = await pdfDoc.getOutline();
      if(outline && outline.length){
        const toc = document.getElementById("tocList");
        document.getElementById("tocBox").hidden = false;
        toc.innerHTML = "";
        const walk = (items, depth) => {
          items.forEach(it => {
            const li = document.createElement("li");
            li.style.paddingInlineStart = (depth * 14) + "px";
            const btn = document.createElement("button");
            btn.type = "button"; btn.textContent = it.title;
            btn.onclick = async () => {
              try{
                const d = await pdfDoc.getDestination(it.dest);
                const idx = await pdfDoc.getPageIndex(d[0]);
                renderPage(idx + 1);
              }catch(e){}
            };
            li.appendChild(btn); toc.appendChild(li);
            if(it.items && it.items.length) walk(it.items, depth + 1);
          });
        };
        walk(outline, 0);
      }
    }catch(e){}
    incRead(bookId); logHistory(bookId, curPage);
    scale = await fitWidthScale();
    renderPage(Math.min(curPage, totalPages));
  }catch(e){
    document.getElementById("readerEmpty").hidden = false;
    document.getElementById("readerEmpty").innerHTML =
      '<h2>الملف غير متاح حالياً</h2><p>القارئ جاهز، لكن ملف PDF يُبثّ من الخادم الخلفي عبر <code>/api/books/'
      + esc(bookId) + '/file</code>، والخادم غير شغال حالياً أو الملف غير متاح بعد. شغّل الخادم ثم أعد تحميل الصفحة — لن نعرض قارئاً وهمياً.</p>'
      + '<p class="muted">الكتاب: ' + esc(book.title) + ' • الحجم: ' + fmtSize(book.sizeBytes) + ' • الصيغة: PDF</p>'
      + '<p><a class="btn" href="book.html?id=' + esc(bookId) + '">عودة لصفحة الكتاب</a></p>';
    document.getElementById("readerControls").hidden = true;
  }
}

async function renderPage(n){
  if(!pdfDoc) return;
  n = Math.max(1, Math.min(totalPages, n));
  curPage = n;
  // `scale` هو الحجم بـ CSS px؛ الصورة النقطية scale*DPR،
  // والـ canvas يُعاد لحجم CSS حتى تبقى الحروف حادة.
  const page = await pdfDoc.getPage(n);
  const vp = page.getViewport({scale:scale * DPR});
  const c = document.getElementById("pdfCanvas");
  c.width = vp.width; c.height = vp.height;
  c.style.width = (vp.width / DPR) + "px";
  c.style.height = (vp.height / DPR) + "px";
  await page.render({canvasContext:c.getContext("2d"), viewport:vp}).promise;
  document.getElementById("pageLabel").textContent = 'صفحة ' + n + ' من ' + totalPages;
  const fsLabel = document.getElementById("fsPageLabel");
  if(fsLabel) fsLabel.textContent = 'صفحة ' + n + ' من ' + totalPages;
  document.getElementById("jumpInput").value = n;
  localStorage.setItem(lastKey(bookId), String(n));
  logHistory(bookId, n);
  document.getElementById("continueNote").textContent = 'تم حفظ موضعك: صفحة ' + n + ' — ستعود إليها من الرئيسية.';
  reportRead();
}

function setMode(nightMode){
  night = nightMode;
  document.getElementById("pdfWrap").classList.toggle("night", night);
  document.getElementById("modeLabel").textContent = night ? "وضع ليلي" : "وضع نهاري";
}

// إبلاغ تقدّم القراءة للخادم (debounce ثانيتين) — يحدّث
// العدّادات والإنجازات والمهام، ويعرض إنجازاً جديداً إن وُجد.
let lastReportedPage = 0, readTimer = null;
function reportRead(){
  if(!bookId || !window.SDL_API_BASE || !getToken()) return;
  const n = curPage;
  if(n <= lastReportedPage) return;
  clearTimeout(readTimer);
  readTimer = setTimeout(() => {
    const delta = n - lastReportedPage;
    lastReportedPage = n;
    fetch(apiUrl("/api/me/read"), {
      method:"POST", headers:authHeaders(),
      body:JSON.stringify({bookId, page:n, pagesRead:delta})
    }).then(r => r.json()).then(d => {
      if(d.newlyEarned && d.newlyEarned.length)
        showToast("🏆 إنجاز جديد: " + d.newlyEarned.map(a => a.title).join("، "));
    }).catch(() => {});
  }, 2000);
}

async function saveBookmark(){
  if(!bookId) return;
  if(!getToken()){
    showToast("سجّل دخولك أولاً لحفظ إشارة مرجعية.");
    location.href = "auth.html";
    return;
  }
  const style = (document.getElementById("bmStyle") || {}).value || "3d";
  try{
    const d = await apiPost("/api/bookmarks", {bookId, page:curPage, style});
    showToast("تم حفظ الإشارة المرجعية (صفحة " + curPage + "، " + (style === "3d" ? "3D" : "ورق") + ")"
      + (d.newlyEarned && d.newlyEarned.length ? " — 🏆 إنجاز جديد: " + d.newlyEarned.map(a => a.title).join("، ") : ""));
  }catch(e){ showToast(e.message || "تعذّر حفظ الإشارة."); }
}

// بحث داخل الملف بالتطبيع العربي نفسه (أ/إ/آ→ا، ة→ه، ى→ي).
async function findInPdf(q){
  const out = document.getElementById("findResults");
  if(!pdfDoc || !q.trim()){ out.innerHTML = ""; return; }
  out.innerHTML = "جارٍ البحث داخل الملف…";
  const hits = [];
  for(let i = 1; i <= totalPages; i++){
    const p = await pdfDoc.getPage(i);
    const t = await p.getTextContent();
    const txt = t.items.map(x => x.str).join(" ");
    if(normAr(txt).includes(normAr(q))) hits.push(i);
  }
  out.innerHTML = hits.length
    ? '<div class="find-hits">وجدنا «' + esc(q) + '» في الصفحات: '
      + hits.map(p => '<button class="btn ghost small" type="button" data-page="' + p + '">' + p + '</button>').join(" ") + '</div>'
    : "لم نجد النص داخل هذا الملف.";
  out.querySelectorAll("[data-page]").forEach(b => b.onclick = () => renderPage(+b.dataset.page));
}

document.addEventListener("DOMContentLoaded", () => {
  if(document.body.dataset.page !== "reader") return;
  initReader();
  document.getElementById("zoomIn").onclick = () => { scale = Math.min(3, scale + 0.2); renderPage(curPage); };
  document.getElementById("zoomOut").onclick = () => { scale = Math.max(0.5, scale - 0.2); renderPage(curPage); };
  document.getElementById("fitWidth").onclick = async () => { scale = await fitWidthScale(); renderPage(curPage); };
  document.getElementById("prevPage").onclick = () => renderPage(curPage - 1);
  document.getElementById("nextPage").onclick = () => renderPage(curPage + 1);
  document.getElementById("jumpBtn").onclick = () =>
    renderPage(parseInt(document.getElementById("jumpInput").value, 10) || 1);
  document.getElementById("jumpInput").addEventListener("keydown", e => {
    if(e.key === "Enter") renderPage(parseInt(e.target.value, 10) || 1);
  });
  document.getElementById("modeBtn").onclick = () => setMode(!night);
  document.getElementById("padBtn").onclick = () => {
    const w = document.getElementById("pdfWrap");
    const cur = parseInt(getComputedStyle(w).getPropertyValue("--pad") || "24", 10);
    w.style.setProperty("--pad", (cur >= 48 ? 8 : cur + 16) + "px");
  };
  document.getElementById("fsBtn").onclick = () => {
    const el = document.getElementById("pdfWrap");
    if(document.fullscreenElement) document.exitFullscreen();
    else if(el.requestFullscreen) el.requestFullscreen();
  };
  // ملء الشاشة: الأدوات العادية تختفي، فتتولى الأسهم الجانبية
  // والسحب والكيبورد التقليب، مع زومين صغيرين أسفل الشاشة.
  let scaleBeforeFs = null;
  async function applyFullscreenScale(){
    if(!pdfDoc) return;
    try{ scale = await fitWidthScale(); renderPage(curPage); }catch(e){}
  }
  function setFsUI(on){
    document.getElementById("fsZoom").hidden = !on;
    document.getElementById("fsNextArrow").hidden = !on;
    document.getElementById("fsPrevArrow").hidden = !on;
    document.getElementById("fsBtn").textContent = on ? "✕ خروج من ملء الشاشة" : "⛶ ملء الشاشة";
    if(on){ scaleBeforeFs = scale; applyFullscreenScale(); }
    else if(scaleBeforeFs !== null){ scale = scaleBeforeFs; scaleBeforeFs = null; renderPage(curPage); }
  }
  document.addEventListener("fullscreenchange", () => setFsUI(Boolean(document.fullscreenElement)));
  document.getElementById("fsNextArrow").onclick = () => renderPage(curPage + 1);
  document.getElementById("fsPrevArrow").onclick = () => renderPage(curPage - 1);
  document.getElementById("fsZoomIn").onclick = () => { scale = Math.min(4, scale + 0.2); renderPage(curPage); };
  document.getElementById("fsZoomOut").onclick = () => { scale = Math.max(0.5, scale - 0.2); renderPage(curPage); };
  // الكيبورد (RTL: الأيسر = التالي) والسحب — في الوضعين.
  document.addEventListener("keydown", e => {
    if(!pdfDoc) return;
    if(e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    if(e.key === "ArrowLeft") renderPage(curPage + 1);
    else if(e.key === "ArrowRight") renderPage(curPage - 1);
  });
  let touchX = null;
  const wrap = document.getElementById("pdfWrap");
  wrap.addEventListener("touchstart", e => { touchX = e.touches[0].clientX; }, {passive:true});
  wrap.addEventListener("touchend", e => {
    if(touchX === null || !pdfDoc) return;
    const dx = e.changedTouches[0].clientX - touchX;
    touchX = null;
    if(Math.abs(dx) < 50) return;
    if(dx < 0) renderPage(curPage + 1); else renderPage(curPage - 1); // سحب لليسار = التالي (RTL)
  }, {passive:true});
  document.getElementById("findBtn").onclick = () => findInPdf(document.getElementById("findInput").value);
  document.getElementById("findInput").addEventListener("keydown", e => {
    if(e.key === "Enter") findInPdf(e.target.value);
  });
  const bmBtn = document.getElementById("bmBtn");
  if(bmBtn) bmBtn.onclick = saveBookmark;
});
