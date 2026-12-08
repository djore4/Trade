// Service worker do Asset Manager (PWA).
// Só trata de notificações push (alertas). Sem handler de fetch: não faz cache (os dados são sempre ao vivo) e o
// browser não tem de arrancar o service worker em cada pedido. Já não é exigido para a app ser instalável.
// build: 2026-12-08 (limpeza de código)
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; }
  catch (_e) { data = { title: 'Asset Manager', body: event.data ? event.data.text() : '' }; }
  const title = data.title || 'Asset Manager';
  const options = {
    body: data.body || '',
    icon: 'icon-192.png',
    badge: 'icon-192.png',
    tag: 'am-alert',
    renotify: true,
    data: data.data || {},
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || './';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      for (const w of wins) { if ('focus' in w) return w.focus(); }
      if (self.clients.openWindow) return self.clients.openWindow(url);
    }),
  );
});
