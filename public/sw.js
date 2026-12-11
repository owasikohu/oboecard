const CACHE_NAME = 'oboecard-v2'
const APP_SHELL = ['/', '/manifest.webmanifest', '/icon.svg']

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME)
    const page = await fetch('/', { cache: 'reload' })
    if (!page.ok) throw new Error('App shell unavailable')
    const html = await page.clone().text()
    const assets = [...new Set([...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(match => match[1]))]
    if (!assets.length) throw new Error('App assets unavailable')
    await cache.addAll([...APP_SHELL.slice(1), ...assets])
    await cache.put('/', page)
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key === 'oboecard-v1') await caches.delete(key)
    }
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin) return
  if (request.mode !== 'navigate' && !url.pathname.startsWith('/assets/') && !APP_SHELL.includes(url.pathname)) return
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME)
    try {
      const response = await fetch(request)
      if (response.ok) await cache.put(request.mode === 'navigate' ? '/' : request, response.clone()).catch(() => {})
      if (response.ok || response.status < 500) return response
    } catch { /* Try the installed shell when offline. */ }
    return (await cache.match(request.mode === 'navigate' ? '/' : request)) ?? Response.error()
  })())
})
