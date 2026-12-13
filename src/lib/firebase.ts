import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  browserSessionPersistence,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  initializeAuth,
  setPersistence,
  signInWithPopup,
  signInWithRedirect,
} from 'firebase/auth';
export { getRedirectResult, signInWithRedirect };
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  persistentSingleTabManager,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { getPublicAppOrigin } from './shareLink';
import { PUBLIC_CLOUD_RUN_ORIGIN } from './versionSync';
import { getNativeOtaInfo } from './wifiLan';

const TAB_ISOLATED_AUTH_KEY = 'kl_tab_isolated_auth';

function detectInitialTabIsolation(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('isolated') === '1') {
      sessionStorage.setItem(TAB_ISOLATED_AUTH_KEY, '1');
      return true;
    }
    return sessionStorage.getItem(TAB_ISOLATED_AUTH_KEY) === '1';
  } catch {
    return false;
  }
}

const initialTabIsolated = detectInitialTabIsolation();

export const app = initializeApp(firebaseConfig);
const firestoreDatabaseId =
  (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId ||
  'ai-studio-2cdc5e94-3259-4c61-9dd7-75f694782264';

function createFirestoreInstance() {
  try {
    return initializeFirestore(
      app,
      {
        localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
        experimentalAutoDetectLongPolling: true,
      },
      firestoreDatabaseId
    );
  } catch {
    try {
      return initializeFirestore(
        app,
        {
          localCache: persistentLocalCache({ tabManager: persistentSingleTabManager({}) }),
          experimentalAutoDetectLongPolling: true,
        },
        firestoreDatabaseId
      );
    } catch {
      return getFirestore(app, firestoreDatabaseId);
    }
  }
}

function createAuthInstance() {
  try {
    return initializeAuth(app, {
      persistence: initialTabIsolated
        ? browserSessionPersistence
        : [indexedDBLocalPersistence, browserLocalPersistence],
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch {
    const fallbackAuth = getAuth(app);
    if (initialTabIsolated) {
      void setPersistence(fallbackAuth, browserSessionPersistence).catch(() => {});
    }
    return fallbackAuth;
  }
}

export const db = createFirestoreInstance();
export const auth = createAuthInstance();

export function isTabIsolatedAuth(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return sessionStorage.getItem(TAB_ISOLATED_AUTH_KEY) === '1';
  } catch {
    return false;
  }
}

export async function setTabIsolatedAuth(enabled: boolean): Promise<void> {
  if (typeof window !== 'undefined') {
    try {
      if (enabled) {
        sessionStorage.setItem(TAB_ISOLATED_AUTH_KEY, '1');
      } else {
        sessionStorage.removeItem(TAB_ISOLATED_AUTH_KEY);
      }
    } catch {
      // Ignore storage failures
    }
  }
  try {
    await setPersistence(auth, enabled ? browserSessionPersistence : browserLocalPersistence);
  } catch {
    // Ignore persistence switch errors in restricted environments
  }
}

export function buildIsolatedTabUrl(): string {
  if (typeof window === 'undefined') return '/?isolated=1';
  try {
    const url = new URL(window.location.href);
    url.searchParams.set('isolated', '1');
    return url.toString();
  } catch {
    return '/?isolated=1';
  }
}

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export async function testConnection(): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn('Firestore operating in offline cache mode.');
    }
  }
}

