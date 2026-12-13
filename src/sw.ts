import { clientsClaim } from 'workbox-core';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { ExpirationPlugin } from 'workbox-expiration';
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  matchPrecache,
  precacheAndRoute,
} from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst, NetworkFirst, StaleWhileRevalidate } from 'workbox-strategies';

interface SwAction {
  action: string;
  title: string;
  type?: string;
  placeholder?: string;
}

interface SwNotificationOptions extends NotificationOptions {
  renotify?: boolean;
  vibrate?: number[];
  timestamp?: number;
  actions?: SwAction[];
}

interface SwExtendableEvent extends Event {
  waitUntil: (f: Promise<unknown>) => void;
}

interface SwNotificationEvent extends SwExtendableEvent {
  notification: Notification;
  action: string;
  reply?: string;
}

interface SwPushEvent extends SwExtendableEvent {
  data: {
    json: () => unknown;
    text: () => string;
  } | null;
}

interface SwPushSubscriptionChangeEvent extends SwExtendableEvent {
  oldSubscription?: PushSubscription;
  newSubscription?: PushSubscription;
}

declare global {
  interface Window {
    __WB_MANIFEST?: Array<{ url: string; revision: string | null }>;
  }
}

interface SwWindowClient {
  url: string;
  focused: boolean;
  visibilityState: DocumentVisibilityState;
  focus: () => Promise<SwWindowClient>;
  postMessage: (message: unknown) => void;
}

interface SwRegistration extends ServiceWorkerRegistration {
  showNotification: (title: string, options?: SwNotificationOptions) => Promise<void>;
  getNotifications: (filter?: NotificationOptions) => Promise<Notification[]>;
}

interface SwGlobalScope {
  __WB_MANIFEST?: Array<{ url: string; revision: string | null }>;
  registration: SwRegistration;
  clients: {
    matchAll: (options?: { type?: string; includeUncontrolled?: boolean }) => Promise<SwWindowClient[]>;
    openWindow?: (url: string) => Promise<SwWindowClient | null>;
  };
  navigator?: Navigator & {
    setAppBadge?: (count?: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  };
  skipWaiting: () => Promise<void>;
  addEventListener: {
    (type: 'push', listener: (event: SwPushEvent) => void): void;
    (type: 'notificationclick', listener: (event: SwNotificationEvent) => void): void;
    (type: 'pushsubscriptionchange', listener: (event: SwPushSubscriptionChangeEvent) => void): void;
    (type: string, listener: EventListenerOrEventListenerObject): void;
  };
}

const sw = globalThis as unknown as SwGlobalScope;

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const output = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    output[i] = rawData.charCodeAt(i);
  }
  return output;
}

// In-memory SW deduplication guard so FCM Cloud Function pushes and Web Push / WS relays
// never produce duplicate notifications for the same messageId.
const recentPushDedupeMap = new Map<string, number>();

function isDuplicatePushKey(key: string): boolean {
  if (!key) return false;
  const now = Date.now();
  for (const [k, ts] of recentPushDedupeMap.entries()) {
    if (now - ts > 5 * 60 * 1000) {
      recentPushDedupeMap.delete(k);
    }
  }
  if (recentPushDedupeMap.has(key)) {
    return true;
  }
  recentPushDedupeMap.set(key, now);
  return false;
}

function normalizeIncomingPushPayload(raw: Record<string, unknown>): Record<string, unknown> {
  const dataBlock =
    raw.data && typeof raw.data === 'object' ? (raw.data as Record<string, unknown>) : {};
  const notifBlock =
    raw.notification && typeof raw.notification === 'object'
      ? (raw.notification as Record<string, unknown>)
      : {};
  return {
    ...dataBlock,
    ...raw,
    ...notifBlock,
  };
}

