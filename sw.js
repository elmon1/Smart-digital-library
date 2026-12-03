const CACHE="sdl-shell-v1";const SHELL=["index.html","books.html","search.html","assets/css/style.css","assets/js/app.js","data/books.json","manifest.json"];
self.addEventListener("install",e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL)).catch(()=>{}))});
self.addEventListener("fetch",e=>{if(e.request.method!=="GET")return;e.respondWith(caches.match(e.request).then(r=>r||fetch(e.request).then(res=>{if(res.ok&&SHELL.some(s=>e.request.url.includes(s))){const cp=res.clone();caches.open(CACHE).then(c=>c.put(e.request,cp))}return res}).catch(()=>caches.match("index.html"))))});
