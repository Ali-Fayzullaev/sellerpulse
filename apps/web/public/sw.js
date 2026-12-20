/* global self */
// A network-only navigation handler. Never store private pages, API responses or credentials.
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (event) => {
  if (
    event.request.mode !== 'navigate' ||
    new URL(event.request.url).origin !== self.location.origin
  )
    return;
  event.respondWith(
    fetch(event.request).catch(
      () =>
        new Response(
          `<!doctype html>
 <html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>SellerPulse · Нет сети</title>
 <style>body {font:16px system-ui;text-align:center;margin:0;padding:24px;display:grid;min-height:85vh;place-items:center;color-scheme:light dark}b{color:#9463ff}a{display:inline-block;border-radius:12px;padding:14px 22px;background:#7037f5;color:white;text-decoration:none}</style>
 <main><b>SellerPulse</b><h1>Нет подключения</h1><p>Проверьте интернет, чтобы открыть кабинет.</p><a href="">Повторить</a></main></html>`,
          { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } },
        ),
    ),
  );
});