// CRITICAL: Attach push, notificationclick, and pushsubscriptionchange synchronously at top-level
// so cold-wakeup background push events work reliably even when the app is completely closed.
sw.addEventListener('push', (event: SwPushEvent) => {
  if (!event.data) return;

  let rawPayload: Record<string, unknown> = {};
  try {
    const parsed = event.data.json();
    if (parsed && typeof parsed === 'object') {
      rawPayload = parsed as Record<string, unknown>;
    }
  } catch {
    rawPayload = { body: event.data.text() };
  }

  const payload = normalizeIncomingPushPayload(rawPayload);
  const messageId = typeof payload.messageId === 'string' ? payload.messageId.trim() : '';
  const fcmMessageId = typeof payload.fcmMessageId === 'string' ? payload.fcmMessageId.trim() : '';
  const dedupeKey =
    (typeof payload.dedupeKey === 'string' && payload.dedupeKey.trim()) ||
    (messageId ? `msg:${messageId}` : '') ||
    (fcmMessageId ? `fcm:${fcmMessageId}` : '');

  if (dedupeKey && isDuplicatePushKey(dedupeKey)) {
    return;
  }

  const title =
    (typeof payload.title === 'string' && payload.title.trim()) ||
    (typeof payload.senderName === 'string' && payload.senderName.trim()) ||
    'LoopLy';
  const body =
    (typeof payload.body === 'string' && payload.body.trim()) ||
    'New message received';
  const chatId = typeof payload.chatId === 'string' ? payload.chatId : '';
  const isCall = payload.isCall === true || payload.isCall === '1' || payload.type === 'incoming_call';
  const isTest = payload.isTest === true || payload.isTest === '1';
  const isAppUpdate = payload.isAppUpdate === true || payload.isAppUpdate === '1';
  const targetVersion = typeof payload.targetVersion === 'string' ? payload.targetVersion : '';
  const releaseNote = typeof payload.releaseNote === 'string' ? payload.releaseNote : '';
  const rawTimestamp =
    typeof payload.timestamp === 'number'
      ? payload.timestamp
      : typeof payload.timestamp === 'string'
      ? Number(payload.timestamp)
      : Date.now();
  const notifTimestamp = Number.isFinite(rawTimestamp) && rawTimestamp > 0 ? rawTimestamp : Date.now();
  const icon =
    typeof payload.icon === 'string' && /^https?:\/\//i.test(payload.icon)
      ? payload.icon
      : '/pwa-192x192.png';

  event.waitUntil(
    sw.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clientList) => {
      const hasFocusedVisibleClient = clientList.some(
        (client) => client.focused && client.visibilityState === 'visible'
      );

      for (const client of clientList) {
        try {
          client.postMessage({ type: 'PUSH_RECEIVED', payload });
        } catch {
          // Ignore closing window client
        }
      }

      if (hasFocusedVisibleClient && !isTest) {
        return;
      }

      const actions: SwAction[] = isAppUpdate
        ? [
            { action: 'update-now', title: 'Update Now' },
            { action: 'dismiss', title: 'Later' },
          ]
        : isCall
        ? [
            { action: 'answer', title: 'Answer' },
            { action: 'dismiss', title: 'Dismiss' },
          ]
        : [
            { action: 'reply', type: 'text', title: 'Reply', placeholder: 'Type a reply...' },
            { action: 'mark-read', title: 'Mark read' },
          ];

      const simpleActions: SwAction[] = isAppUpdate
        ? [
            { action: 'update-now', title: 'Update Now' },
            { action: 'dismiss', title: 'Later' },
          ]
        : isCall
        ? [
            { action: 'answer', title: 'Answer' },
            { action: 'dismiss', title: 'Dismiss' },
          ]
        : [
            { action: 'open', title: 'Reply' },
            { action: 'mark-read', title: 'Mark read' },
          ];

      const tag = isAppUpdate
        ? 'looply-app-update'
        : isTest
        ? 'looply-push-test'
        : isCall
        ? `looply-call-${chatId || 'ring'}`
        : messageId
        ? `looply-msg-${messageId}`
        : `looply-chat-${chatId || 'msg'}`;

      const options: SwNotificationOptions = {
        body,
        icon,
        badge: '/pwa-192x192.png',
        tag,
        renotify: true,
        requireInteraction: isCall || isAppUpdate,
        silent: false,
        vibrate: isCall ? [320, 120, 320, 120, 320] : [130, 65, 130],
        timestamp: notifTimestamp,
        actions,
        data: {
          chatId,
          messageId,
          dedupeKey,
          isCall,
          isAppUpdate,
          targetVersion,
          releaseNote,
          senderName: (typeof payload.senderName === 'string' && payload.senderName) || title,
          url: chatId ? `/?chat=${encodeURIComponent(chatId)}` : '/',
        },
      };

      try {
        await sw.registration.showNotification(title, options);
      } catch {
        // Fallback without inline text input for Android/browsers that reject action.type === 'text'
        const simpleOptions: SwNotificationOptions = {
          body,
          icon,
          badge: '/pwa-192x192.png',
          tag: options.tag,
          renotify: true,
          requireInteraction: isCall,
          silent: false,
          vibrate: options.vibrate,
          timestamp: options.timestamp,
          actions: isTest ? undefined : simpleActions,
          data: options.data,
        };
        try {
          await sw.registration.showNotification(title, simpleOptions);
        } catch {
          await sw.registration.showNotification(title, {
            body,
            icon: '/pwa-192x192.png',
            badge: '/pwa-192x192.png',
            tag: options.tag,
            renotify: true,
            data: options.data,
          });
        }
      }

      try {
        if (sw.navigator && typeof sw.navigator.setAppBadge === 'function') {
          const activeNotifs = await sw.registration.getNotifications();
          await sw.navigator.setAppBadge(Math.max(1, activeNotifs.length));
        }
      } catch {
        // App Badging API unsupported
      }
    })
  );
});

