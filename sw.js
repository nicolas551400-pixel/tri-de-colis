const C="tri-de-colis-10";
const F=["./","index.html","manifest.webmanifest","icon-180.png","icon-512.png","ocr-worker.js"];
self.addEventListener("install",e=>e.waitUntil(caches.open(C).then(c=>c.addAll(F.map(u=>new Request(u,{cache:"reload"})))).then(()=>self.skipWaiting())));
self.addEventListener("activate",e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n.startsWith("tri-de-colis-")&&n!==C).map(n=>caches.delete(n)))).then(()=>self.clients.claim())));
self.addEventListener("fetch",e=>{
  if(e.request.method!=="GET")return;
  const url=e.request.url;
  e.respondWith(caches.match(url,{ignoreSearch:true}).then(r=>{
    if(r)return r;
    /* fichiers du lecteur : gardés pour le hors ligne */
    if(!url.startsWith("https://cdn.jsdelivr.net/npm/"))return fetch(e.request);
    return fetch(url,{mode:"cors"}).then(res=>{if(res.ok){const copy=res.clone();e.waitUntil(caches.open("ocr-v1").then(c=>c.put(url,copy)))}return res});
  }));
});
