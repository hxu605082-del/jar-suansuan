const CACHE = 'jar-v38';
const CORE = ['./', 'index.html', 'app.css', 'app.js', 'i18n.js', 'sync.js', 'manifest.webmanifest', 'icon.svg', 'admin.html', 'selftest.html'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

/* 页面与脚本用「网络优先」：改完一次刷新就能看到；断网时回退缓存。图标等静态资源用缓存优先。 */
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  const fresh = req.mode === 'navigate'
    || url.pathname.endsWith('/')
    || /\.(html|js|css|webmanifest)$/i.test(url.pathname);

  if (!fresh) {
    e.respondWith(caches.match(req).then(hit => hit || fetch(req)));
    return;
  }

  e.respondWith(
    fetch(req, { cache: 'no-store' })
      .then(res => {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
        return res;
      })
      .catch(() => caches.match(req).then(hit => hit || caches.match('index.html')))
  );
});
