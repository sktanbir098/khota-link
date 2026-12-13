/* Dedicated Firebase Cloud Messaging Service Worker (isolated scope: /firebase-cloud-messaging-push-scope) */
importScripts('https://www.gstatic.com/firebasejs/11.10.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/11.10.0/firebase-messaging-compat.js');

const firebaseConfig = {
  projectId: 'khota-link-b3ac7',
  appId: '1:693711034390:web:476c535bb96ec004ccfd37',
  messagingSenderId: '693711034390',
};

if (!firebase.apps.length) {
  firebase.initializeApp(firebaseConfig);
}

const messaging = firebase.messaging();
const seenFallbackKeys = new Map();

function isDup(key) {
  if (!key) return false;
  const now = Date.now();
  for (const [k, ts] of seenFallbackKeys.entries()) {
    if (now - ts > 300000) seenFallbackKeys.delete(k);
  }
  if (seenFallbackKeys.has(key)) return true;
  seenFallbackKeys.set(key, now);
  return false;
}

messaging.onBackgroundMessage(async (payload) => {
  const data = payload.data || {};
  const notif = payload.notification || {};
  const messageId = (data.messageId || '').trim();
  const dedupeKey = (data.dedupeKey || (messageId ? 'msg:' + messageId : '')).trim();
  if (dedupeKey && isDup(dedupeKey)) return;

  const title = notif.title || data.title || data.senderName || 'LoopLy';
  const body = notif.body || data.body || 'New message received';
  const chatId = (data.chatId || '').trim();
  const isCall = data.isCall === '1' || data.type === 'incoming_call';
  const icon =
    typeof data.icon === 'string' && /^https?:\/\//i.test(data.icon)
      ? data.icon
      : '/pwa-192x192.png';

  const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  let hasFocusedVisibleClient = false;
  for (const client of clients) {
    if (client.visibilityState === 'visible' && client.focused) {
      hasFocusedVisibleClient = true;
    }
    try {
      client.postMessage({
        type: 'PUSH_RECEIVED',
        payload: {
          title,
          body,
          chatId,
          messageId,
          dedupeKey,
          isCall,
        },
      });
    } catch {
      // Ignore postMessage failure
    }
  }

  if (hasFocusedVisibleClient && !isCall) {
    return;
  }

  return self.registration.showNotification(title, {
    body,
    icon,
    badge: '/pwa-192x192.png',
    tag: isCall
      ? 'looply-call-' + (chatId || 'ring')
      : messageId
      ? 'looply-msg-' + messageId
      : 'looply-chat-' + (chatId || 'msg'),
    renotify: true,
    requireInteraction: isCall,
    data: {
      chatId,
      url: chatId ? '/?chat=' + encodeURIComponent(chatId) : '/',
    },
  });
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const targetUrl = data.url || (data.chatId ? '/?chat=' + encodeURIComponent(data.chatId) : '/');
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if ('focus' in client) {
          return client.focus().then((focused) => {
            if (data.chatId) {
              (focused || client).postMessage({ type: 'OPEN_CHAT', chatId: data.chatId });
            }
            return focused;
          });
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
