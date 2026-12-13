import { User } from 'firebase/auth';
import { getApiBaseUrl } from './firebase';
import { isSoundEnabled, playIncomingTone, registerServiceWorker, showBackgroundNotification } from './sound';
import { getRunningAppVersion } from './versionSync';
import { getNativeOtaInfo, isNativeApkRuntime } from './wifiLan';

const VAPID_KEY_STORAGE = 'kl_vapid_pub_v1';

export interface PushNotificationPayload {
  title: string;
  body: string;
  chatId: string;
  messageId?: string;
  dedupeKey?: string;
  senderUid?: string;
  senderName?: string;
  icon?: string;
  isCall?: boolean;
  isAppUpdate?: boolean;
  targetVersion?: string;
  releaseNote?: string;
  callMode?: 'audio' | 'video';
  timestamp?: number;
}

function resolvePushApiBase(): string {
  const configured = getApiBaseUrl();
  if (configured) return configured;
  if (typeof window !== 'undefined') {
    const ota = getNativeOtaInfo();
    if (ota.isNativeApk && ota.syncUrl && /^https?:\/\//i.test(ota.syncUrl)) {
      return ota.syncUrl.replace(/\/+$/, '');
    }
  }
  return '';
}

function resolvePushWsUrl(): string {
  const base = resolvePushApiBase();
  if (base) {
    return `${base.replace(/^http/i, 'ws')}/ws/push`;
  }
  if (typeof window === 'undefined') return '';
  if (window.location.hostname.endsWith('.netlify.app')) {
    return '';
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws/push`;
}

function isJsonContentType(res: Response): boolean {
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  return ct.includes('application/json') || ct.includes('+json');
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function areKeysEqual(existingKey: ArrayBuffer | null | undefined, expected: Uint8Array): boolean {
  if (!existingKey) return false;
  const current = new Uint8Array(existingKey);
  if (current.length !== expected.length) return false;
  for (let i = 0; i < current.length; i += 1) {
    if (current[i] !== expected[i]) return false;
  }
  return true;
}

export function isWebPushSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

export interface PushSubscriptionDetails {
  endpoint: string;
  p256dh: string;
  auth: string;
  platform: string;
}

export function detectPushPlatform(): string {
  if (typeof window === 'undefined') return 'web-browser';
  if (isNativeApkRuntime()) return 'android-apk';
  if (window.matchMedia?.('(display-mode: standalone)').matches) return 'pwa-standalone';
  return 'web-browser';
}

export async function syncDirectPushSubscriptionObject(
  user: User | null,
  subscription: PushSubscriptionJSON
): Promise<{
  ok: boolean;
  deviceCount: number;
  details: PushSubscriptionDetails | null;
}> {
  if (!user) return { ok: false, deviceCount: 0, details: null };
  const endpoint = typeof subscription.endpoint === 'string' ? subscription.endpoint.trim() : '';
  const p256dh = typeof subscription.keys?.p256dh === 'string' ? subscription.keys.p256dh.trim() : '';
  const auth = typeof subscription.keys?.auth === 'string' ? subscription.keys.auth.trim() : '';
  if (!endpoint || !p256dh || !auth) {
    return { ok: false, deviceCount: 0, details: null };
  }

  const platform = detectPushPlatform();
  const appVersion = getRunningAppVersion();
  try {
    const apiBase = resolvePushApiBase();
    const idToken = await user.getIdToken();
    const regRes = await fetch(`${apiBase}/api/push/register`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        subscription,
        platform,
        appVersion,
      }),
    });

    if (!regRes.ok || !isJsonContentType(regRes)) {
      console.warn('[LoopLy Push] /api/push/register unexpected response:', regRes.status, regRes.headers.get('content-type'));
      return { ok: false, deviceCount: 0, details: null };
    }
    const regJson = (await regRes.json().catch(() => ({}))) as {
      ok?: boolean;
      deviceCount?: number;
    };
    return {
      ok: Boolean(regJson.ok),
      deviceCount: typeof regJson.deviceCount === 'number' ? regJson.deviceCount : 1,
      details: { endpoint, p256dh, auth, platform },
    };
  } catch (err) {
    console.warn('[LoopLy Push] /api/push/register failed:', err);
    return { ok: false, deviceCount: 0, details: null };
  }
}

export async function syncPushSubscriptionWithServer(user: User | null): Promise<{
  ok: boolean;
  deviceCount: number;
  details: PushSubscriptionDetails | null;
}> {
  if (!user || !isWebPushSupported()) {
    return { ok: false, deviceCount: 0, details: null };
  }
  if (Notification.permission !== 'granted') {
    return { ok: false, deviceCount: 0, details: null };
  }

  try {
    const apiBase = resolvePushApiBase();
    const keyRes = await fetch(`${apiBase}/api/push/vapid-public-key`, {
      cache: 'no-store',
    });
    if (!keyRes.ok || !isJsonContentType(keyRes)) {
      console.warn(
        '[LoopLy Push] /api/push/vapid-public-key invalid response:',
        keyRes.status,
        keyRes.headers.get('content-type')
      );
      return { ok: false, deviceCount: 0, details: null };
    }
    const keyJson = (await keyRes.json()) as {
      configured?: boolean;
      publicKey?: string;
      missingEnv?: string[];
    };
    if (!keyJson.configured || !keyJson.publicKey) {
      console.warn('[LoopLy Push] Server Web Push VAPID keys not configured:', keyJson.missingEnv || []);
      return { ok: false, deviceCount: 0, details: null };
    }

    let reg = await registerServiceWorker();
    if (!reg?.active && 'serviceWorker' in navigator) {
      reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<ServiceWorkerRegistration | null>((resolve) =>
          window.setTimeout(() => resolve(reg), 4500)
        ),
      ]);
    }
    if (!reg?.pushManager) {
      console.warn('[LoopLy Push] No PushManager on primary /sw.js Service Worker registration.');
      return { ok: false, deviceCount: 0, details: null };
    }

    const prevVapid = localStorage.getItem(VAPID_KEY_STORAGE) || '';
    const appServerKey = urlBase64ToUint8Array(keyJson.publicKey);
    let sub = await reg.pushManager.getSubscription();
    if (
      sub &&
      ((prevVapid && prevVapid !== keyJson.publicKey) ||
        !areKeysEqual(sub.options?.applicationServerKey, appServerKey))
    ) {
      await sub.unsubscribe().catch(() => {});
      sub = null;
    }

    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: appServerKey.buffer as ArrayBuffer,
      });
    }

    localStorage.setItem(VAPID_KEY_STORAGE, keyJson.publicKey);
    return await syncDirectPushSubscriptionObject(user, sub.toJSON());
  } catch (err) {
    console.warn('[LoopLy Push] Web Push subscription sync failed:', err);
    return { ok: false, deviceCount: 0, details: null };
  }
}

export async function sendServerTestPush(user: User | null): Promise<{
  ok: boolean;
  sentCount: number;
  deviceCount: number;
  error?: string;
}> {
  if (!user) return { ok: false, sentCount: 0, deviceCount: 0, error: 'Not signed in' };
  try {
    const apiBase = resolvePushApiBase();
    const idToken = await user.getIdToken();
    let activeSubscription: PushSubscriptionJSON | undefined;
    if (isWebPushSupported()) {
      const reg = await navigator.serviceWorker.getRegistration('/').catch(() => undefined);
      const sub = await reg?.pushManager?.getSubscription().catch(() => null);
      if (sub) activeSubscription = sub.toJSON();
    }

    const res = await fetch(`${apiBase}/api/push/test`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(activeSubscription ? { subscription: activeSubscription } : {}),
    });
    if (!isJsonContentType(res)) {
      return {
        ok: false,
        sentCount: 0,
        deviceCount: 0,
        error: 'Push API returned HTML instead of JSON (check Netlify Functions).',
      };
    }
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      sentCount?: number;
      deviceCount?: number;
      error?: string;
    };
    return {
      ok: Boolean(json.ok),
      sentCount: json.sentCount || 0,
      deviceCount: json.deviceCount || 0,
      error: json.error,
    };
  } catch (err) {
    return {
      ok: false,
      sentCount: 0,
      deviceCount: 0,
      error: (err as Error)?.message || 'Network error',
    };
  }
}

export async function unregisterPushSubscriptionOnSignOut(user: User | null): Promise<void> {
  if (!user) return;
  try {
    const apiBase = resolvePushApiBase();
    const idToken = await user.getIdToken();
    let endpoint = '';
    if (isWebPushSupported()) {
      const reg = await navigator.serviceWorker.getRegistration('/').catch(() => undefined);
      const sub = await reg?.pushManager?.getSubscription().catch(() => null);
      if (sub?.endpoint) {
        endpoint = sub.endpoint;
      }
    }
    await fetch(`${apiBase}/api/push/unregister`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ endpoint }),
    });
  } catch {
    // Non-blocking cleanup
  }
}

export function buildPushMessagePreview(params: {
  text?: string;
  attachmentType?: 'none' | 'image' | 'file';
  attachmentMime?: string;
  attachmentName?: string;
}): string {
  const cleanText = (params.text || '').trim();
  if (params.attachmentType === 'image') {
    return cleanText ? `📷 ${cleanText}` : '📷 Photo';
  }
  if (params.attachmentType === 'file') {
    const mime = (params.attachmentMime || '').toLowerCase();
    const name = (params.attachmentName || '').trim();
    if (mime.startsWith('audio/') || /^voice/i.test(name)) {
      return '🎤 Voice message';
    }
    return name ? `📎 ${name}` : '📎 Attachment';
  }
  return cleanText.slice(0, 180) || 'New message';
}

export async function dispatchDevicePushNotification(params: {
  user: User;
  chatId: string;
  messageId?: string;
  recipientUids: string[];
  senderName: string;
  senderPhoto?: string;
  messagePreview: string;
  isCall?: boolean;
  callMode?: 'audio' | 'video';
}): Promise<{ deliveredCount: number; webPushCount: number; fcmCount: number; wsCount: number }> {
  if (!params.recipientUids.length) {
    return { deliveredCount: 0, webPushCount: 0, fcmCount: 0, wsCount: 0 };
  }
  try {
    const apiBase = resolvePushApiBase();
    const idToken = await params.user.getIdToken();
    const res = await fetch(`${apiBase}/api/push/notify`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        chatId: params.chatId,
        messageId: params.messageId || '',
        recipientUids: params.recipientUids,
        senderName: params.senderName,
        senderPhoto: params.senderPhoto || '',
        messagePreview: params.messagePreview,
        isCall: Boolean(params.isCall),
        callMode: params.callMode || 'audio',
      }),
    });
    if (!res.ok || !isJsonContentType(res)) {
      console.warn(
        '[LoopLy Push] /api/push/notify failed:',
        res.status,
        res.headers.get('content-type')
      );
      return { deliveredCount: 0, webPushCount: 0, fcmCount: 0, wsCount: 0 };
    }
    const json = (await res.json().catch(() => ({}))) as {
      deliveredCount?: number;
      webPushCount?: number;
      fcmCount?: number;
      wsCount?: number;
      warnings?: string[];
    };
    if (Array.isArray(json.warnings) && json.warnings.length > 0) {
      console.warn('[LoopLy Push] Server push warnings:', json.warnings);
    }
    return {
      deliveredCount: json.deliveredCount || 0,
      webPushCount: json.webPushCount || 0,
      fcmCount: json.fcmCount || 0,
      wsCount: json.wsCount || 0,
    };
  } catch (err) {
    console.warn('[LoopLy Push] /api/push/notify request error:', err);
    return { deliveredCount: 0, webPushCount: 0, fcmCount: 0, wsCount: 0 };
  }
}

export function startPushSocketListener(params: {
  user: User;
  shouldNotifyInBackground: (payload: PushNotificationPayload) => boolean;
  onForegroundPush?: (payload: PushNotificationPayload) => void;
  onBackgroundPush?: (payload: PushNotificationPayload) => void;
  onAppUpdateAvailable?: (info: { version: string; releaseNote?: string; updatedAt?: number }) => void;
}): () => void {
  if (typeof window === 'undefined' || typeof WebSocket === 'undefined') {
    return () => {};
  }

  const wsUrl = resolvePushWsUrl();
  if (!wsUrl) {
    return () => {};
  }

  let closed = false;
  let ws: WebSocket | null = null;
  let reconnectTimer: number | null = null;
  let attempt = 0;

  const connect = async () => {
    if (closed) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      reconnectTimer = window.setTimeout(() => void connect(), 5000);
      return;
    }

    try {
      const idToken = await params.user.getIdToken();
      if (closed) return;
      const sock = new WebSocket(wsUrl);
      ws = sock;

      sock.onopen = () => {
        attempt = 0;
        if (closed) {
          sock.close();
          return;
        }
        sock.send(
          JSON.stringify({
            type: 'auth',
            idToken,
            appVersion: getRunningAppVersion(),
          })
        );
      };

      sock.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as {
            type?: string;
            payload?: PushNotificationPayload;
            version?: string;
            releaseNote?: string;
            updatedAt?: number;
          };
          if (msg.type === 'app-update' && msg.version) {
            params.onAppUpdateAvailable?.({
              version: msg.version,
              releaseNote: msg.releaseNote || '',
              updatedAt: msg.updatedAt,
            });
            return;
          }
          if (msg.type === 'push' && msg.payload) {
            const payload = msg.payload;
            if (payload.isAppUpdate && payload.targetVersion) {
              params.onAppUpdateAvailable?.({
                version: payload.targetVersion,
                releaseNote: payload.releaseNote || '',
                updatedAt: payload.timestamp,
              });
            }
            if (document.hidden || !document.hasFocus()) {
              params.onBackgroundPush?.(payload);
              if (params.shouldNotifyInBackground(payload)) {
                if (isSoundEnabled()) {
                  void playIncomingTone();
                }
                void showBackgroundNotification({
                  title: payload.title || payload.senderName || 'LoopLy',
                  body: payload.body || 'New message',
                  chatId: payload.chatId || '',
                  messageId: payload.messageId,
                  dedupeKey: payload.dedupeKey,
                  senderName: payload.senderName || payload.title,
                  icon: payload.icon,
                  isCall: payload.isCall,
                });
              }
            } else {
              params.onForegroundPush?.(payload);
            }
          }
        } catch {
          // Ignore malformed WS packet
        }
      };

      sock.onclose = () => {
        if (closed) return;
        attempt = Math.min(attempt + 1, 6);
        const delayMs = Math.min(25_000, 2000 * attempt);
        reconnectTimer = window.setTimeout(() => void connect(), delayMs);
      };

      sock.onerror = () => {
        // Closed handler triggers reconnect
      };
    } catch {
      if (!closed) {
        reconnectTimer = window.setTimeout(() => void connect(), 5000);
      }
    }
  };

  const handleOnline = () => {
    if (!closed && (!ws || ws.readyState === WebSocket.CLOSED)) {
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      void connect();
    }
  };

  window.addEventListener('online', handleOnline);
  void connect();

  return () => {
    closed = true;
    window.removeEventListener('online', handleOnline);
    if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
    try {
      ws?.close();
    } catch {
      // Ignore close error
    }
    ws = null;
  };
}