sw.addEventListener('notificationclick', (event: SwNotificationEvent) => {
  event.notification.close();
  const action = event.action || '';
  if (action === 'dismiss') return;

  const data = (event.notification.data || {}) as {
    chatId?: string;
    isAppUpdate?: boolean;
    targetVersion?: string;
    releaseNote?: string;
  };
  const chatId = typeof data.chatId === 'string' ? data.chatId : '';
  const replyText = typeof event.reply === 'string' ? event.reply.trim() : '';

  if (data.isAppUpdate || action === 'update-now') {
    event.waitUntil(
      sw.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
        for (const client of clientList) {
          if ('focus' in client) {
            return client.focus().then((focusedClient) => {
              const target = focusedClient || client;
              target.postMessage({
                type: 'OPEN_APP_UPDATE_SYNC',
                version: data.targetVersion || '',
                releaseNote: data.releaseNote || '',
              });
              return target;
            });
          }
        }
        if (sw.clients.openWindow) {
          return sw.clients.openWindow('/?syncUpdate=1');
        }
      })
    );
    return;
  }

  if (action === 'mark-read') {
    event.waitUntil(
      Promise.all([
        sw.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
          for (const client of clientList) {
            if (chatId) {
              client.postMessage({ type: 'MARK_CHAT_READ', chatId });
            }
          }
        }),
        sw.registration.getNotifications().then((notifs) => {
          if (notifs.length === 0 && sw.navigator && typeof sw.navigator.clearAppBadge === 'function') {
            return sw.navigator.clearAppBadge().catch(() => {});
          }
        }),
      ])
    );
    return;
  }

  if (action === 'reply' && replyText && chatId) {
    event.waitUntil(
      sw.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
        if (clientList.length > 0) {
          const target = clientList[0];
          target.postMessage({ type: 'QUICK_REPLY', chatId, replyText });
          if ('focus' in target) {
            return target.focus().catch(() => target);
          }
          return target;
        }
        if (sw.clients.openWindow) {
          const targetUrl = `/?chat=${encodeURIComponent(chatId)}&quickReply=${encodeURIComponent(replyText)}`;
          return sw.clients.openWindow(targetUrl);
        }
      })
    );
    return;
  }

  event.waitUntil(
    sw.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          return client.focus().then((focusedClient) => {
            const target = focusedClient || client;
            if (chatId) {
              target.postMessage({ type: 'OPEN_CHAT', chatId });
            }
            return target;
          });
        }
      }
      if (sw.clients.openWindow) {
        const targetUrl = chatId ? `/?chat=${encodeURIComponent(chatId)}` : '/';
        return sw.clients.openWindow(targetUrl);
      }
    })
  );
});

sw.addEventListener('pushsubscriptionchange', (event: SwPushSubscriptionChangeEvent) => {
  event.waitUntil(
    (async () => {
      try {
        let nextSub = event.newSubscription || null;
        if (!nextSub) {
          let appKey: ArrayBuffer | Uint8Array | null =
            (event.oldSubscription?.options?.applicationServerKey as ArrayBuffer | null) || null;
          if (!appKey) {
            const keyRes = await fetch('/api/push/vapid-public-key', { cache: 'no-store' });
            if (keyRes.ok) {
              const keyJson = (await keyRes.json()) as { configured?: boolean; publicKey?: string };
              if (keyJson.configured && keyJson.publicKey) {
                appKey = urlBase64ToUint8Array(keyJson.publicKey);
              }
            }
          }
          if (appKey) {
            nextSub = await sw.registration.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: appKey as BufferSource,
            });
          }
        }
        if (nextSub) {
          const clientList = await sw.clients.matchAll({ type: 'window', includeUncontrolled: true });
          const subJson = nextSub.toJSON();
          for (const client of clientList) {
            client.postMessage({ type: 'PUSH_SUB_CHANGED', subscription: subJson });
          }
        }
      } catch {
        // Subscription refresh will retry on next foreground sync
      }
    })()
  );
});