void testConnection();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function buildFirestoreErrorInfo(
  error: unknown,
  operationType: OperationType,
  path: string | null
): FirestoreErrorInfo {
  return {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
}

export function logFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): FirestoreErrorInfo {
  const errInfo = buildFirestoreErrorInfo(error, operationType, path);
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  return errInfo;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo = logFirestoreError(error, operationType, path);
  throw new Error(JSON.stringify(errInfo));
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function normalizePhone(rawPhone: string, defaultCountryCode = '+91'): string {
  const cleaned = rawPhone.replace(/[\s\-().]/g, '');
  if (!cleaned) return '';
  if (cleaned.startsWith('+')) {
    return '+' + cleaned.slice(1).replace(/\D/g, '');
  }
  if (cleaned.startsWith('00')) {
    return '+' + cleaned.slice(2).replace(/\D/g, '');
  }
  const digits = cleaned.replace(/\D/g, '');
  if (!digits) return '';
  if (defaultCountryCode === '+91' && digits.length === 12 && digits.startsWith('91') && /^[6-9]/.test(digits.slice(2))) {
    return '+' + digits;
  }
  if (defaultCountryCode === '+880' && digits.length === 13 && digits.startsWith('880')) {
    return '+' + digits;
  }
  // Handle local leading 0 (e.g. India 09876... or Bangladesh 017...)
  if (digits.startsWith('0') && defaultCountryCode) {
    return defaultCountryCode + digits.slice(1);
  }
  return defaultCountryCode + digits;
}

export function isValidIndianMobile(e164Phone: string): boolean {
  return /^\+91[6-9]\d{9}$/.test(e164Phone);
}

export function maskEmail(email: string): string {
  const [user, domain] = email.split('@');
  if (!user || !domain) return 'Gmail user';
  const visible = user.slice(0, 2);
  return `${visible}${'*'.repeat(Math.max(2, Math.min(5, user.length - 2)))}@${domain}`;
}

export function resolvePeerMaskedHint(params: {
  targetHint?: string;
  channel?: string;
  peerMaskedEmail?: string;
  peerEmail?: string;
  peerShowGmail?: boolean;
  viewerEmail?: string;
  lang?: string;
}): string {
  if (params.peerShowGmail === false) {
    return params.lang === 'bn' ? 'Gmail গোপন রাখা হয়েছে' : 'Gmail hidden by user';
  }
  const cleanPeerEmail = (params.peerEmail || '').trim().toLowerCase();
  if (cleanPeerEmail && cleanPeerEmail.includes('@')) {
    return maskEmail(cleanPeerEmail);
  }
  if (params.peerMaskedEmail && params.peerMaskedEmail.trim()) {
    return params.peerMaskedEmail.trim();
  }
  const rawHint = (params.targetHint || '').trim();
  const cleanViewerEmail = (params.viewerEmail || '').trim().toLowerCase();
  const viewerMasked =
    cleanViewerEmail && cleanViewerEmail.includes('@') ? maskEmail(cleanViewerEmail) : '';
  if (rawHint && rawHint !== viewerMasked) {
    return rawHint;
  }
  if (params.channel === 'gmail') {
    return params.lang === 'bn'
      ? 'অফলাইন Gmail ইউজার (পরবর্তী লগইনে অটো সিঙ্ক হবে)'
      : 'Offline Gmail user (syncs on next login)';
  }
  if (params.channel === 'phone') return 'Invite Code Chat';
  return 'Direct Encrypted Room';
}

export function maskPhone(phone: string): string {
  if (phone.length <= 6) return phone;
  return `${phone.slice(0, 4)} ••• ${phone.slice(-4)}`;
}

const utf8Encoder = new TextEncoder();

export function sanitizeStr(value: string, maxBytes: number): string {
  const trimmed = value.trim();
  if (!trimmed || maxBytes <= 0) return '';
  if (utf8Encoder.encode(trimmed).length <= maxBytes) return trimmed;

  let out = '';
  let usedBytes = 0;
  for (const ch of Array.from(trimmed)) {
    const chBytes = utf8Encoder.encode(ch).length;
    if (usedBytes + chBytes > maxBytes) break;
    out += ch;
    usedBytes += chBytes;
  }
  return out.trimEnd();
}

// --- Google Workspace Gmail Send Integration (Client-Side In-Memory Token Only) ---
export const GMAIL_SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send';

// Kept strictly in memory (never localStorage/sessionStorage) per security requirements
let cachedGmailAccessToken: string | null = null;

export function clearGmailAccessToken(): void {
  cachedGmailAccessToken = null;
}

export function hasGmailAccessToken(): boolean {
  return Boolean(cachedGmailAccessToken);
}

export function captureGmailTokenFromCredential(
  credential: { accessToken?: string } | null | undefined
): void {
  if (credential?.accessToken) {
    cachedGmailAccessToken = credential.accessToken;
  }
}

export async function authorizeGmailSend(): Promise<string> {
  if (cachedGmailAccessToken) {
    return cachedGmailAccessToken;
  }
  const provider = new GoogleAuthProvider();
  provider.addScope(GMAIL_SEND_SCOPE);
  provider.setCustomParameters({ prompt: 'select_account consent' });
  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Could not obtain Gmail send permission from Google.');
    }
    cachedGmailAccessToken = credential.accessToken;
    return cachedGmailAccessToken;
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    const rawMsg = err instanceof Error ? err.message : String(err);
    if (code === 'auth/popup-closed-by-user' || rawMsg.includes('popup-closed-by-user')) {
      throw new Error('Google permission popup was closed before completing.');
    }
    if (
      code === 'auth/access-denied' ||
      rawMsg.includes('access_denied') ||
      rawMsg.includes('redirect_uri_mismatch') ||
      rawMsg.includes('invalid_request')
    ) {
      throw new Error(
        'Google blocked Gmail API permission because this Gmail is not listed as an OAuth Test User yet. Use "Open in Gmail" below to send immediately.'
      );
    }
    throw err;
  }
}

