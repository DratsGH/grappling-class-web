// Guarda o app no aparelho para abrir sem internet. Ao publicar mudanças, aumente a versão.
const CACHE = 'grappling-v4';
const FILES = ['./', 'style.css', 'app.js', 'core.js', 'sound.js', 'clips.js', 'logo.js', 'manifest.webmanifest', 'logo-180.png', 'logo-192.png', 'logo-512.png'];
self.addEventListener('install', e => e.waitUntil(
  caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('grappling-') && n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
