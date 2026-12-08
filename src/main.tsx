import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

if (typeof window !== 'undefined') {
  const isNativeApk = Boolean(
    (window as unknown as { LoopLyAndroid?: unknown }).LoopLyAndroid
  );
  if (isNativeApk) {
    document.documentElement.classList.add('looply-native-apk');
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.getRegistrations().then((regs) => {
        for (const reg of regs) void reg.unregister();
      }).catch(() => {});
    }
  } else if ('serviceWorker' in navigator) {
    let lastSwUpdateCheckAt = 0;
    let activeSwReg: ServiceWorkerRegistration | undefined;

    const triggerSwUpdateCheck = () => {
      if (!activeSwReg || !navigator.onLine) return;
      const now = Date.now();
      if (now - lastSwUpdateCheckAt < 60_000) return;
      lastSwUpdateCheckAt = now;
      void activeSwReg.update().catch(() => {});
    };

    registerSW({
      immediate: true,
      onRegisteredSW(_swUrl, reg) {
        if (!reg) return;
        activeSwReg = reg;
        // Periodically auto-sync latest app bundle in the background
        window.setInterval(() => {
          triggerSwUpdateCheck();
        }, 15 * 60_000);
        window.addEventListener('focus', triggerSwUpdateCheck);
        window.addEventListener('online', triggerSwUpdateCheck);
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            triggerSwUpdateCheck();
          }
        });
      },
      onRegisterError() {
        // Non-fatal in unsupported/private browser contexts
      },
    });
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
