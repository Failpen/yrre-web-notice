// 搜打撤原型 Service Worker
// 策略：
//   静态资源（图片 / 音频 / 字体）-> 缓存优先，命中直接用，没命中才联网并写入缓存
//   页面与脚本                -> 网络优先，断网时回退缓存
//   配置接口 /api/submit       -> 网络优先，失败回退最近一次缓存
//
// 需要强制刷新所有缓存时，把 CACHE_VERSION 改成新值并重新部署即可，
// 旧缓存会在 activate 阶段自动清掉。

const CACHE_VERSION = 'tarkov-v1';
const STATIC_CACHE = 'tarkov-static-' + CACHE_VERSION;
const PAGE_CACHE = 'tarkov-page-' + CACHE_VERSION;

// 首次安装时预热的资源（页面本身 + 关键素材）
const PRECACHE = [
  './tarkov.html',
  './assets/player-sheet.png',
  './assets/weapon-silhouette.png',
  './assets/weapon-pistol.png',
  './assets/equip/helmet-silhouette.png',
  './assets/equip/armor-silhouette.png'
];

const STATIC_RE = /\.(png|jpe?g|webp|gif|svg|mp3|wav|ogg|m4a|ico|woff2?|ttf)$/i;

self.addEventListener('install', function (e) {
  // 立刻接管，不用等旧 worker 退出
  self.skipWaiting();
  e.waitUntil(
    caches.open(STATIC_CACHE).then(function (cache) {
      // 单个资源失败不影响整体安装
      return Promise.all(PRECACHE.map(function (url) {
        return cache.add(new Request(url, { cache: 'reload' })).catch(function () {});
      }));
    })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        // 清掉旧版本缓存，让新版本重新拉取
        if (k !== STATIC_CACHE && k !== PAGE_CACHE) return caches.delete(k);
        return null;
      }));
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener('fetch', function (e) {
  const req = e.request;
  if (req.method !== 'GET') return;

  let url;
  try { url = new URL(req.url); } catch (err) { return; }

  // 只处理同源和云存储素材
  const sameOrigin = (url.origin === self.location.origin);
  const isCloudStorage = /\.tcb\.qcloud\.la$/.test(url.hostname);
  if (!sameOrigin && !isCloudStorage) return;

  // 静态资源：缓存优先
  if (STATIC_RE.test(url.pathname)) {
    e.respondWith(
      caches.match(req).then(function (hit) {
        if (hit) return hit;
        return fetch(req).then(function (res) {
          if (res && (res.status === 200 || res.type === 'opaque')) {
            const copy = res.clone();
            caches.open(STATIC_CACHE).then(function (c) { c.put(req, copy); }).catch(function () {});
          }
          return res;
        }).catch(function () {
          return hit || Response.error();
        });
      })
    );
    return;
  }

  // 配置接口：网络优先，失败回退缓存（保证断网也能进游戏）
  if (url.pathname.indexOf('/api/') >= 0) {
    e.respondWith(
      fetch(req).then(function (res) {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(PAGE_CACHE).then(function (c) { c.put(req, copy); }).catch(function () {});
        }
        return res;
      }).catch(function () {
        return caches.match(req).then(function (hit) {
          return hit || new Response(JSON.stringify({ success: false, offline: true }), {
            headers: { 'Content-Type': 'application/json' }
          });
        });
      })
    );
    return;
  }

  // 页面与脚本：网络优先，断网回退缓存
  e.respondWith(
    fetch(req).then(function (res) {
      if (res && res.status === 200) {
        const copy = res.clone();
        caches.open(PAGE_CACHE).then(function (c) { c.put(req, copy); }).catch(function () {});
      }
      return res;
    }).catch(function () {
      return caches.match(req).then(function (hit) { return hit || Response.error(); });
    })
  );
});

// 页面可以主动发消息要求清空缓存（调试用）
self.addEventListener('message', function (e) {
  if (e.data === 'skip-waiting') {
    self.skipWaiting();
    return;
  }
  if (e.data === 'clear-cache') {
    e.waitUntil(
      caches.keys().then(function (keys) {
        return Promise.all(keys.map(function (k) { return caches.delete(k); }));
      })
    );
  }
});
