import { User } from 'firebase/auth';
import { getPublicAppOrigin } from './shareLink';
import { getLoopLyBridge, getNativeOtaInfo, isNativeApkRuntime } from './wifiLan';

declare const __LOOPLY_BUILD_VERSION__: string | undefined;

const SYNCED_VERSION_STORAGE_KEY = 'looply_synced_version_v1';
const ACKNOWLEDGED_SERVER_VERSION_KEY = 'looply_acknowledged_server_ver_v1';
const DISMISSED_UPDATE_SESSION_KEY = 'looply_dismissed_update_ver_v1';
const RELOADED_FOR_VERSION_KEY = 'looply_reloaded_for_ver_v1';
export const PUBLIC_CLOUD_RUN_ORIGIN =
  'https://ais-pre-o7gpgx2gtgxajubxpincl3-190860348478.asia-southeast1.run.app';

export type VersionSyncPhase =
  | 'checking'
  | 'downloading'
  | 'applying'
  | 'uptodate'
  | 'offline'
  | 'error';

export interface VersionSyncProgress {
  phase: VersionSyncPhase;
  percent: number;
  version?: string;
}

export interface VersionSyncResult {
  status: 'updated' | 'uptodate' | 'offline' | 'error';
  version?: string;
}

export interface AppUpdateInfo {
  updateAvailable: boolean;
  currentVersion: string;
  latestVersion: string;
  releaseNote: string;
  updatedAt: number;
}

