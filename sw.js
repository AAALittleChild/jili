/**
 * Service Worker：**网络优先**，拿不到才用缓存。
 *
 * 之所以不用「缓存优先」，是因为 GitHub Pages 给 JS 设了 10 分钟缓存，
 * 缓存优先会让用户一直看到旧版本，只能靠无痕窗口绕过。
 * 网络优先 = 在线时永远是最新版，离线时仍然能用。
 */
/**
 * 缓存名跟着版本号走：注册时由页面把版本号带在查询串里（./sw.js?v=2026.12.11-9）。
 * 版本一变就是新缓存，activate 时会把旧缓存全删掉——
 * 否则改了 SW 逻辑，用户还会一直命中旧缓存。
 */
const CACHE_VERSION = new URL(self.location.href).searchParams.get("v") || "dev";
const CACHE = `jiili-${CACHE_VERSION}`;

const ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./public/icon-192.png",
  "./public/icon-512.png",
  "./public/icon-180.png",
  "./src/version.js",
  "./src/ui/styles.css",
  "./src/ui/main.js",
  "./src/ui/view.js",
  "./src/ui/adapters.js",
  "./src/ui/keys.js",
  "./src/ui/persist.js",
  "./src/core/index.js",
  "./src/core/text.js",
  "./src/core/rules.js",
  "./src/core/bm25.js",
  "./src/core/search.js",
  "./src/core/sample.js",
  "./src/core/timeline.js",
  "./src/core/duplicates.js",
  "./src/core/similar.js",
  "./src/core/advice.js",
  "./src/core/place.js",
  "./src/core/evalset.js",
  "./src/core/listView.js",
  "./src/core/indexStore.js",
  "./src/ui/indexDb.js",
  "./src/ui/extractWorker.js",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // 网络优先：成功就顺手更新缓存；失败才回落到缓存。
  // cache: "reload" 完全绕开浏览器 HTTP 缓存。
  // 用 "no-cache" 不够——它仍允许服务器拿 304 命中旧副本，
  // 于是「部署完按 F5 还是旧版」；"reload" 才是真的去取。
  event.respondWith(
    fetch(request, { cache: "reload" })
      .then((response) => {
        const copy = response.clone();
        caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
        return response;
      })
      .catch(() =>
        caches.match(request).then((cached) => cached || caches.match("./index.html")),
      ),
  );
});
