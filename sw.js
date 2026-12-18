// Service worker: оболонка застосунку працює без інтернету.
const VERSION = 'amb-v25';
const SHELL = [
  './', 'index.html', 'config.js', 'manifest.webmanifest', 'css/styles.css',
  'js/server-core.js', 'js/app.js', 'js/amb.js', 'js/admin.js', 'js/api.js', 'js/queue.js', 'js/util.js', 'js/i18n.js', 'js/demo.js', 'js/icons.js', 'js/map.js', 'js/geo.js', 'js/install.js', 'js/pocket.js', 'js/support.js', 'js/schools.js', 'js/xlsx.js', 'js/awards.js',
  'icons/icon-192.png', 'icons/icon-512.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

// Свої файли: спершу мережа (щоб оновлення доходили). Без мережі або коли вона
// не відповідає 3 секунди, віддаємо збережену копію.
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const net = fetch(e.request).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); }
    return res;
  });
  e.waitUntil(net.catch(() => {}));
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(cached => {
    if (!cached) return net.catch(() => caches.match('index.html'));
    const slow = new Promise(r => setTimeout(() => r(cached), 3000));
    return Promise.race([net.then(res => res.ok ? res : cached, () => cached), slow]);
  }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(list => list.length ? list[0].focus() : self.clients.openWindow('./')));
});
