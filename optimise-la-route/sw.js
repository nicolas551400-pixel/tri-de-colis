const C="optimise-route-11";
const F=["./","index.html","core.js","leaflet.js","leaflet.css","manifest.webmanifest","icon-180.png","icon-512.png"];
self.addEventListener("install",e=>e.waitUntil(caches.open(C).then(c=>c.addAll(F.map(u=>new Request(u,{cache:"reload"})))).then(()=>self.skipWaiting())));
self.addEventListener("activate",e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n.startsWith("optimise-route-")&&n!==C).map(n=>caches.delete(n)))).then(()=>self.clients.claim())));
/* fichiers de l'appli : version en cache tout de suite, mise à jour en arrière-plan (prise en compte au prochain lancement) ; les recherches d'adresses et de trajets passent par internet */
self.addEventListener("fetch",e=>{
  const r=e.request;
  if(r.method!=="GET"||new URL(r.url).origin!==self.location.origin)return;
  const big=new URL(r.url).pathname.includes("/ocr/"); /* lecteur de texte (gros fichiers) : copié une fois, jamais re-téléchargé */
  e.respondWith(caches.open(C).then(c=>c.match(r,{ignoreSearch:true}).then(hit=>{
    if(big&&hit)return hit;
    const net=fetch(r,{cache:"no-cache"}).then(res=>{if(res.ok)c.put(r,res.clone());return res}).catch(()=>hit);
    if(hit){e.waitUntil(net.catch(()=>{}));return hit}
    return net;
  })));
});
