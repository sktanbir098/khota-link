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
import { getRunningAppVersion } from './versionSync';
import { getLoopLyBridge, getNativeOtaInfo, isNativeApkRuntime } from './wifiLan';

const FCM_DEVICE_ID_KEY = 'kl_push_device_id_v1';
const FCM_LAST_TOKEN_KEY = 'kl_fcm_last_token_v1';
const FCM_VAPID_CACHE_KEY = 'kl_fcm_vapid_key_v1';
export const FCM_SW_URL = '/firebase-messaging-sw.js';
export const FCM_SW_SCOPE = '/firebase-cloud-messaging-push-scope';

let cachedMessaging: Messaging | null = null;
let cachedSupportCheck: Promise<boolean> | null = null;

export interface FcmSyncResult {
  ok: boolean;
  configured: boolean;
  token: string;
  platform: string;
  reason?: 'unsupported' | 'permission-denied' | 'missing-vapid-key' | 'no-sw' | 'error';
  detail?: string;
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

export interface NotificationDiagnosticReport {
  checkedAt: number;
  platform: string;
  fcmInitialized: boolean;
  webPushVapidWorking: boolean;
  fcmVapidKeyPresent: boolean;
  fcmServerSenderConfigured: boolean;
  permission: NotificationPermission | 'unsupported';
  fcmTokenPresent: boolean;
  fcmTokenPreview: string;
  fcmTokenSavedInFirestore: boolean;
  fcmSwAccessible: boolean;
  fcmSwContentType: string;
  swRegistrations: Array<{
    scope: string;
    scriptUrl: string;
    active: boolean;
    hasPushSubscription: boolean;
  }>;
  apiReachable: boolean;
  apiReturningHtmlFallback: boolean;
  androidApkRuntime: boolean;
  androidNativeFcmBridgeAvailable: boolean;
  foregroundReady: boolean;
  backgroundReady: boolean;
  warnings: string[];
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

function isJsonResponse(res: Response): boolean {
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  return ct.includes('application/json') || ct.includes('+json');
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
    if (res.ok && isJsonResponse(res)) {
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
    } else if (res.ok) {
      console.warn(
        '[LoopLy FCM] /api/push/fcm-config returned non-JSON content-type:',
        res.headers.get('content-type')
      );
    }
  } catch (err) {
    console.warn('[LoopLy FCM] Could not reach /api/push/fcm-config:', err);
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

/**
 * Registers Firebase Cloud Messaging's dedicated Service Worker (`/firebase-messaging-sw.js`)
 * on an isolated scope (`/firebase-cloud-messaging-push-scope`) so it NEVER collides with
 * LoopLy's W3C Web Push / PWA Service Worker (`/sw.js`, scope `/`).
 */
export async function registerFcmServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator) || isNativeApkRuntime()) {
    return null;
  }
  try {
    const reg = await navigator.serviceWorker.register(FCM_SW_URL, {
      scope: FCM_SW_SCOPE,
      updateViaCache: 'none',
    });

    if (reg.active) return reg;

    const candidate = reg.installing || reg.waiting;
    if (!candidate) {
      await reg.update().catch(() => {});
      return reg.active ? reg : null;
    }

    await new Promise<void>((resolve) => {
      const timeout = window.setTimeout(resolve, 5000);
      const onState = () => {
        if (candidate.state === 'activated' || candidate.state === 'redundant') {
          window.clearTimeout(timeout);
          candidate.removeEventListener('statechange', onState);
          resolve();
        }
      };
      candidate.addEventListener('statechange', onState);
    });

    return reg;
  } catch (err) {
    console.warn('[LoopLy FCM] Dedicated /firebase-messaging-sw.js registration failed:', err);
    return null;
  }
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

function getInjectedNativeToken(): string {
  const nativeBridge = getLoopLyBridge();
  if (nativeBridge && typeof nativeBridge.getFcmToken === 'function') {
    const val = (nativeBridge.getFcmToken() || '').trim();
    if (val.length >= 20) return val;
  }
  if (typeof window !== 'undefined') {
    const globalToken = (window as unknown as { __LOOPLY_NATIVE_FCM_TOKEN__?: string })
      .__LOOPLY_NATIVE_FCM_TOKEN__;
    if (typeof globalToken === 'string' && globalToken.trim().length >= 20) {
      return globalToken.trim();
    }
  }
  return '';
}

/**
 * Registers or refreshes this device's FCM token in Firestore `/users/{uid}/fcm_tokens/{tokenId}`.
 * Supports Web/PWA via isolated `/firebase-messaging-sw.js` and native Android via LoopLyAndroid bridge.
 */
export async function syncFcmDeviceToken(params: {
  uid: string;
  mutedChatIds?: string[];
}): Promise<FcmSyncResult> {
  const platform = detectFcmPlatform();
  const mutedChatIds = params.mutedChatIds || [];

  // 1. Native Android APK bridge path
  if (isNativeApkRuntime()) {
    const nativeToken = getInjectedNativeToken();
    if (nativeToken.length >= 20) {
      try {
        await persistFcmTokenToFirestore({
          uid: params.uid,
          token: nativeToken,
          platform: 'android-apk',
          enabled: true,
          mutedChatIds,
        });
        console.info('[LoopLy FCM] Native Android APK token synced to Firestore.');
        return { ok: true, configured: true, token: nativeToken, platform: 'android-apk' };
      } catch (err) {
        console.warn('[LoopLy FCM] Native APK token persist failed:', err);
        return {
          ok: false,
          configured: true,
          token: '',
          platform: 'android-apk',
          reason: 'error',
          detail: (err as Error)?.message || 'Firestore write failed',
        };
      }
    }
    console.warn(
      '[LoopLy FCM] Android APK runtime detected, but LoopLyAndroid.getFcmToken() returned empty. Native FirebaseMessaging bridge is required for closed-app APK push.'
    );
    return {
      ok: false,
      configured: false,
      token: '',
      platform: 'android-apk',
      reason: 'unsupported',
      detail: 'Native LoopLyAndroid.getFcmToken() bridge missing or empty',
    };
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
    console.info('[LoopLy FCM] Web FCM VAPID key (VITE_FIREBASE_VAPID_KEY) not configured; relying on W3C Web Push.');
    return { ok: false, configured: false, token: '', platform, reason: 'missing-vapid-key' };
  }

  const messaging = await getSupportedMessaging();
  if (!messaging) {
    return { ok: false, configured: true, token: '', platform, reason: 'unsupported' };
  }

  try {
    const fcmSwReg = await registerFcmServiceWorker();
    if (!fcmSwReg) {
      return { ok: false, configured: true, token: '', platform, reason: 'no-sw' };
    }

    const token = await getToken(messaging, {
      vapidKey,
      serviceWorkerRegistration: fcmSwReg,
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
    console.info('[LoopLy FCM] Isolated FCM token registered on scope', FCM_SW_SCOPE);

    return { ok: true, configured: true, token, platform };
  } catch (err) {
    console.warn('[LoopLy FCM] Token registration warning:', err);
    return {
      ok: false,
      configured: true,
      token: '',
      platform,
      reason: 'error',
      detail: (err as Error)?.message || 'getToken failed',
    };
  }
}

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

export async function runNotificationDiagnostics(uid?: string): Promise<NotificationDiagnosticReport> {
  const warnings: string[] = [];
  const platform = detectFcmPlatform();
  const androidApkRuntime = isNativeApkRuntime();
  const nativeToken = androidApkRuntime ? getInjectedNativeToken() : '';
  const permission: NotificationPermission | 'unsupported' =
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported';

  const apiBase = resolveFcmApiBase();
  let apiReachable = false;
  let apiReturningHtmlFallback = false;
  let webPushVapidWorking = false;
  let fcmServerSenderConfigured = false;
  let fcmVapidKeyPresent = (import.meta.env.VITE_FIREBASE_VAPID_KEY || '').trim().length >= 40;

  try {
    const [vapidRes, fcmCfgRes] = await Promise.all([
      fetch(`${apiBase}/api/push/vapid-public-key`, { cache: 'no-store' }),
      fetch(`${apiBase}/api/push/fcm-config`, { cache: 'no-store' }),
    ]);
    if (vapidRes.ok) {
      if (isJsonResponse(vapidRes)) {
        apiReachable = true;
        const j = (await vapidRes.json()) as { configured?: boolean; publicKey?: string; missingEnv?: string[] };
        webPushVapidWorking = Boolean(j.configured && j.publicKey);
        if (!webPushVapidWorking) {
          warnings.push(
            `Server Web Push VAPID keys not configured${
              Array.isArray(j.missingEnv) && j.missingEnv.length ? ` (missing ${j.missingEnv.join(', ')})` : ''
            }.`
          );
        }
      } else {
        apiReturningHtmlFallback = true;
        warnings.push('/api/push/* returned HTML instead of JSON — SPA fallback is intercepting API calls.');
      }
    } else {
      warnings.push(`/api/push/vapid-public-key returned HTTP ${vapidRes.status}.`);
    }

    if (fcmCfgRes.ok && isJsonResponse(fcmCfgRes)) {
      const j = (await fcmCfgRes.json()) as {
        configured?: boolean;
        vapidKey?: string;
        fcmServerSenderConfigured?: boolean;
      };
      if (j.configured && j.vapidKey) fcmVapidKeyPresent = true;
      fcmServerSenderConfigured = Boolean(j.fcmServerSenderConfigured);
    }
  } catch (err) {
    warnings.push(`Push API unreachable: ${(err as Error)?.message || 'network error'}`);
  }

  let fcmSwAccessible = false;
  let fcmSwContentType = '';
  if (!androidApkRuntime && typeof window !== 'undefined') {
    try {
      const swRes = await fetch(FCM_SW_URL, { cache: 'no-store' });
      fcmSwContentType = swRes.headers.get('content-type') || '';
      const ctLower = fcmSwContentType.toLowerCase();
      fcmSwAccessible = swRes.ok && (ctLower.includes('javascript') || ctLower.includes('ecmascript'));
      if (!fcmSwAccessible) {
        warnings.push(`/firebase-messaging-sw.js served unexpected HTTP ${swRes.status} (${fcmSwContentType || 'no type'}).`);
      }
    } catch {
      warnings.push('Could not fetch /firebase-messaging-sw.js.');
    }
  }

  const swRegistrations: NotificationDiagnosticReport['swRegistrations'] = [];
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && !androidApkRuntime) {
    try {
      const regs = await navigator.serviceWorker.getRegistrations();
      for (const r of regs) {
        const sub = await r.pushManager?.getSubscription().catch(() => null);
        swRegistrations.push({
          scope: r.scope,
          scriptUrl: r.active?.scriptURL || r.waiting?.scriptURL || r.installing?.scriptURL || '',
          active: Boolean(r.active),
          hasPushSubscription: Boolean(sub?.endpoint),
        });
      }
    } catch {
      warnings.push('Unable to inspect navigator.serviceWorker registrations.');
    }
  }

  let fcmInitialized = false;
  let fcmTokenPresent = Boolean(nativeToken);
  let fcmTokenPreview = nativeToken ? `${nativeToken.slice(0, 10)}...${nativeToken.slice(-6)}` : '';

  if (!androidApkRuntime) {
    const messaging = await getSupportedMessaging();
    fcmInitialized = Boolean(messaging);
    try {
      const cached = localStorage.getItem(FCM_LAST_TOKEN_KEY) || '';
      if (cached && (!uid || cached.startsWith(`${uid}:`))) {
        const rawTok = cached.includes(':') ? cached.split(':').slice(1).join(':') : cached;
        if (rawTok.length >= 20) {
          fcmTokenPresent = true;
          fcmTokenPreview = `${rawTok.slice(0, 10)}...${rawTok.slice(-6)}`;
        }
      }
    } catch {
      // Ignore storage read error
    }
  } else {
    fcmInitialized = Boolean(nativeToken);
    if (!nativeToken) {
      warnings.push('Android APK WebView does not expose a native Firebase FCM token via LoopLyAndroid.getFcmToken().');
    }
  }

  let fcmTokenSavedInFirestore = false;
  if (uid && LIMITS.ID_PATTERN.test(uid)) {
    const deviceId = getOrCreateFcmDeviceId().slice(0, LIMITS.DEVICE_ID_MAX);
    const tokenId = `${uid}_${deviceId}`.slice(0, LIMITS.ID_MAX);
    try {
      const snap = await getDoc(doc(db, 'users', uid, 'fcm_tokens', tokenId));
      fcmTokenSavedInFirestore = snap.exists() && Boolean((snap.data()?.token || '').length >= 20);
    } catch {
      warnings.push('Could not verify Firestore users/{uid}/fcm_tokens document.');
    }
  }

  if (permission !== 'granted' && !androidApkRuntime) {
    warnings.push(`Notification permission is "${permission}".`);
  }

  const hasWebPushSub = swRegistrations.some((r) => r.active && r.hasPushSubscription);
  const foregroundReady = true;
  const backgroundReady = androidApkRuntime
    ? Boolean(nativeToken && fcmServerSenderConfigured)
    : Boolean(
        apiReachable &&
          permission === 'granted' &&
          ((webPushVapidWorking && hasWebPushSub) ||
            (fcmServerSenderConfigured && fcmTokenPresent && fcmTokenSavedInFirestore))
      );

  const report: NotificationDiagnosticReport = {
    checkedAt: Date.now(),
    platform,
    fcmInitialized,
    webPushVapidWorking,
    fcmVapidKeyPresent,
    fcmServerSenderConfigured,
    permission,
    fcmTokenPresent,
    fcmTokenPreview,
    fcmTokenSavedInFirestore,
    fcmSwAccessible,
    fcmSwContentType,
    swRegistrations,
    apiReachable,
    apiReturningHtmlFallback,
    androidApkRuntime,
    androidNativeFcmBridgeAvailable: Boolean(nativeToken),
    foregroundReady,
    backgroundReady,
    warnings,
  };

  if (typeof window !== 'undefined') {
    (window as unknown as { __LOOPLY_PUSH_DIAG__?: NotificationDiagnosticReport }).__LOOPLY_PUSH_DIAG__ =
      report;
  }

  console.groupCollapsed('[LoopLy Push Diagnostic Audit]', backgroundReady ? 'READY' : 'ACTION NEEDED');
  console.table({
    platform: report.platform,
    permission: report.permission,
    apiReachable: report.apiReachable,
    htmlFallbackBug: report.apiReturningHtmlFallback,
    webPushVapidWorking: report.webPushVapidWorking,
    fcmInitialized: report.fcmInitialized,
    fcmTokenPresent: report.fcmTokenPresent,
    fcmTokenSavedInFirestore: report.fcmTokenSavedInFirestore,
    fcmServerSenderConfigured: report.fcmServerSenderConfigured,
    fcmSwAccessible: report.fcmSwAccessible,
    backgroundReady: report.backgroundReady,
  });
  console.log('Service Workers:', report.swRegistrations);
  if (report.warnings.length > 0) {
    console.warn('Warnings:', report.warnings);
  }
  console.groupEnd();

  return report;
}
