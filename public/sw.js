// Service Worker for Grindr.site - Instant Web Push & Offline Support
const CACHE_NAME = 'grindr-v2-cache';
const ASSETS_TO_CACHE = [
  '/',
  '/manifest.json',
  '/og-logo.png',
  '/apple-touch-icon.png',
  '/favicon.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(ASSETS_TO_CACHE).catch(() => {});
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.all([
      self.clients.claim(),
      caches.keys().then((keys) =>
        Promise.all(
          keys.map((key) => {
            if (key !== CACHE_NAME) {
              return caches.delete(key);
            }
          })
        )
      ),
    ])
  );
});

// Handle incoming Web Push notifications (sent from server via web-push)
self.addEventListener('push', (event) => {
  let data = {};
  if (event.data) {
    try {
      data = event.data.json();
    } catch {
      data = {
        title: 'New Message',
        body: event.data.text() || 'You have received a new message.',
      };
    }
  } else {
    data = {
      title: 'New Message',
      body: 'You have received a new message on Grindr.',
    };
  }

  const title = data.title || 'Grindr Alert';
  const targetUrl = data.data?.url || data.url || '/';

  const options = {
    body: data.body || 'New message received',
    icon: data.icon || '/og-logo.png',
    badge: data.badge || '/apple-touch-icon.png',
    data: {
      url: targetUrl,
      timestamp: Date.now(),
      ...(data.data || {}),
    },
    vibrate: [200, 100, 200],
    tag: data.tag || `grindr-msg-${Date.now()}`,
    renotify: true,
    requireInteraction: false,
    actions: [
      { action: 'open', title: 'Open Chat' },
      { action: 'dismiss', title: 'Dismiss' },
    ],
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

// Handle notification interaction (clicking the notification banner or 'Open Chat' button)
self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  if (event.action === 'dismiss') {
    return;
  }

  const notificationData = event.notification.data || {};
  const rawTargetUrl =
    typeof notificationData === 'string'
      ? notificationData
      : notificationData.url || '/';
  const absoluteTargetUrl = new URL(rawTargetUrl, self.location.origin).href;

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((windowClients) => {
        // If an existing matching tab/PWA window is open, focus it and jump straight to the chat
        for (const client of windowClients) {
          const clientUrl = new URL(client.url);
          const isTargetAdmin = rawTargetUrl.includes('/admin');
          const isClientAdmin = clientUrl.pathname.includes('/admin');

          if (isTargetAdmin === isClientAdmin && 'focus' in client) {
            return client.focus().then(() => {
              client.postMessage({ type: 'OPEN_CHAT', url: rawTargetUrl });
              if (client.navigate && client.url !== absoluteTargetUrl && rawTargetUrl.length > 1) {
                return client.navigate(absoluteTargetUrl);
              }
            });
          }
        }

        // If any window of our origin is open, focus it
        for (const client of windowClients) {
          if ('focus' in client) {
            return client.focus().then(() => {
              client.postMessage({ type: 'OPEN_CHAT', url: rawTargetUrl });
              if (client.navigate && client.url !== absoluteTargetUrl && rawTargetUrl.length > 1) {
                return client.navigate(absoluteTargetUrl);
              }
            });
          }
        }

        // Otherwise open a new standalone/browser window
        if (self.clients.openWindow) {
          return self.clients.openWindow(absoluteTargetUrl);
        }
      })
  );
});

// Handle direct messages from active tabs (e.g., immediate local notification dispatch)
self.addEventListener('message', (event) => {
  if (!event.data) return;

  if (event.data.type === 'SHOW_NOTIFICATION') {
    const { title, options } = event.data;
    event.waitUntil(
      self.registration.showNotification(title || 'Grindr', {
        icon: '/og-logo.png',
        badge: '/apple-touch-icon.png',
        vibrate: [200, 100, 200],
        renotify: true,
        ...options,
      })
    );
  } else if (event.data.type === 'PING') {
    if (event.ports && event.ports[0]) {
      event.ports[0].postMessage({ type: 'PONG', active: true });
    }
  }
});
