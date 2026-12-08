import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  deleteToken,
  getMessaging,
  getToken,
  isSupported,
  MessagePayload,
  Messaging,
  onMessage,
} from 'firebase/messaging';
import { app, db, getApiBaseUrl } from './firebase';
import { LIMITS } from '../types/chat';
import { registerServiceWorker } from './sound';
import { getRunningAppVersion } from './versionSync';
import { getLoopLyBridge, getNativeOtaInfo, isNativeApkRuntime } from './wifiLan';

const FCM_DEVICE_ID_KEY = 'kl_push_device_id_v1';
const FCM_LAST_TOKEN_KEY = 'kl_fcm_last_token_v1';
const FCM_VAPID_CACHE_KEY = 'kl_fcm_vapid_key_v1';

let cachedMessaging: Messaging | null = null;
let cachedSupportCheck: Promise<boolean> | null = null;

export interface FcmSyncResult {
  ok: boolean;
  configured: boolean;
  token: string;
  platform: string;
  reason?: 'unsupported' | 'permission-denied' | 'missing-vapid-key' | 'no-sw' | 'error';
}

export interface FcmForegroundMessage {
  messageId: string;
  dedupeKey: string;
  chatId: string;
  title: string;
  body: string;
  senderUid: string;
  senderName: string;
  icon: string;
  isCall: boolean;
  callMode: 'audio' | 'video';
  timestamp: number;
}

function getOrCreateFcmDeviceId(): string {
  if (typeof window === 'undefined') return 'web_default';
  try {
    const existing = localStorage.getItem(FCM_DEVICE_ID_KEY) || '';
    if (existing && /^[a-zA-Z0-9_-]{4,24}$/.test(existing)) {
      return existing;
    }
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let suffix = '';
    for (let i = 0; i < 8; i += 1) {
      suffix += chars[Math.floor(Math.random() * chars.length)];
    }
    const created = `d_${suffix}`;
    localStorage.setItem(FCM_DEVICE_ID_KEY, created);
    return created;
  } catch {
    return 'web_default';
  }
}

export function detectFcmPlatform(): string {
  if (typeof window === 'undefined') return 'web-browser';
  if (isNativeApkRuntime()) return 'android-apk';
  if (window.matchMedia?.('(display-mode: standalone)').matches) return 'pwa-standalone';
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  if (/iphone|ipad|ipod/i.test(ua)) return 'ios-web';
  if (/android/i.test(ua)) return 'android-web';
  return 'web-browser';
}