sw.addEventListener('message', (event: Event) => {
  const msgEvent = event as MessageEvent<{ type?: string }>;
  if (msgEvent.data && msgEvent.data.type === 'SKIP_WAITING') {
    void sw.skipWaiting();
  }
});

// Immediately activate new service workers so push handlers stay current
void sw.skipWaiting();
clientsClaim();
cleanupOutdatedCaches();

const rawManifest = self.__WB_MANIFEST;
const wbManifest = Array.isArray(rawManifest) ? rawManifest : [];
precacheAndRoute(wbManifest);

const indexEntry = wbManifest.find(
  (entry) => entry.url === '/index.html' || entry.url === 'index.html'
);

const runtimePagesStrategy = new NetworkFirst({
  cacheName: 'looply-pages-v1',
  networkTimeoutSeconds: 2.5,
  plugins: [
    new CacheableResponsePlugin({
      statuses: [0, 200],
    }),
    new ExpirationPlugin({
      maxEntries: 15,
      maxAgeSeconds: 60 * 60 * 24 * 30,
    }),
  ],
});

// Warm root shell into runtime cache on install so even dev-sw reloads offline
sw.addEventListener('install', (event: Event) => {
  const extEvent = event as SwExtendableEvent;
  extEvent.waitUntil(
    caches
      .open('looply-pages-v1')
      .then((cache) =>
        Promise.allSettled([cache.add('/'), cache.add('/index.html'), cache.add('/icon.svg')])
      )
      .catch(() => {})
  );
});

const precachedNavHandler = indexEntry ? createHandlerBoundToURL(indexEntry.url) : null;

registerRoute(
  new NavigationRoute(
    async (options) => {
      if (precachedNavHandler) {
        try {
          return await precachedNavHandler(options);
        } catch {
          const direct =
            (await matchPrecache(indexEntry!.url)) ||
            (await caches.match('/index.html')) ||
            (await caches.match('/'));
          if (direct) return direct;
        }
      }
      try {
        const res = await runtimePagesStrategy.handle(options);
        if (res) return res;
      } catch {
        // Fallback below
      }
      return (
        (await caches.match('/index.html')) ||
        (await caches.match('/')) ||
        Response.error()
      );
    },
    {
      denylist: [/^\/api\//, /^\/ws\//, /^\/downloads\//, /^\/\.netlify\//, /^\/firebase-messaging-sw\.js$/],
    }
  )
);

registerRoute(
  ({ request, url }) =>
    url.origin === self.location.origin &&
    (request.destination === 'script' ||
      request.destination === 'style' ||
      request.destination === 'worker' ||
      request.destination === 'manifest') &&
    !url.pathname.startsWith('/api/') &&
    !url.pathname.startsWith('/ws/') &&
    !url.pathname.startsWith('/downloads/') &&
    url.pathname !== '/sw.js' &&
    url.pathname !== '/dev-sw.js' &&
    url.pathname !== '/firebase-messaging-sw.js',
  new StaleWhileRevalidate({
    cacheName: 'looply-assets-v1',
    plugins: [
      new CacheableResponsePlugin({
        statuses: [0, 200],
      }),
      new ExpirationPlugin({
        maxEntries: 140,
        maxAgeSeconds: 60 * 60 * 24 * 30,
      }),
    ],
  })
);

registerRoute(
  ({ request, url }) =>
    url.origin === self.location.origin &&
    request.destination === 'image' &&
    !url.pathname.startsWith('/api/') &&
    !url.pathname.startsWith('/downloads/'),
  new StaleWhileRevalidate({
    cacheName: 'looply-images-v1',
    plugins: [
      new CacheableResponsePlugin({
        statuses: [0, 200],
      }),
      new ExpirationPlugin({
        maxEntries: 80,
        maxAgeSeconds: 60 * 60 * 24 * 30,
      }),
    ],
  })
);

registerRoute(
  ({ url }) => url.origin === 'https://fonts.googleapis.com',
  new StaleWhileRevalidate({
    cacheName: 'google-fonts-stylesheets',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 10,
        maxAgeSeconds: 60 * 60 * 24 * 30,
      }),
    ],
  })
);

registerRoute(
  ({ url }) => url.origin === 'https://fonts.gstatic.com',
  new CacheFirst({
    cacheName: 'google-fonts-webfonts',
    plugins: [
      new CacheableResponsePlugin({
        statuses: [0, 200],
      }),
      new ExpirationPlugin({
        maxEntries: 30,
        maxAgeSeconds: 60 * 60 * 24 * 365,
      }),
    ],
  })
);
