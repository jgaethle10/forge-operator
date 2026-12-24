/* SafeReach research preview. Change CACHE when the app shell changes. */
"use strict";
const CACHE="safereach-shell-v1";
const SHELL=new URL("offline-plan-preview.html",self.registration.scope).href;
const MANIFEST=new URL("offline-manifest.webmanifest",self.registration.scope).href;
const ICON=new URL("offline-icon.svg",self.registration.scope).href;
const ASSETS=[SHELL,MANIFEST,ICON];
self.addEventListener("install",event=>{
 event.waitUntil((async()=>{
  const responses=await Promise.all(ASSETS.map(async url=>{
   const response=await fetch(url,{cache:"reload",redirect:"error",credentials:"same-origin"});
   if(!response.ok||response.url!==url)throw Error("SafeReach shell fetch failed");
   if(url===SHELL&&!(await response.clone().text()).includes('id="mapPreview"'))throw Error("Wrong app shell");
   return response;
  }));
  const cache=await caches.open(CACHE);
  await Promise.all(ASSETS.map((url,i)=>cache.put(url,responses[i])));
 })());
});
self.addEventListener("activate",event=>event.waitUntil(self.clients.claim()));
self.addEventListener("fetch",event=>{
 if(event.request.method!=="GET"||!ASSETS.includes(event.request.url))return;
 event.respondWith((async()=>{
  const cache=await caches.open(CACHE);
  const saved=await cache.match(event.request.url);
  if(saved)return saved;
  // No silent replacement, no fabricated emergency guidance.
  return fetch(event.request);
 })());
});