function resolveFcmApiBase(): string {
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

export async function resolveFirebaseVapidKey(): Promise<string> {
  const buildEnvKey = (import.meta.env.VITE_FIREBASE_VAPID_KEY || '').trim();
  if (buildEnvKey.length >= 40) {
    try {
      localStorage.setItem(FCM_VAPID_CACHE_KEY, buildEnvKey);
    } catch {
      // Ignore storage error
    }
    return buildEnvKey;
  }

  try {
    const apiBase = resolveFcmApiBase();
    const res = await fetch(`${apiBase}/api/push/fcm-config`, { cache: 'no-store' });
    if (res.ok) {
      const json = (await res.json()) as { configured?: boolean; vapidKey?: string };
      const serverKey = typeof json.vapidKey === 'string' ? json.vapidKey.trim() : '';
      if (json.configured && serverKey.length >= 40) {
        try {
          localStorage.setItem(FCM_VAPID_CACHE_KEY, serverKey);
        } catch {
          // Ignore storage error
        }
        return serverKey;
      }
    }
  } catch {
    // Offline or server unavailable; fall back to cached key
  }

  try {
    return (localStorage.getItem(FCM_VAPID_CACHE_KEY) || '').trim();
  } catch {
    return '';
  }
}

async function getSupportedMessaging(): Promise<Messaging | null> {
  if (typeof window === 'undefined' || isNativeApkRuntime()) return null;
  if (!cachedSupportCheck) {
    cachedSupportCheck = isSupported().catch(() => false);
  }
  const supported = await cachedSupportCheck;
  if (!supported) return null;
  if (!cachedMessaging) {
    cachedMessaging = getMessaging(app);
  }
  return cachedMessaging;
}

function sanitizeMutedIds(ids: string[]): string[] {
  return Array.from(
    new Set(
      ids.filter((id) => typeof id === 'string' && id.length > 0 && LIMITS.ID_PATTERN.test(id))
    )
  ).slice(0, LIMITS.MUTED_CHATS_MAX);
}

async function persistFcmTokenToFirestore(params: {
  uid: string;
  token: string;
  platform: string;
  enabled: boolean;
  mutedChatIds: string[];
}): Promise<void> {
  const cleanUid = params.uid.trim();
  const cleanToken = params.token.trim();
  if (!cleanUid || !LIMITS.ID_PATTERN.test(cleanUid)) return;
  if (cleanToken.length < 20 || cleanToken.length > LIMITS.FCM_TOKEN_MAX) return;

  const deviceId = getOrCreateFcmDeviceId().slice(0, LIMITS.DEVICE_ID_MAX);
  const tokenId = `${cleanUid}_${deviceId}`.slice(0, LIMITS.ID_MAX);
  if (!LIMITS.ID_PATTERN.test(tokenId)) return;

  const cleanPlatform = params.platform.trim().slice(0, 40) || 'web-browser';
  const cleanAppVersion = getRunningAppVersion().slice(0, LIMITS.APP_VERSION_MAX);
  const cleanMuted = sanitizeMutedIds(params.mutedChatIds);

  const tokenRef = doc(db, 'users', cleanUid, 'fcm_tokens', tokenId);
  const existing = await getDoc(tokenRef).catch(() => null);

  if (existing && existing.exists()) {
    const prev = existing.data() as {
      token?: string;
      platform?: string;
      enabled?: boolean;
      mutedChatIds?: string[];
      appVersion?: string;
    };
    const prevMuted = Array.isArray(prev.mutedChatIds) ? prev.mutedChatIds : [];
    const mutedSame =
      prevMuted.length === cleanMuted.length &&
      prevMuted.every((id, i) => id === cleanMuted[i]);
    if (
      prev.token === cleanToken &&
      prev.platform === cleanPlatform &&
      prev.enabled === params.enabled &&
      prev.appVersion === cleanAppVersion &&
      mutedSame
    ) {
      return;
    }

    await updateDoc(tokenRef, {
      token: cleanToken,
      platform: cleanPlatform,
      enabled: params.enabled,
      mutedChatIds: cleanMuted,
      appVersion: cleanAppVersion,
      updatedAt: serverTimestamp(),
    });
  } else {
    await setDoc(tokenRef, {
      id: tokenId,
      uid: cleanUid,
      token: cleanToken,
      deviceId,
      platform: cleanPlatform,
      enabled: params.enabled,
      mutedChatIds: cleanMuted,
      appVersion: cleanAppVersion,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    localStorage.setItem(FCM_LAST_TOKEN_KEY, `${cleanUid}:${cleanToken}`);
  } catch {
    // Ignore storage failures
  }
}

/**
 * Registers or refreshes this device's FCM token in Firestore `/users/{uid}/fcm_tokens/{tokenId}`.
 * Supports Web/PWA via Firebase Messaging + Service Worker and native Android via LoopLyAndroid bridge.
 */
export async function syncFcmDeviceToken(params: {
  uid: string;
  mutedChatIds?: string[];
}): Promise<FcmSyncResult> {
  const platform = detectFcmPlatform();
  const mutedChatIds = params.mutedChatIds || [];

  // 1. Native Android APK bridge path (if native FCM bridge is exposed)
  const nativeBridge = getLoopLyBridge();
  if (nativeBridge && typeof nativeBridge.getFcmToken === 'function') {
    try {
      const nativeToken = (nativeBridge.getFcmToken() || '').trim();
      if (nativeToken.length >= 20) {
        await persistFcmTokenToFirestore({
          uid: params.uid,
          token: nativeToken,
          platform: 'android-apk',
          enabled: true,
          mutedChatIds,
        });
        return { ok: true, configured: true, token: nativeToken, platform: 'android-apk' };
      }
    } catch {
      return { ok: false, configured: true, token: '', platform: 'android-apk', reason: 'error' };
    }
  }

  // 2. Web / PWA path
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return { ok: false, configured: false, token: '', platform, reason: 'unsupported' };
  }
  if (Notification.permission !== 'granted') {
    return { ok: false, configured: true, token: '', platform, reason: 'permission-denied' };
  }

  const vapidKey = await resolveFirebaseVapidKey();
  if (!vapidKey) {
    return { ok: false, configured: false, token: '', platform, reason: 'missing-vapid-key' };
  }

  const messaging = await getSupportedMessaging();
  if (!messaging) {
    return { ok: false, configured: true, token: '', platform, reason: 'unsupported' };
  }

  try {
    let swReg = await registerServiceWorker();
    if (!swReg?.active && 'serviceWorker' in navigator) {
      swReg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<ServiceWorkerRegistration | null>((resolve) =>
          window.setTimeout(() => resolve(swReg), 4500)
        ),
      ]);
    }
    if (!swReg) {
      return { ok: false, configured: true, token: '', platform, reason: 'no-sw' };
    }

    const token = await getToken(messaging, {
      vapidKey,
      serviceWorkerRegistration: swReg,
    });
    if (!token || token.length < 20) {
      return { ok: false, configured: true, token: '', platform, reason: 'error' };
    }

    await persistFcmTokenToFirestore({
      uid: params.uid,
      token,
      platform,
      enabled: true,
      mutedChatIds,
    });

    return { ok: true, configured: true, token, platform };
  } catch (err) {
    console.warn('[LoopLy FCM] Token registration warning:', err);
    return { ok: false, configured: true, token: '', platform, reason: 'error' };
  }
}

