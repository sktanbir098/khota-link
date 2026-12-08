import React, { useState } from 'react';
import { Download, ExternalLink, PlusSquare, Share, WifiOff, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWA';
import { t } from '../lib/i18n';
import { getPublicAppOrigin } from '../lib/shareLink';
import { AppLanguage } from '../types/chat';

interface InstallBtnProps {
  lang: AppLanguage;
  variant?: 'compact' | 'card';
  className?: string;
}

export const PWAInstallButton: React.FC<InstallBtnProps> = ({
  lang,
  variant = 'compact',
  className = '',
}) => {
  const { canPromptInstall, isInstalled, isIOS, promptInstall } = usePWAInstall();
  const [showInstructionsModal, setShowInstructionsModal] = useState(false);

  if (isInstalled) return null;
  if (!canPromptInstall && !isIOS && variant === 'compact') {
    return null;
  }

  const handleClick = async () => {
    if (canPromptInstall) {
      const outcome = await promptInstall();
      if (outcome === 'unavailable') {
        setShowInstructionsModal(true);
      }
    } else {
      setShowInstructionsModal(true);
    }
  };

  return (
    <>
      {variant === 'card' ? (
        <div
          className={`p-3.5 rounded-2xl bg-[var(--looply-accent-soft)] border border-[var(--looply-accent-border)] flex items-center justify-between gap-3 ${className}`}
        >
          <div className="min-w-0">
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Download className="w-4 h-4 text-[var(--looply-accent-text)] shrink-0" />
              <span>{t(lang, 'installAppBtn')}</span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-snug">
              {t(lang, 'installAppHint')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleClick()}
            className="min-h-[38px] px-3.5 rounded-xl bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] text-[var(--looply-accent-fg)] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span>{t(lang, 'installAppBtn')}</span>
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => void handleClick()}
          title={t(lang, 'installAppHint')}
          className={`min-h-[38px] px-3 rounded-xl bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] text-[var(--looply-accent-fg)] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${className}`}
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span>{t(lang, 'installAppBtn')}</span>
        </button>
      )}

      {showInstructionsModal && (
        <div
          onClick={() => setShowInstructionsModal(false)}
          className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm glass-panel border rounded-t-3xl sm:rounded-3xl p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                {t(lang, 'installAppBtn')}
              </h3>
              <button
                type="button"
                onClick={() => setShowInstructionsModal(false)}
                aria-label="Close"
                className="min-h-[36px] min-w-[36px] rounded-xl flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#181e2c]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {isIOS ? (
              <ol className="space-y-3 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                <li className="flex items-center gap-2.5">
                  <Share className="w-4 h-4 text-[var(--looply-accent-text)] shrink-0" />
                  <span>
                    {lang === 'bn'
                      ? '১. Safari-এর নিচে Share বাটনে ট্যাপ করুন।'
                      : '1. Tap the Share icon at the bottom of Safari.'}
                  </span>
                </li>
                <li className="flex items-center gap-2.5">
                  <PlusSquare className="w-4 h-4 text-[var(--looply-accent-text)] shrink-0" />
                  <span>
                    {lang === 'bn'
                      ? '২. "Add to Home Screen" সিলেক্ট করে Add দিন — এরপর ইন্টারনেট ছাড়াই খুলতে পারবেন!'
                      : '2. Choose "Add to Home Screen" and tap Add — LoopLy will launch offline!'}
                  </span>
                </li>
              </ol>
            ) : (
              <div className="space-y-3 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                <p>
                  {lang === 'bn'
                    ? 'Android Chrome-এ সরাসরি অ্যাপের লিংক খুলে মেনু (⋮) থেকে "Install app" দিন — কোনো টাকা ছাড়াই আসল অ্যাপ হিসেবে ইনস্টল হয়ে যাবে!'
                    : 'Open the app directly in Chrome, then open browser menu (⋮) and choose "Install app" or "Add to Home screen" to install it like a real app for free.'}
                </p>
                <a
                  href="/api/download/apk"
                  download="LoopLy.apk"
                  className="w-full min-h-[40px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors shadow-sm"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span>{t(lang, 'downloadRealApkBtn')}</span>
                </a>
                <a
                  href={getPublicAppOrigin()}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200/80 dark:border-white/[0.1] bg-white dark:bg-[#0f131c] hover:bg-slate-50 dark:hover:bg-[#181e2c] text-slate-800 dark:text-slate-100 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  <span>{t(lang, 'openStandaloneBrowserBtn')}</span>
                </a>
                <a
                  href="/api/download/web-bundle"
                  download="looply-web-app.zip"
                  className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200/80 dark:border-white/[0.1] bg-white dark:bg-[#0f131c] hover:bg-slate-50 dark:hover:bg-[#181e2c] text-slate-800 dark:text-slate-100 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Download className="w-3.5 h-3.5 text-[var(--looply-accent-text)] shrink-0" />
                  <span>{t(lang, 'downloadWebBundleBtn')}</span>
                </a>
              </div>
            )}
            <button
              type="button"
              onClick={() => setShowInstructionsModal(false)}
              className="w-full min-h-[40px] rounded-xl bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] text-[var(--looply-accent-fg)] text-xs font-semibold transition-colors"
            >
              {lang === 'bn' ? 'ঠিক আছে' : 'Got it'}
            </button>
          </div>
        </div>
      )}
    </>
  );
};

interface OfflineBannerProps {
  lang: AppLanguage;
  onOpenOfflineMode?: () => void;
  showAction?: boolean;
}

export const OfflineIndicator: React.FC<OfflineBannerProps> = ({
  lang,
  onOpenOfflineMode,
  showAction = true,
}) => {
  return (
    <div className="px-3 sm:px-5 py-2 bg-amber-50 dark:bg-amber-950/60 border-b border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
      <div className="flex items-center gap-2 min-w-0">
        <WifiOff className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
        <span className="font-medium truncate">{t(lang, 'offlineBannerText')}</span>
      </div>
      {showAction && onOpenOfflineMode && (
        <button
          type="button"
          onClick={onOpenOfflineMode}
          className="min-h-[30px] px-2.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors"
        >
          {t(lang, 'offlineOpenAction')}
        </button>
      )}
    </div>
  );
};