export function getSavedAppVersion(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(SYNCED_VERSION_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function getRunningAppVersion(): string {
  const compiled =
    typeof __LOOPLY_BUILD_VERSION__ === 'string' ? __LOOPLY_BUILD_VERSION__.trim() : '';
  if (compiled) return compiled;
  return getSavedAppVersion();
}

function saveAppVersion(version: string): void {
  if (typeof window === 'undefined' || !version) return;
  try {
    window.localStorage.setItem(SYNCED_VERSION_STORAGE_KEY, version);
  } catch {
    // Ignore storage write failure
  }
}

function getAcknowledgedServerVersion(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(ACKNOWLEDGED_SERVER_VERSION_KEY) || '';
  } catch {
    return '';
  }
}

function saveAcknowledgedServerVersion(version: string): void {
  if (typeof window === 'undefined' || !version) return;
  try {
    window.localStorage.setItem(ACKNOWLEDGED_SERVER_VERSION_KEY, version);
  } catch {
    // Ignore storage write failure
  }
}

function hasAlreadyReloadedForVersion(version: string): boolean {
  if (typeof window === 'undefined' || !version) return false;
  try {
    return window.sessionStorage.getItem(RELOADED_FOR_VERSION_KEY) === version;
  } catch {
    return false;
  }
}

function markReloadedForVersion(version: string): void {
  if (typeof window === 'undefined' || !version) return;
  try {
    window.sessionStorage.setItem(RELOADED_FOR_VERSION_KEY, version);
  } catch {
    // Ignore storage write failure
  }
}

// Record compiled build version into localStorage once when a fresh bundle boots
if (typeof window !== 'undefined') {
  const compiled =
    typeof __LOOPLY_BUILD_VERSION__ === 'string' ? __LOOPLY_BUILD_VERSION__.trim() : '';
  if (compiled) {
    if (getSavedAppVersion() !== compiled) {
      saveAppVersion(compiled);
    }
    if (getAcknowledgedServerVersion() !== compiled) {
      // Clear stale acknowledgment only when bundle binary itself advances
      const ack = getAcknowledgedServerVersion();
      if (!ack) saveAcknowledgedServerVersion(compiled);
    }
  }
}

export function isUpdateReminderDismissed(version: string): boolean {
  if (typeof window === 'undefined' || !version) return false;
  try {
    if (window.sessionStorage.getItem(DISMISSED_UPDATE_SESSION_KEY) === version) {
      return true;
    }
    return getAcknowledgedServerVersion() === version;
  } catch {
    return false;
  }
}

export function dismissUpdateReminderForVersion(version: string): void {
  if (typeof window === 'undefined' || !version) return;
  try {
    window.sessionStorage.setItem(DISMISSED_UPDATE_SESSION_KEY, version);
  } catch {
    // Ignore storage write failure
  }
}

export function resolveVersionSyncBaseUrl(): string {
  if (typeof window === 'undefined') return '';
  if (!isNativeApkRuntime()) {
    return '';
  }
  const ota = getNativeOtaInfo();
  const savedUrl = (ota.syncUrl || '').trim().replace(/\/+$/, '');
  if (/^https?:\/\//i.test(savedUrl) && !savedUrl.includes('aistudio.google.com')) {
    return savedUrl;
  }
  const pubOrigin = getPublicAppOrigin();
  if (
    /^https?:\/\//i.test(pubOrigin) &&
    !pubOrigin.includes('localhost') &&
    !pubOrigin.includes('127.0.0.1')
  ) {
    return pubOrigin.replace(/\/+$/, '');
  }
  return PUBLIC_CLOUD_RUN_ORIGIN;
}

export async function checkAppUpdateAvailable(): Promise<AppUpdateInfo> {
  const currentVersion = getRunningAppVersion();
  const fallback: AppUpdateInfo = {
    updateAvailable: false,
    currentVersion,
    latestVersion: currentVersion,
    releaseNote: '',
    updatedAt: 0,
  };
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return fallback;
  }
  try {
    const baseUrl = resolveVersionSyncBaseUrl();
    const res = await fetch(`${baseUrl}/api/app-version?t=${Date.now()}`, {
      cache: 'no-store',
    });
    if (!res.ok) return fallback;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('application/json')) return fallback;

    const data = (await res.json()) as {
      version?: string;
      releaseNote?: string;
      updatedAt?: number;
    };
    const latestVersion = typeof data.version === 'string' ? data.version.trim() : '';
    if (!latestVersion) return fallback;

    // Never re-prompt if user is already on this exact version or already synced it
    const saved = getSavedAppVersion();
    const acknowledged = getAcknowledgedServerVersion();
    if (latestVersion === currentVersion || latestVersion === acknowledged) {
      return {
        updateAvailable: false,
        currentVersion: currentVersion || saved,
        latestVersion,
        releaseNote: typeof data.releaseNote === 'string' ? data.releaseNote.trim() : '',
        updatedAt: typeof data.updatedAt === 'number' ? data.updatedAt : Date.now(),
      };
    }

    let swWaiting = false;
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && !isNativeApkRuntime()) {
      const reg = await navigator.serviceWorker.getRegistration().catch(() => undefined);
      swWaiting = Boolean(reg?.waiting);
    }

    const mismatchRunning = Boolean(currentVersion && currentVersion !== latestVersion);
    const mismatchSaved = Boolean(saved && saved !== latestVersion);

    return {
      updateAvailable: mismatchRunning || mismatchSaved || swWaiting,
      currentVersion: currentVersion || saved,
      latestVersion,
      releaseNote: typeof data.releaseNote === 'string' ? data.releaseNote.trim() : '',
      updatedAt: typeof data.updatedAt === 'number' ? data.updatedAt : Date.now(),
    };
  } catch {
    return fallback;
  }
}