/**
 * Updates muted chat preferences on the device's FCM registration document so Cloud Functions
 * immediately honor muted chats without sending unwanted background notifications.
 */
export async function syncFcmMutedChats(uid: string, mutedChatIds: string[]): Promise<void> {
  if (!uid || !LIMITS.ID_PATTERN.test(uid)) return;
  const deviceId = getOrCreateFcmDeviceId().slice(0, LIMITS.DEVICE_ID_MAX);
  const tokenId = `${uid}_${deviceId}`.slice(0, LIMITS.ID_MAX);
  if (!LIMITS.ID_PATTERN.test(tokenId)) return;

  try {
    const tokenRef = doc(db, 'users', uid, 'fcm_tokens', tokenId);
    const snap = await getDoc(tokenRef);
    if (!snap.exists()) return;
    await updateDoc(tokenRef, {
      mutedChatIds: sanitizeMutedIds(mutedChatIds),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal if offline or token not yet created
  }
}

/**
 * Removes this device's FCM token from Firestore and revokes the client FCM registration
 * on sign-out so signed-out devices never receive another user's private messages.
 */
export async function unregisterFcmDeviceToken(uid: string | null | undefined): Promise<void> {
  if (uid && LIMITS.ID_PATTERN.test(uid)) {
    const deviceId = getOrCreateFcmDeviceId().slice(0, LIMITS.DEVICE_ID_MAX);
    const tokenId = `${uid}_${deviceId}`.slice(0, LIMITS.ID_MAX);
    if (LIMITS.ID_PATTERN.test(tokenId)) {
      await deleteDoc(doc(db, 'users', uid, 'fcm_tokens', tokenId)).catch(() => {});
    }
  }

  try {
    localStorage.removeItem(FCM_LAST_TOKEN_KEY);
  } catch {
    // Ignore storage error
  }

  try {
    const messaging = await getSupportedMessaging();
    if (messaging) {
      await deleteToken(messaging).catch(() => false);
    }
  } catch {
    // Non-blocking cleanup
  }
}

export async function removeAllUserFcmTokens(uid: string): Promise<void> {
  if (!uid || !LIMITS.ID_PATTERN.test(uid)) return;
  try {
    const q = query(
      collection(db, 'users', uid, 'fcm_tokens'),
      where('uid', '==', uid)
    );
    const snap = await getDocs(q);
    await Promise.allSettled(snap.docs.map((d) => deleteDoc(d.ref)));
  } catch {
    // Best-effort account deletion cleanup
  }
}

function parseForegroundFcmPayload(payload: MessagePayload): FcmForegroundMessage {
  const data = payload.data || {};
  const notif = payload.notification || {};
  const messageId = (data.messageId || payload.messageId || '').trim();
  const chatId = (data.chatId || '').trim();
  const dedupeKey =
    (data.dedupeKey || '').trim() ||
    (messageId ? `msg:${messageId}` : '');
  const senderName = (data.senderName || notif.title || data.title || 'LoopLy').trim();
  const title = (notif.title || data.title || senderName).trim();
  const body = (notif.body || data.body || 'New message').trim();
  const icon = (data.icon || notif.icon || '').trim();
  const parsedTs = Number(data.timestamp);

  return {
    messageId,
    dedupeKey,
    chatId,
    title,
    body,
    senderUid: (data.senderUid || '').trim(),
    senderName,
    icon,
    isCall: data.isCall === '1' || data.type === 'incoming_call',
    callMode: data.callMode === 'video' ? 'video' : 'audio',
    timestamp: Number.isFinite(parsedTs) && parsedTs > 0 ? parsedTs : Date.now(),
  };
}

export async function subscribeForegroundFcm(
  onForegroundMessage: (msg: FcmForegroundMessage) => void
): Promise<() => void> {
  const messaging = await getSupportedMessaging();
  if (!messaging) return () => {};
  return onMessage(messaging, (payload) => {
    onForegroundMessage(parseForegroundFcmPayload(payload));
  });
}
