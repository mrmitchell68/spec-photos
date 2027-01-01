/* Spec Photos app service worker: lets the app open with no signal.
   Its own files: network first, saved copy when offline. Google sign-in library: saved copy first (the version is fixed).
   Sign-in and Google Drive traffic pass through untouched. It also finishes uploads when the app is not on screen (sync event). */
importScripts('upload-queue.js');   // SpecQueue: the upload line, shared with the page
const VERSION = 'spec-photos-v16';
const LEGACY = 'spec-photos-v2';
const SDK_CACHE = 'spec-photos-firebase-sdk-v1';
const SHELL = ['./', './index.html', './login.js', './upload-queue.js', './photo-tools.js', './photo-edit.js', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png'];
const SDK = 'https://www.gstatic.com/firebasejs/';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    // Preserve cached sign-in libraries when activating a new app shell.
    if(keys.includes(LEGACY)){
      const old = await caches.open(LEGACY), sdk = await caches.open(SDK_CACHE);
      await Promise.all((await old.keys()).filter(req=>req.url.startsWith(SDK)).map(async req=>{
        const hit=await old.match(req); if(hit && !(await sdk.match(req))) await sdk.put(req,hit);
      }));
    }
    await Promise.all(keys.filter((k) => k.startsWith('spec-photos-v') && k !== VERSION).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (req.url.startsWith(SDK)) {
    event.respondWith((async () => {
      const cache = await caches.open(SDK_CACHE);
      const hit = await cache.match(req.url);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) cache.put(req.url, res.clone()).catch(() => {});
      return res;
    })());
    return;
  }
  const scope = new URL('./', self.location.href).pathname;
  if (url.origin !== self.location.origin || !url.pathname.startsWith(scope) || url.pathname.endsWith('/sw.js')) return;
  event.respondWith((async () => {
    const cache = await caches.open(VERSION), key = req.mode === 'navigate' ? './index.html' : req;
    try {
      const res = await fetch(req, { cache: 'no-cache' });
      if (res.ok) cache.put(key, res.clone());
      return res;
    } catch (e) {
      return (await cache.match(key, { ignoreSearch: true })) || new Response('Offline and not saved yet.', { status: 503, headers: { 'Content-Type': 'text/plain' } });
    }
  })());
});
// Android wakes this helper when there is signal, even with the app closed. It waits for its turn while the page is still uploading.
// If photos are left (signal gone, or Android's time limit), the failed promise tells Android to try again later.
self.addEventListener('sync', (event) => {
  if (event.tag !== SpecQueue.TAG) return;
  event.waitUntil(SpecQueue.run(SpecQueue.savedToken, null, true).catch((e) => { if (!e.auth) throw e; }));   // signed out: nothing to try again
});