export async function fetchAppVersionAdminStatus(user: User | null): Promise<{
  isAdmin: boolean;
  currentVersion: string;
  releaseNote: string;
  totalDeviceCount?: number;
  oldDeviceCount?: number;
} | null> {
  if (!user) return null;
  try {
    const baseUrl = resolveVersionSyncBaseUrl();
    const idToken = await user.getIdToken();
    const res = await fetch(`${baseUrl}/api/app-version/status?t=${Date.now()}`, {
      headers: { Authorization: `Bearer ${idToken}` },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      ok?: boolean;
      isAdmin?: boolean;
      currentVersion?: string;
      releaseNote?: string;
      totalDeviceCount?: number;
      oldDeviceCount?: number;
    };
    if (!data.ok) return null;
    return {
      isAdmin: Boolean(data.isAdmin),
      currentVersion: data.currentVersion || '',
      releaseNote: data.releaseNote || '',
      totalDeviceCount: data.totalDeviceCount,
      oldDeviceCount: data.oldDeviceCount,
    };
  } catch {
    return null;
  }
}

export async function sendOldVersionUpdateReminder(
  user: User | null,
  opts: { releaseNote?: string; forceResend?: boolean } = {}
): Promise<{
  ok: boolean;
  remindedPushCount: number;
  notifiedWsCount: number;
  oldDeviceCount: number;
  totalDeviceCount: number;
  error?: string;
}> {
  if (!user) {
    return {
      ok: false,
      remindedPushCount: 0,
      notifiedWsCount: 0,
      oldDeviceCount: 0,
      totalDeviceCount: 0,
      error: 'Not signed in.',
    };
  }
  try {
    const baseUrl = resolveVersionSyncBaseUrl();
    const idToken = await user.getIdToken();
    const res = await fetch(`${baseUrl}/api/app-version/remind`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        releaseNote: opts.releaseNote || '',
        forceResend: Boolean(opts.forceResend),
      }),
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      remindedPushCount?: number;
      notifiedWsCount?: number;
      oldDeviceCount?: number;
      totalDeviceCount?: number;
      error?: string;
    };
    if (!res.ok || !json.ok) {
      return {
        ok: false,
        remindedPushCount: 0,
        notifiedWsCount: 0,
        oldDeviceCount: 0,
        totalDeviceCount: 0,
        error: json.error || `HTTP ${res.status}`,
      };
    }
    return {
      ok: true,
      remindedPushCount: json.remindedPushCount || 0,
      notifiedWsCount: json.notifiedWsCount || 0,
      oldDeviceCount: json.oldDeviceCount || 0,
      totalDeviceCount: json.totalDeviceCount || 0,
    };
  } catch (err) {
    return {
      ok: false,
      remindedPushCount: 0,
      notifiedWsCount: 0,
      oldDeviceCount: 0,
      totalDeviceCount: 0,
      error: err instanceof Error ? err.message : 'Request failed.',
    };
  }
}

async function clearAppBundleCaches(): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) return;
  try {
    const keys = await window.caches.keys();
    await Promise.all(
      keys
        .filter((k) => !k.startsWith('google-fonts-'))
        .map((k) => window.caches.delete(k))
    );
  } catch {
    // Ignore cache cleanup errors
  }
}

async function syncServiceWorkerUpdate(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return false;
  }
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return false;

    let swChanged = false;
    const waitForController = new Promise<void>((resolve) => {
      const done = () => {
        navigator.serviceWorker.removeEventListener('controllerchange', done);
        resolve();
      };
      navigator.serviceWorker.addEventListener('controllerchange', done);
      window.setTimeout(done, 2500);
    });

    await reg.update();

    if (reg.installing) {
      swChanged = true;
      const installing = reg.installing;
      await new Promise<void>((resolve) => {
        const onState = () => {
          if (installing.state === 'installed' || installing.state === 'activated' || installing.state === 'redundant') {
            installing.removeEventListener('statechange', onState);
            resolve();
          }
        };
        installing.addEventListener('statechange', onState);
        window.setTimeout(resolve, 4500);
      });
    }

    if (reg.waiting) {
      swChanged = true;
      reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      await waitForController;
    }

    return swChanged;
  } catch {
    return false;
  }
}

