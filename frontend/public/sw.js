/* 离线与安装支持：只做最保守的缓存，宁可少缓存也不给用户看过期的价格 */
const VERSION = 'store-v1'
const PRECACHE = ['/offline']

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== VERSION).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  // 后台和接口永远走网络，绝不缓存
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/admin')) return

  // 页面：先网络，断网时给一个离线提示页
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() =>
        caches.match('/offline').then((cached) => cached || new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain' } })),
      ),
    )
    return
  }

  // 静态资源：先缓存，没有再去网络并顺便存下来
  const isStatic = url.pathname.startsWith('/_next/static/') || /\.(css|js|png|jpe?g|svg|webp|avif|woff2?)$/i.test(url.pathname)
  if (!isStatic) return
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached
      return fetch(request).then((response) => {
        if (response.ok && response.type === 'basic') {
          const copy = response.clone()
          caches.open(VERSION).then((cache) => cache.put(request, copy)).catch(() => {})
        }
        return response
      })
    }),
  )
})
