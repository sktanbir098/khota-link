import { useCallback, useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const INSTALLED_STORAGE_KEY = 'looply_pwa_installed_v1';

function readPersistedInstalledFlag(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(INSTALLED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function writePersistedInstalledFlag(installed: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (installed) {
      window.localStorage.setItem(INSTALLED_STORAGE_KEY, '1');
    } else {
      window.localStorage.removeItem(INSTALLED_STORAGE_KEY);
    }
  } catch {
    // Ignore storage access errors in private/restricted modes
  }
}

function detectInstalledRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as {
    LoopLyAndroid?: unknown;
    Capacitor?: unknown;
    Android?: unknown;
  };
  return (
    Boolean(w.LoopLyAndroid) ||
    Boolean(w.Capacitor) ||
    Boolean(w.Android) ||
    document.documentElement.classList.contains('looply-native-apk') ||
    document.referrer.startsWith('android-app://') ||
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: minimal-ui)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    window.matchMedia('(display-mode: window-controls-overlay)').matches ||
    (window.navigator as { standalone?: boolean }).standalone === true
  );
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState<boolean>(() => {
    if (detectInstalledRuntime()) {
      writePersistedInstalledFlag(true);
      return true;
    }
    return readPersistedInstalledFlag();
  });
  const [isIOS] = useState<boolean>(() => {
    if (typeof navigator === 'undefined') return false;
    return /iPad|iPhone|iPod/.test(navigator.userAgent) && !(window as unknown as { MSStream?: unknown }).MSStream;
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let cancelled = false;

    const displayQueries = [
      window.matchMedia('(display-mode: standalone)'),
      window.matchMedia('(display-mode: minimal-ui)'),
      window.matchMedia('(display-mode: fullscreen)'),
      window.matchMedia('(display-mode: window-controls-overlay)'),
    ];

    const syncInstalledStatus = async () => {
      if (detectInstalledRuntime()) {
        writePersistedInstalledFlag(true);
        if (!cancelled) {
          setIsInstalled(true);
          setDeferredPrompt(null);
        }
        return;
      }

      const navWithRelated = navigator as Navigator & {
        getInstalledRelatedApps?: () => Promise<Array<{ id?: string; platform?: string; url?: string }>>;
      };

      if (typeof navWithRelated.getInstalledRelatedApps === 'function') {
        try {
          const related = await navWithRelated.getInstalledRelatedApps();
          if (cancelled) return;
          if (Array.isArray(related) && related.length > 0) {
            writePersistedInstalledFlag(true);
            setIsInstalled(true);
            setDeferredPrompt(null);
            return;
          }
        } catch {
          // Ignore unsupported/iframe getInstalledRelatedApps error
        }
      }

      if (!cancelled && readPersistedInstalledFlag()) {
        setIsInstalled(true);
      }
    };

    void syncInstalledStatus();

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      if (detectInstalledRuntime()) {
        writePersistedInstalledFlag(true);
        setIsInstalled(true);
        setDeferredPrompt(null);
        return;
      }
      // Browser fired beforeinstallprompt -> PWA is not currently installed on this browser
      writePersistedInstalledFlag(false);
      setIsInstalled(false);
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const onAppInstalled = () => {
      writePersistedInstalledFlag(true);
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    const onFocusOrVisible = () => {
      if (document.visibilityState === 'hidden') return;
      void syncInstalledStatus();
    };

    const onStorage = (ev: StorageEvent) => {
      if (ev.key === INSTALLED_STORAGE_KEY) {
        setIsInstalled(detectInstalledRuntime() || ev.newValue === '1');
      }
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    window.addEventListener('focus', onFocusOrVisible);
    window.addEventListener('online', onFocusOrVisible);
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    for (const mq of displayQueries) {
      mq.addEventListener?.('change', onFocusOrVisible);
    }

    return () => {
      cancelled = true;
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
      window.removeEventListener('focus', onFocusOrVisible);
      window.removeEventListener('online', onFocusOrVisible);
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
      for (const mq of displayQueries) {
        mq.removeEventListener?.('change', onFocusOrVisible);
      }
    };
  }, []);

  const promptInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    if (!deferredPrompt) return 'unavailable';
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      writePersistedInstalledFlag(true);
      setIsInstalled(true);
    }
    setDeferredPrompt(null);
    return outcome;
  }, [deferredPrompt]);

  return {
    canPromptInstall: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    promptInstall,
  };
}

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  return isOnline;
}
