// Social features — shared helpers: auth token, API calls, header auth area.
// Token lives in localStorage as sdl_token (a random Bearer token; the
// server stores only its SHA-256 hash). Never put the token in a URL.
function getToken(){try{return localStorage.getItem("sdl_token")||""}catch(e){return""}}
function setToken(t){try{if(t)localStorage.setItem("sdl_token",t);else localStorage.removeItem("sdl_token")}catch(e){}}
function authHeaders(extra){const h={"Content-Type":"application/json",...(extra||{})};const t=getToken();if(t)h["Authorization"]="Bearer "+t;return h}
async function apiCall(path,opts){opts=opts||{};const r=await fetch(apiUrl(path),{...opts,headers:authHeaders(opts.headers)});let d=null;try{d=await r.json()}catch(e){}if(!r.ok)throw new Error((d&&d.error)||("HTTP "+r.status));return d}
async function apiGet(path){return apiCall(path,{method:"GET"})}
async function apiPost(path,body){return apiCall(path,{method:"POST",body:JSON.stringify(body||{})})}
async function apiDelete(path){return apiCall(path,{method:"DELETE"})}
async function currentUser(){if(!getToken())return null;try{const d=await apiGet("/api/auth/me");return d.user||null}catch(e){return null}}
function requireLogin(){if(!getToken()){location.href="auth.html";return false}return true}
function showToast(msg){let t=document.getElementById("socialToast");if(!t){t=document.createElement("div");t.id="socialToast";t.className="note";t.style.cssText="position:fixed;bottom:16px;inset-inline:16px;z-index:99;display:none;padding:12px 16px;border-radius:12px;box-shadow:0 8px 30px rgba(0,0,0,.35)";document.body.appendChild(t)}t.textContent=msg;t.style.display="block";clearTimeout(t._t);t._t=setTimeout(()=>{t.style.display="none"},5000)}
// Header: show the logged-in name + a logout button (or a login link).
async function updateHeaderAuth(){
  const area=document.getElementById("authArea");if(!area)return;
  const user=await currentUser();
  if(!user){area.innerHTML='<a class="btn ghost small" href="auth.html">الدخول</a>';return}
  area.innerHTML='<span class="muted">👋 '+esc(user.name)+'</span> <button class="btn ghost small" type="button" id="logoutBtn">خروج</button>';
  const b=document.getElementById("logoutBtn");if(b)b.onclick=async()=>{try{await apiPost("/api/auth/logout",{})}catch(e){}setToken("");location.reload()};
}
document.addEventListener("DOMContentLoaded",()=>{updateHeaderAuth()});
