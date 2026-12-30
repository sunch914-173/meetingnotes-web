const version='shengye-shell-1.0.3'
const files=['./','./index.html','./style.css','./core.mjs','./app.mjs','./db.mjs','./recorder.mjs','./cloud.mjs','./ui.mjs','./wave.svg','./icon-192.png','./icon-512.png','./touch.png','./app.webmanifest']
const shell=new Set(files.map(f=>new URL(f,self.registration.scope).href))
self.addEventListener('install',e=>e.waitUntil(caches.open(version).then(c=>c.addAll(files))))
self.addEventListener('activate',e=>e.waitUntil((async()=>{
 for(const k of await caches.keys())if(k.startsWith('shengye-shell-')&&k!==version)await caches.delete(k)
 await self.clients.claim()
})()))
self.addEventListener('fetch',e=>{
 if(e.request.method!=='GET'||!shell.has(e.request.url))return
 e.respondWith(caches.open(version).then(async c=>(await c.match(e.request))||fetch(e.request)))
})
