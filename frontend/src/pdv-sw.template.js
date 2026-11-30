/* Service worker do PDV (escopo /pdv): faz o caixa abrir e funcionar sem internet.
 * Gerado no build (vite.config.js) com a versão e a lista de arquivos do app.
 * As chamadas à API nunca passam pelo cache: vendas sem internet ficam na fila do próprio PDV. */
const VERSION = '__VERSION__'
const PRECACHE = __PRECACHE__
const CACHE = `pdv-${VERSION}`

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE)
    await cache.addAll(['/index.html', ...PRECACHE.map((f) => `/${f}`)])
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('pdv-') && key !== CACHE) await caches.delete(key)
    }
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return // API e serviços externos: sempre pela rede

  // Abrir a página: rede primeiro (versão nova), cópia guardada sem internet
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const res = await fetch(req)
        if (res.ok) {
          const copy = res.clone()
          caches.open(CACHE).then((c) => c.put('/index.html', copy))
        }
        return res
      } catch {
        return (await caches.match('/index.html')) || Response.error()
      }
    })())
    return
  }

  // Arquivos do app (nome com hash, não mudam): cópia guardada primeiro
  event.respondWith((async () => {
    const hit = await caches.match(req, { ignoreSearch: url.pathname.startsWith('/assets/') })
    if (hit) return hit
    const res = await fetch(req)
    if (res.ok && url.pathname.startsWith('/assets/')) {
      const copy = res.clone()
      caches.open(CACHE).then((c) => c.put(req, copy))
    }
    return res
  })())
})
