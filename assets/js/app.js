// Smart Digital Library — shared logic. Fallback data = same 5 books as data/books.json
const BOOKS_FALLBACK=[
{id:"b1",title:"العهد الأخير",author:"لؤي فائز فلمبان",category:"رعب",categoryPath:"كتب/رعب",format:"pdf",sizeBytes:16418081,driveModifiedTime:null,addedAt:"2026-12-03",description:null,descriptionNote:"الوصف غير متوفر في Drive — يمكن تعديله من لوحة الإدارة",language:"ar",pages:null},
{id:"b2",title:"مخطوطة بن إسحاق - مدينة الموتى",author:"حسن الجندي",category:"رعب",categoryPath:"كتب/رعب",format:"pdf",sizeBytes:1458129,driveModifiedTime:null,addedAt:"2026-12-03",description:null,descriptionNote:"الوصف غير متوفر في Drive — يمكن تعديله من لوحة الإدارة",language:"ar",pages:null},
{id:"b3",title:"جمنون",author:"نادية الشهري",category:"رعب",categoryPath:"كتب/رعب",format:"pdf",sizeBytes:5105235,driveModifiedTime:null,addedAt:"2026-12-03",description:null,descriptionNote:"الوصف غير متوفر في Drive — يمكن تعديله من لوحة الإدارة",language:"ar",pages:null},
{id:"b4",title:"اكتب حتى لا أصاب بالجنون",author:null,category:"رعب",categoryPath:"كتب/رعب",format:"pdf",sizeBytes:3730121,driveModifiedTime:null,addedAt:"2026-12-03",description:null,descriptionNote:"الوصف غير متوفر في Drive — يمكن تعديله من لوحة الإدارة",language:"ar",pages:null},
{id:"b5",title:"ليطمئن قلبي",author:"أدهم شرقاوي",category:"رعب",categoryPath:"كتب/رعب",format:"pdf",sizeBytes:976126,driveModifiedTime:null,addedAt:"2026-12-03",description:null,descriptionNote:"الوصف غير متوفر في Drive — يمكن تعديله من لوحة الإدارة",language:"ar",pages:null}];
let BOOKS=[];
function getOverrides(){try{return JSON.parse(localStorage.getItem("sdl_overrides")||"{}")}catch(e){return{}}}
function applyOverrides(list){const o=getOverrides();return list.map(b=>o[b.id]?{...b,...o[b.id]}:b)}
async function loadBooks(){try{if(typeof apiUrl==="function"&&window.SDL_API_BASE){const r=await fetch(apiUrl("/api/books"));if(r.ok){BOOKS=applyOverrides(await r.json());return BOOKS}}const r=await fetch("data/books.json");if(!r.ok)throw 0;BOOKS=applyOverrides(await r.json())}catch(e){BOOKS=applyOverrides(BOOKS_FALLBACK)}return BOOKS}
function fmtSize(n){if(n==null)return "غير معروف";if(n<1024)return n+" بايت";if(n<1048576)return (n/1024).toFixed(1)+" ك.ب";return (n/1048576).toFixed(2)+" م.ب"}
function esc(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function normAr(s){return String(s||"").replace(/[أإآٱ]/g,"ا").replace(/ة/g,"ه").replace(/ى/g,"ي").replace(/[\u064B-\u0652\u0670]/g,"").replace(/ـ/g,"").trim().toLowerCase()}
function stripAl(s){return normAr(s).replace(/^ال/,"")}
function fuzzyScore(q,text){q=normAr(q);text=normAr(text);if(!q)return 0;if(text===q)return 100;if(text.startsWith(q))return 90;if(text.includes(q))return 75;const qw=q.split(/\s+/).filter(Boolean);let hit=qw.filter(w=>text.includes(w)||stripAl(text).includes(w)).length;if(hit)return Math.round(40+50*hit/qw.length);return 0}
function searchBooks(q,books){books=books||BOOKS;if(!q.trim())return books.map(b=>({book:b,score:100}));return books.map(b=>{const fields=[b.title,b.author||"",b.category,b.categoryPath];const s=Math.max(...fields.map(f=>fuzzyScore(q,f)));return{book:b,score:s}}).filter(r=>r.score>0).sort((a,b)=>b.score-a.score)}
function lsGet(k,d){try{return JSON.parse(localStorage.getItem(k))??d}catch(e){return d}} function lsSet(k,v){localStorage.setItem(k,JSON.stringify(v))}
function getFavs(){return lsGet("sdl_favorites",[])} function isFav(id){return getFavs().includes(id)}
function toggleFav(id,btn){let f=getFavs();f=f.includes(id)?f.filter(x=>x!==id):[...f,id];lsSet("sdl_favorites",f);if(btn)btn.textContent=f.includes(id)?"♥ في المفضلة":"♡ أضف للمفضلة";document.dispatchEvent(new CustomEvent("sdl:fav",{detail:{id,favs:f}}));return f.includes(id)}
function getList(){return lsGet("sdl_reading_list",[])} function toggleList(id,btn){let l=getList();l=l.includes(id)?l.filter(x=>x!==id):[...l,id];lsSet("sdl_reading_list",l);if(btn)btn.textContent=l.includes(id)?"✓ في قائمة «اقرأ لاحقاً»":"＋ اقرأ لاحقاً";return l.includes(id)}
function getHistory(){return lsGet("sdl_history",[])} function logHistory(id,page){let h=getHistory().filter(x=>x.id!==id);h.unshift({id,page:page||1,at:new Date().toISOString()});lsSet("sdl_history",h.slice(0,100))}
function getReadCounts(){return lsGet("sdl_read_counts",{})} function incRead(id){const c=getReadCounts();c[id]=(c[id]||0)+1;lsSet("sdl_read_counts",c)}
function getShelves(){return lsGet("sdl_shelves",[])} function bookTags(b){const t=[b.category];if(/مخطوط|مدينة/.test(b.title))t.push("غموض");if(/قلب|يطمئن/.test(b.title))t.push("روحاني");return [...new Set(t)]}
function bookOfDay(books){const d=new Date();const doy=Math.floor((d-new Date(d.getFullYear(),0,0))/86400000);return books[doy%books.length]}
function coverHTML(b,i){const cls=["","c2","c3","c4","c5"][i%5];return `<div class="cover ${cls}" aria-hidden="true"><span class="cc">المكتبة الرقمية الذكية • PDF</span><span class="ct">${esc(b.title)}</span><span class="ca">${esc(b.author||"مؤلف غير معروف")}</span></div>`}
function cardHTML(b,i){i=i||0;return `<article class="card">${coverHTML(b,i)}<div class="card-body"><h3><a href="book.html?id=${b.id}">${esc(b.title)}</a></h3><p class="muted">${b.author?`<a href="author.html?author=${encodeURIComponent(b.author)}">${esc(b.author)}</a>`:"مؤلف غير معروف"} • ${esc(b.category)} • ${fmtSize(b.sizeBytes)}</p><p>${bookTags(b).map(t=>`<span class="tag">${esc(t)}</span>`).join("")}</p><div class="card-actions"><a class="btn small" href="reader.html?id=${b.id}">اقرأ الآن</a><a class="btn ghost small" href="book.html?id=${b.id}">التفاصيل</a><button class="btn ghost small" type="button" onclick="toggleFav('${b.id}',this)">${isFav(b.id)?"♥ في المفضلة":"♡ مفضلة"}</button></div></div></article>`}
function renderInto(el,books,emptyMsg){if(!el)return;el.innerHTML=books.length?books.map(cardHTML).join(""):`<div class="empty">${emptyMsg||"لا توجد كتب هنا بعد."}</div>`}
function skeleton(el,n){if(el)el.innerHTML=Array.from({length:n||5},()=>'<div class="skeleton"></div>').join("")}
// theme
(function(){const t=localStorage.getItem("sdl_theme")||"dark";document.documentElement.setAttribute("data-theme",t);document.addEventListener("DOMContentLoaded",()=>{const b=document.getElementById("themeToggle");if(b)b.onclick=()=>{const cur=document.documentElement.getAttribute("data-theme")==="dark"?"light":"dark";document.documentElement.setAttribute("data-theme",cur);localStorage.setItem("sdl_theme",cur)};const f=document.getElementById("footCount");if(f)f.textContent="";if("serviceWorker" in navigator&&location.protocol.startsWith("http"))navigator.serviceWorker.register("sw.js").catch(()=>{});
// upload button (header, every page): pick a PDF -> POST to the backend -> Drive.
// The button is REPLACED at runtime by a <label> wrapping the file input:
// tapping a label opens the system file picker natively, while a
// programmatic input.click() is silently ignored by some mobile browsers
// (that was the "pressing upload does nothing" bug on Mina's phone).
const upBtn=document.getElementById("uploadBtn");
if(upBtn){
  const toast=document.createElement("div");toast.id="uploadToast";toast.className="note";toast.style.cssText="position:fixed;bottom:16px;inset-inline:16px;z-index:99;display:none;background:var(--card,#222);padding:12px 16px;border-radius:12px;box-shadow:0 8px 30px rgba(0,0,0,.35)";document.body.appendChild(toast);
  const showToast=(msg)=>{toast.textContent=msg;toast.style.display="block";clearTimeout(toast._t);toast._t=setTimeout(()=>{toast.style.display="none"},6000)};
  const input=document.createElement("input");input.type="file";input.accept=".pdf,application/pdf";input.style.cssText="position:fixed;bottom:0;left:0;width:2px;height:2px;opacity:0;pointer-events:none";
  const label=document.createElement("label");label.className=upBtn.className;label.innerHTML=upBtn.innerHTML;label.setAttribute("aria-label","رفع كتاب");label.appendChild(input);
  upBtn.replaceWith(label);
  input.onchange=async()=>{
    const file=input.files&&input.files[0];if(!file)return;
    if(!/\.pdf$/i.test(file.name)){showToast("الملف لازم يكون PDF.");input.value="";return}
    const cat=(prompt("التصنيف (اسم المجلد على Drive)؟","رعب")||"").trim()||"رعب";
    showToast("جارٍ إيقاظ الخادم…");
    const awake=typeof wakeBackend==="function"?await wakeBackend():true;
    if(!awake){showToast("الخادم غير متصل حالياً — تأكد من الإنترنت وحاول مجدداً.");input.value="";return}
    showToast("جارٍ رفع «"+file.name+"» إلى Drive…");
    try{
      const fd=new FormData();fd.append("file",file);fd.append("category",cat);
      const r=await fetch(apiUrl("/api/books/upload"),{method:"POST",body:fd});
      if(!r.ok){const d=await r.json().catch(()=>({}));throw new Error(d.error||("HTTP "+r.status))}
      const book=await r.json();await loadBooks();
      showToast("اترفع بنجاح: «"+book.title+"» — بقى في المكتبة وعلى Drive.");
      setTimeout(()=>location.reload(),1200);
    }catch(e){showToast("تعذّر الرفع: "+(e.message||"الخادم غير متصل حالياً."))}
    input.value="";
  };
}})})();
function siteName(){return lsGet("sdl_site_settings",{}).name||"المكتبة الرقمية الذكية"}
// Wake the free backend (Render sleeps after ~15 min idle): poll /api/health
// until it answers, up to ~75s. Used before uploads, sync, and librarian
// calls so the first request after a sleep doesn't fail on a cold start.
async function wakeBackend(timeoutMs){
  if(typeof apiUrl!=="function"||!window.SDL_API_BASE)return false;
  const end=Date.now()+(timeoutMs||75000);
  while(Date.now()<end){
    try{const r=await fetch(apiUrl("/api/health"));if(r.ok)return true}catch(e){}
    await new Promise(res=>setTimeout(res,2500));
  }
  return false;
}
window.wakeBackend=wakeBackend;