function toBase64UrlUtf8(input: string): string {
  const bytes = utf8Encoder.encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function encodeRfc2047Header(text: string): string {
  const bytes = utf8Encoder.encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `=?UTF-8?B?${btoa(binary)}?=`;
}

export function buildGmailAlertContent(params: {
  senderName: string;
  messagePreview: string;
  appUrl: string;
  isBangla?: boolean;
}): { subject: string; body: string } {
  const subject = params.isBangla
    ? `LoopLy: ${params.senderName} আপনাকে মেসেজ করেছেন`
    : `LoopLy: ${params.senderName} sent you a message`;

  const snippet = params.messagePreview.trim()
    ? params.messagePreview.trim().slice(0, 220)
    : params.isBangla
    ? 'নতুন মেসেজ বা ফাইল পাঠিয়েছেন'
    : 'Sent you a new message';

  const bodyLines = params.isBangla
    ? [
        `হ্যালো,`,
        ``,
        `${params.senderName} LoopLy অ্যাপে আপনাকে একটি মেসেজ করেছেন (আপনি অফলাইনে থাকায় এই অ্যালার্ট পাঠানো হয়েছে):`,
        ``,
        `"${snippet}"`,
        ``,
        `চ্যাটে জয়েন করতে ও রিপ্লাই দিতে নিচের অফিশিয়াল LoopLy লিংকে ক্লিক করুন:`,
        params.appUrl,
        ``,
        `— LoopLy Official`,
      ]
    : [
        `Hi there,`,
        ``,
        `${params.senderName} sent you a message on LoopLy while you were offline:`,
        ``,
        `"${snippet}"`,
        ``,
        `Join Chat & Reply directly in LoopLy:`,
        params.appUrl,
        ``,
        `— LoopLy Official`,
      ];

  return { subject, body: bodyLines.join('\r\n') };
}

export function buildGmailWebComposeUrl(params: {
  to: string;
  senderName: string;
  messagePreview: string;
  appUrl: string;
  isBangla?: boolean;
}): string {
  const { subject, body } = buildGmailAlertContent(params);
  const query = new URLSearchParams({
    view: 'cm',
    fs: '1',
    to: params.to.trim(),
    su: subject,
    body: body.replace(/\r\n/g, '\n'),
  });
  return `https://mail.google.com/mail/?${query.toString()}`;
}

export function buildMobileMailtoUrl(params: {
  to: string;
  senderName: string;
  messagePreview: string;
  appUrl: string;
  isBangla?: boolean;
}): string {
  const { subject, body } = buildGmailAlertContent(params);
  const cleanTo = params.to.trim().toLowerCase();
  const q = new URLSearchParams({
    subject,
    body: body.replace(/\r\n/g, '\n'),
  });
  return `mailto:${encodeURIComponent(cleanTo)}?${q.toString().replace(/\+/g, '%20')}`;
}

export function isMobileOrWebViewClient(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const ota = getNativeOtaInfo();
  if (ota.isNativeApk) return true;
  if (/Android|iPhone|iPad|iPod|Mobile|wv\b/i.test(ua)) return true;
  if (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches) {
    return true;
  }
  return false;
}

export function getApiBaseUrl(): string {
  const raw = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE_URL || '';
  const cleaned = raw.trim().replace(/\/+$/, '');
  if (cleaned) return cleaned;
  if (typeof window !== 'undefined') {
    const ota = getNativeOtaInfo();
    if (
      ota.isNativeApk &&
      ota.syncUrl &&
      /^https?:\/\//i.test(ota.syncUrl) &&
      !ota.syncUrl.includes('aistudio.google.com')
    ) {
      return ota.syncUrl.replace(/\/+$/, '');
    }
    if (
      ota.isNativeApk ||
      window.location.protocol === 'file:' ||
      (window.location.hostname === '127.0.0.1' && window.location.port !== '3000')
    ) {
      const pubOrigin = getPublicAppOrigin();
      if (
        /^https:\/\//i.test(pubOrigin) &&
        !pubOrigin.includes('localhost') &&
        !pubOrigin.includes('127.0.0.1')
      ) {
        return pubOrigin.replace(/\/+$/, '');
      }
      return PUBLIC_CLOUD_RUN_ORIGIN;
    }
  }
  return '';
}

export async function checkOfficialMailerStatus(): Promise<boolean> {
  try {
    const apiBase = getApiBaseUrl();
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? window.setTimeout(() => ctrl.abort(), 3200) : null;
    try {
      const res = await fetch(`${apiBase}/api/mail-status`, {
        method: 'GET',
        signal: ctrl?.signal,
      });
      if (!res.ok) return false;
      const data = (await res.json().catch(() => ({}))) as { configured?: boolean };
      return Boolean(data?.configured);
    } finally {
      if (timer !== null) window.clearTimeout(timer);
    }
  } catch {
    return false;
  }
}

export async function sendGmailAlertEmail(params: {
  to: string;
  senderName: string;
  senderEmail?: string;
  messagePreview: string;
  appUrl: string;
  isBangla?: boolean;
}): Promise<{ mode: 'official' | 'gmail-oauth' | 'mailto'; mailtoUrl?: string }> {
  const toEmail = params.to.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(toEmail)) {
    throw new Error(
      params.isBangla
        ? 'অনুগ্রহ করে প্রাপকের সঠিক Gmail ঠিকানা দিন।'
        : 'Please enter a valid Gmail address for this recipient.'
    );
  }

  // 1. Try 1-click Official Server / Netlify Function Alert Mailer first
  if (auth.currentUser) {
    try {
      const idToken = await auth.currentUser.getIdToken();
      const apiBase = getApiBaseUrl();
      const apiRes = await fetch(`${apiBase}/api/send-offline-alert`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          to: toEmail,
          senderName: params.senderName,
          messagePreview: params.messagePreview,
          chatUrl: params.appUrl,
          isBangla: Boolean(params.isBangla),
        }),
      });
      if (apiRes.ok) {
        return { mode: 'official' };
      }
      const apiJson = (await apiRes.json().catch(() => ({}))) as {
        configured?: boolean;
        error?: string;
      };
      if (apiJson.configured === true && apiRes.status >= 400 && apiRes.status !== 404) {
        throw new Error(apiJson.error || 'Unable to send official email alert.');
      }
    } catch (err) {
      if (
        err instanceof Error &&
        err.message &&
        !err.message.includes('Failed to fetch') &&
        !err.message.includes('NetworkError') &&
        !err.message.includes('not configured')
      ) {
        if (err.message.includes('Invalid recipient') || err.message.includes('Unable to send official')) {
          throw err;
        }
      }
    }
  }

  // 2. Fallback: Client-side Google Workspace Gmail API (or zero-cost mobile mailto: Gmail App handoff)
  const mailtoUrl = buildMobileMailtoUrl({
    to: toEmail,
    senderName: params.senderName,
    messagePreview: params.messagePreview,
    appUrl: params.appUrl,
    isBangla: params.isBangla,
  });

  if (!cachedGmailAccessToken && isMobileOrWebViewClient()) {
    // On mobile browsers / APK WebView, signInWithPopup is blocked or gated by OAuth test-user rules.
    // Launching the device's Gmail/Mail app via mailto: works 100% free with zero extra cost or popups.
    return { mode: 'mailto', mailtoUrl };
  }

  let token: string;
  try {
    token = await authorizeGmailSend();
  } catch (authErr) {
    if (isMobileOrWebViewClient()) {
      return { mode: 'mailto', mailtoUrl };
    }
    const rawMsg = authErr instanceof Error ? authErr.message : '';
    const code = (authErr as { code?: string })?.code || '';
    if (code === 'auth/popup-closed-by-user' || rawMsg.includes('popup-closed')) {
      throw new Error(
        params.isBangla
          ? 'Google ভেরিফিকেশন পপআপ বন্ধ করা হয়েছে — নিচের "Gmail অ্যাপ খুলুন (ফ্রি)" বা "Gmail ওয়েব" দিয়ে সাথে সাথেই পাঠান।'
          : 'Google sign-in popup was closed. Tap "Open Gmail App (Free)" or "Gmail Web" below.'
      );
    }
    throw new Error(
      params.isBangla
        ? 'সার্ভার মেইলার চালু না থাকায় নিচের "Gmail অ্যাপ খুলুন (ফ্রি)" বা "Gmail ওয়েব" বাটন দিয়ে ১-ট্যাপে পাঠান।'
        : 'Free 1-tap option ready: tap "Open Gmail App (Free)" or "Gmail Web" below.'
    );
  }

  const { subject, body } = buildGmailAlertContent(params);

  const headers = [
    `To: ${toEmail}`,
    ...(params.senderEmail ? [`Reply-To: ${params.senderEmail}`] : []),
    `Subject: ${encodeRfc2047Header(subject)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    body,
  ];

  const raw = toBase64UrlUtf8(headers.join('\r\n'));

  let res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw }),
  });

  if (res.status === 401 || res.status === 403) {
    cachedGmailAccessToken = null;
    token = await authorizeGmailSend();
    res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ raw }),
    });
  }

  if (!res.ok) {
    throw new Error(
      params.isBangla
        ? 'সরাসরি Gmail API দিয়ে পাঠানো যায়নি — নিচের "Gmail অ্যাপে সরাসরি পাঠান" বাটন ব্যবহার করুন।'
        : 'Could not send via Gmail API — tap "Send via Gmail" below to send directly.'
    );
  }

  return { mode: 'gmail-oauth' };
}

