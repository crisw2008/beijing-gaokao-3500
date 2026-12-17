/* 词轴 PWA service worker：同源网络优先，离线回退到缓存。GitHub API 请求不经过缓存。 */
const CACHE_PREFIX = 'cizhou-shell-';
const CACHE_VERSION = 'v1-2026-12-17-focus-exams';
const CACHE_NAME = `${CACHE_PREFIX}${CACHE_VERSION}`;
const PRECACHE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './data/words.json',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './robots.txt',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

function isSameOrigin(url) {
  return url.origin === self.location.origin;
}

async function networkFirst(request, event) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      event.waitUntil(cache.put(request, response.clone()));
    }
    return response;
  } catch (error) {
    const cached = await cache.match(request);
    if (cached) return cached;
    return new Response('当前离线，且这个资源尚未缓存。请联网后重试。', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
}

async function navigationFallback(request, event) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      event.waitUntil(
        Promise.all([
          cache.put(request, response.clone()),
          cache.put(new URL('index.html', self.registration.scope), response.clone()),
        ]),
      );
    }
    return response;
  } catch (error) {
    const fallback =
      (await cache.match(request)) ||
      (await cache.match(new URL('index.html', self.registration.scope))) ||
      (await cache.match(new URL('./', self.registration.scope)));
    if (fallback) return fallback;
    return new Response('离线状态下找不到词轴页面。请联网打开一次后再试。', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (!isSameOrigin(url)) return;
  // 只处理页面与同源静态资源；GitHub API（跨域）完全交给浏览器。
  if (request.mode === 'navigate') {
    event.respondWith(navigationFallback(request, event));
    return;
  }
  event.respondWith(networkFirst(request, event));
});
