const NOTIFICATION_TITLE = 'Kerodi';
const NOTIFICATION_ICON = '/icons/icon-192.png';

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

function readPushPayload(event) {
  if (!event.data) return {};
  try {
    return event.data.json();
  } catch {
    return { body: event.data.text() };
  }
}

self.addEventListener('push', (event) => {
  const payload = readPushPayload(event);
  const title = payload.title ?? NOTIFICATION_TITLE;
  const body = payload.body ?? '';
  const data = payload.data ?? {};

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: NOTIFICATION_ICON,
      badge: NOTIFICATION_ICON,
      sound: 'default',
      tag: data.routeId ? `kerodi-route-${data.routeId}` : 'kerodi-freerider',
      data,
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = new URL('/freerider', self.location.origin).href;

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of windows) {
        if ('navigate' in client) {
          await client.navigate(targetUrl);
          client.postMessage({ type: 'kerodi-notification-click' });
          return client.focus();
        }
      }
      return self.clients.openWindow(targetUrl);
    })(),
  );
});
