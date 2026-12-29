// Never cache signed-in pages, API responses, receipts or chat. Only an
// offline navigation needs a fallback. All retry decisions stay with the user.
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.mode !== 'navigate' || request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  event.respondWith(fetch(request).catch(() => {
    const en = /^en/i.test(request.headers.get('accept-language') || '');
    return new Response(`<!doctype html><html lang="${en?'en':'zh-CN'}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TallyBear</title><style>body{font:16px/1.6 system-ui;color:#392e35;background:#f5f0ee;margin:12vh auto;padding:24px;max-width:26em}a{display:inline-block;background:#6c5163;color:white;border-radius:12px;padding:12px 26px;text-decoration:none}</style><h1>TallyBear</h1><p>${en?'Offline. Reconnect to load your books and sync pending drafts.':'网络已断开。联网后重新读取账本并同步待保存的草稿。'}</p><a href="">${en?'Retry':'重试'}</a></html>`, { headers: {'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'} });
  }));
});
