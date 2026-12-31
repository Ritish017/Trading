// Never cache financial data, account responses or stale app code.
self.addEventListener('fetch', event => {
  if(event.request.mode !== 'navigate'||event.request.method !== 'GET'||new URL(event.request.url).pathname !== '/') return
  event.respondWith(fetch(event.request).catch(()=>new Response(
    '<meta name="viewport" content="width=device-width, initial-scale=1"><title>APEX offline</title><main style="padding:2rem;font:18px system-ui"><h1>APEX offline</h1><p>Market data is unavailable. Reconnect before reviewing signals.</p><a href="/">Retry</a></main>',
    {status:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}})))
})
