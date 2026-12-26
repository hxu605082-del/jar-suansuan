const CACHE = 'jar-v48';
/* OCR 引擎 + 语言包约 30MB，只在「截图记账」时按需下载。它不放在随版本更替的 CACHE 里：
   发新版只换 CACHE，OCR_CACHE 保留（v43 激活时还会把旧缓存里的 vendor 条目迁过来）。
   只有升级 Tesseract.js / core / 语言包版本时才改 OCR_CACHE 的名字。 */
const OCR_CACHE = 'jar-ocr-7.0.0';
const CORE = ['./', 'index.html', 'app.css', 'app.js', 'i18n.js', 'sync.js', 'scan.js', 'manifest.webmanifest',
  'icon.svg', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png', 'admin.html', 'selftest.html',
  'vendor/supabase/supabase.js'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const names = await caches.keys();
    const old = names.filter(k => k !== CACHE && k !== OCR_CACHE);
    /* v42 及以前把 vendor 运行时缓存放在版本缓存里；删除前先搬到 OCR_CACHE，省掉一次重下。 */
    if (old.length) {
      const ocr = await caches.open(OCR_CACHE);
      for (const name of old) {
        try {
          const c = await caches.open(name);
          const keys = await c.keys();
          for (const req of keys) {
            if (req.url.indexOf('/vendor/tesseract/') === -1) continue;
            if (await ocr.match(req)) continue;
            const res = await c.match(req);
            if (res) await ocr.put(req, res);
          }
        } catch (err) { /* 旧缓存不可读就跳过，等下次截图时重新下载 */ }
      }
    }
    await Promise.all(old.map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

/* 页面与脚本用「网络优先」：改完一次刷新就能看到；断网时回退缓存。图标等静态资源用缓存优先。 */
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  /* 只接管同源请求。跨域请求（Supabase 数据端点、汇率接口、umami、可选 OCR CDN）交还浏览器：
     若在这里接管，跨域 .js 失败时会走到下面的 index.html 回退，把 HTML 当 JS 执行
     （Unexpected token '<'）。 */
  if (url.origin !== self.location.origin) return;

  /* OCR 引擎和语言包体积大，点击「截图记账」时才下载；首次成功后留在 OCR_CACHE 里，供离线再识别和跨版本复用。 */
  /* 只有 OCR 的大资产进独立的 OCR_CACHE；同源的 supabase-js 走普通脚本路径并留在版本缓存。 */
  if (url.origin === self.location.origin && url.pathname.indexOf('/vendor/tesseract/') !== -1) {
    e.respondWith(caches.open(OCR_CACHE).then(c => c.match(req)).then(hit => {
      if (hit) return hit;
      return fetch(req).then(res => {
        if (!res.ok) return res;
        const copy = res.clone();
        return caches.open(OCR_CACHE)
          .then(c => c.put(req, copy))
          .catch(() => {})
          .then(() => res);
      });
    }));
    return;
  }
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