export async function performInAppVersionSync(
  onProgress: (p: VersionSyncProgress) => void,
  forceRefresh = false
): Promise<VersionSyncResult> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    onProgress({ phase: 'offline', percent: 0 });
    return { status: 'offline' };
  }

  onProgress({ phase: 'checking', percent: 18 });

  const baseUrl = resolveVersionSyncBaseUrl();
  const prevVersion = getRunningAppVersion() || getSavedAppVersion();
  const prevAcknowledged = getAcknowledgedServerVersion();
  let serverVersion = '';

  try {
    const res = await fetch(`${baseUrl}/api/app-version?t=${Date.now()}`, {
      cache: 'no-store',
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = (await res.json()) as { version?: string };
    if (typeof data.version === 'string' && data.version.trim()) {
      serverVersion = data.version.trim();
    }
  } catch {
    onProgress({ phase: 'error', percent: 0 });
    return { status: 'error' };
  }

  onProgress({ phase: 'downloading', percent: 48, version: serverVersion });

  if (isNativeApkRuntime()) {
    const bridge = getLoopLyBridge();
    const ota = getNativeOtaInfo();
    if (baseUrl) {
      bridge?.setOtaSyncUrl?.(baseUrl, Boolean(ota.liveMode));
    }

    const otaOutcome = await new Promise<'updated' | 'uptodate' | 'error'>((resolve) => {
      if (!bridge?.checkOtaNow) {
        const shouldReload =
          Boolean(forceRefresh) &&
          Boolean(serverVersion) &&
          prevVersion !== serverVersion &&
          !hasAlreadyReloadedForVersion(serverVersion);
        resolve(shouldReload ? 'updated' : 'uptodate');
        return;
      }
      let settled = false;
      const finish = (outcome: 'updated' | 'uptodate' | 'error') => {
        if (settled) return;
        settled = true;
        window.removeEventListener('looply:ota-status', onOtaStatus);
        resolve(outcome);
      };
      const onOtaStatus = (ev: Event) => {
        const detail = (ev as CustomEvent<{ status?: string }>).detail;
        if (!detail?.status) return;
        if (detail.status === 'downloading') {
          onProgress({ phase: 'downloading', percent: 72, version: serverVersion });
        } else if (detail.status === 'updated' || detail.status === 'ready') {
          finish('updated');
        } else if (detail.status === 'uptodate') {
          // If native OTA zip is already up to date, NEVER reload infinitely
          finish('uptodate');
        } else if (detail.status === 'error') {
          finish('error');
        }
      };
      window.addEventListener('looply:ota-status', onOtaStatus);
      bridge.checkOtaNow();
      window.setTimeout(() => {
        finish('uptodate');
      }, 6500);
    });

    if (otaOutcome === 'error') {
      onProgress({ phase: 'error', percent: 0 });
      return { status: 'error' };
    }

    if (serverVersion) {
      saveAcknowledgedServerVersion(serverVersion);
      saveAppVersion(serverVersion);
    }

    // Only reload when OTA genuinely applied a new zip bundle AND we have not already reloaded for this version
    if (otaOutcome === 'updated' && !hasAlreadyReloadedForVersion(serverVersion)) {
      if (serverVersion) markReloadedForVersion(serverVersion);
      onProgress({ phase: 'applying', percent: 94, version: serverVersion });
      await new Promise((r) => window.setTimeout(r, 450));
      onProgress({ phase: 'applying', percent: 100, version: serverVersion });
      window.location.reload();
      return { status: 'updated', version: serverVersion };
    }

    onProgress({ phase: 'uptodate', percent: 100, version: serverVersion });
    return { status: 'uptodate', version: serverVersion };
  }

  // PWA / Web runtime: pull latest Service Worker + clear stale caches only if genuinely new
  const swUpdated = await syncServiceWorkerUpdate();
  const versionChanged =
    Boolean(serverVersion) &&
    serverVersion !== prevVersion &&
    serverVersion !== prevAcknowledged &&
    !hasAlreadyReloadedForVersion(serverVersion);

  if (serverVersion) {
    saveAcknowledgedServerVersion(serverVersion);
    saveAppVersion(serverVersion);
  }

  if (swUpdated || (forceRefresh && versionChanged)) {
    onProgress({ phase: 'downloading', percent: 76, version: serverVersion });
    await clearAppBundleCaches();
    if (serverVersion) markReloadedForVersion(serverVersion);
    onProgress({ phase: 'applying', percent: 94, version: serverVersion });
    await new Promise((r) => window.setTimeout(r, 450));
    onProgress({ phase: 'applying', percent: 100, version: serverVersion });
    window.location.reload();
    return { status: 'updated', version: serverVersion };
  }

  onProgress({ phase: 'uptodate', percent: 100, version: serverVersion });
  return { status: 'uptodate', version: serverVersion };
}
